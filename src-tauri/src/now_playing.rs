//! Now playing via mediaremote-adapter (vendor/mediaremote-adapter).
//!
//! Spawns `/usr/bin/perl <script> <framework> stream --micros --debounce=N`, merges the
//! (diffed) JSON lines into one state map and emits a full `now-playing` snapshot to the
//! frontend on every change. The process is restarted when it dies.

use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use serde_json::{Map, Value};
use tauri::{AppHandle, Emitter, Manager};

pub const EVENT_NOW_PLAYING: &str = "now-playing";
pub const APPLE_MUSIC_BUNDLE_ID: &str = "com.apple.Music";
/// Merge bursts (title / artist / artwork arrive separately on a track change).
const DEBOUNCE_MS: u32 = 80;

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NowPlayingSnapshot {
  /// false when no media player reports anything (all other fields are then empty).
  pub active: bool,
  pub title: Option<String>,
  pub artist: Option<String>,
  pub album: Option<String>,
  /// seconds
  pub duration: Option<f64>,
  /// seconds, valid at `timestamp_epoch_ms`
  pub elapsed_time: Option<f64>,
  /// wall clock (Unix epoch) ms at which `elapsed_time` was valid
  pub timestamp_epoch_ms: Option<f64>,
  pub playing: bool,
  pub playback_rate: f64,
  /// base64
  pub artwork_data: Option<String>,
  pub artwork_mime_type: Option<String>,
  pub bundle_id: Option<String>,
  pub parent_bundle_id: Option<String>,
  /// pid of the now-playing process (the audio tap targets it)
  pub process_id: Option<i64>,
  pub is_apple_music: bool,
  /// MediaRemote unique identifier of the item (stringified, it exceeds 2^53)
  pub unique_id: Option<String>,
  pub track_number: Option<i64>,
  pub genre: Option<String>,
  /// wall clock ms when this snapshot was built (Rust side)
  pub emitted_at_epoch_ms: f64,
  /// increases with every emitted snapshot
  pub seq: u64,
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AdapterStatus {
  pub running: bool,
  pub restarts: u32,
  pub last_error: Option<String>,
  pub script_path: Option<String>,
  pub framework_path: Option<String>,
}

#[derive(Default)]
struct Inner {
  merged: Map<String, Value>,
  snapshot: NowPlayingSnapshot,
  status: AdapterStatus,
  child: Option<Child>,
  shutdown: bool,
}

#[derive(Clone, Default)]
pub struct NowPlayingState(Arc<Mutex<Inner>>);

impl NowPlayingState {
  pub fn snapshot(&self) -> NowPlayingSnapshot {
    self.0.lock().unwrap().snapshot.clone()
  }

  pub fn status(&self) -> AdapterStatus {
    self.0.lock().unwrap().status.clone()
  }

  /// Kill the adapter process and stop the supervisor loop (app exit).
  pub fn shutdown(&self) {
    let mut inner = self.0.lock().unwrap();
    inner.shutdown = true;
    if let Some(child) = inner.child.as_mut() {
      let _ = child.kill();
    }
  }
}

fn now_epoch_ms() -> f64 {
  SystemTime::now()
    .duration_since(UNIX_EPOCH)
    .map(|d| d.as_secs_f64() * 1000.0)
    .unwrap_or(0.0)
}

fn get_str(map: &Map<String, Value>, key: &str) -> Option<String> {
  map.get(key).and_then(Value::as_str).map(str::to_owned)
}

fn get_f64(map: &Map<String, Value>, key: &str) -> Option<f64> {
  map.get(key).and_then(Value::as_f64)
}

/// Apply one adapter `stream` line to the merged state. Returns false if the line is not a
/// data message.
pub fn apply_stream_message(merged: &mut Map<String, Value>, message: &Value) -> bool {
  if message.get("type").and_then(Value::as_str) != Some("data") {
    return false;
  }
  let Some(payload) = message.get("payload").and_then(Value::as_object) else {
    return false;
  };
  let diff = message.get("diff").and_then(Value::as_bool).unwrap_or(false);
  if !diff {
    merged.clear();
  }
  for (key, value) in payload {
    if value.is_null() {
      merged.remove(key);
    } else {
      merged.insert(key.clone(), value.clone());
    }
  }
  true
}

/// Build the frontend snapshot from the merged adapter state (`--micros` keys).
pub fn build_snapshot(merged: &Map<String, Value>, seq: u64) -> NowPlayingSnapshot {
  let bundle_id = get_str(merged, "bundleIdentifier");
  let parent_bundle_id = get_str(merged, "parentApplicationBundleIdentifier");
  let active = bundle_id.is_some() || merged.contains_key("title");
  let is_apple_music = bundle_id.as_deref() == Some(APPLE_MUSIC_BUNDLE_ID)
    || parent_bundle_id.as_deref() == Some(APPLE_MUSIC_BUNDLE_ID);
  let playing = merged.get("playing").and_then(Value::as_bool).unwrap_or(false);
  let unique_id = merged.get("uniqueIdentifier").and_then(|v| match v {
    Value::Number(n) => Some(n.to_string()),
    Value::String(s) => Some(s.clone()),
    _ => None,
  });
  NowPlayingSnapshot {
    active,
    title: get_str(merged, "title"),
    artist: get_str(merged, "artist"),
    album: get_str(merged, "album"),
    duration: get_f64(merged, "durationMicros").map(|v| v / 1e6),
    elapsed_time: get_f64(merged, "elapsedTimeMicros").map(|v| v / 1e6),
    timestamp_epoch_ms: get_f64(merged, "timestampEpochMicros").map(|v| v / 1e3),
    playing,
    playback_rate: get_f64(merged, "playbackRate").unwrap_or(if playing { 1.0 } else { 0.0 }),
    artwork_data: get_str(merged, "artworkData"),
    artwork_mime_type: get_str(merged, "artworkMimeType"),
    bundle_id,
    parent_bundle_id,
    process_id: merged.get("processIdentifier").and_then(Value::as_i64),
    is_apple_music,
    unique_id,
    track_number: merged.get("trackNumber").and_then(Value::as_i64),
    genre: get_str(merged, "genre"),
    emitted_at_epoch_ms: now_epoch_ms(),
    seq,
  }
}

/// (script, framework). Bundled resources first, then the vendored checkout (dev).
fn resolve_adapter_paths(app: &AppHandle) -> Result<(PathBuf, PathBuf), String> {
  let mut candidates: Vec<(PathBuf, PathBuf)> = Vec::new();
  if let Ok(res) = app.path().resource_dir() {
    let dir = res.join("mediaremote");
    candidates.push((
      dir.join("mediaremote-adapter.pl"),
      dir.join("MediaRemoteAdapter.framework"),
    ));
  }
  let vendor = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../vendor/mediaremote-adapter");
  candidates.push((
    vendor.join("bin/mediaremote-adapter.pl"),
    vendor.join("build/MediaRemoteAdapter.framework"),
  ));
  for (script, framework) in &candidates {
    if script.is_file() && framework.join("MediaRemoteAdapter").is_file() {
      // The adapter wants absolute paths.
      let script = script.canonicalize().unwrap_or_else(|_| script.clone());
      let framework = framework.canonicalize().unwrap_or_else(|_| framework.clone());
      return Ok((script, framework));
    }
  }
  Err(format!(
    "mediaremote-adapter not found; looked in: {}",
    candidates
      .iter()
      .map(|(s, _)| s.display().to_string())
      .collect::<Vec<_>>()
      .join(", ")
  ))
}

fn emit_snapshot(app: &AppHandle, state: &NowPlayingState) {
  let snapshot = {
    let mut inner = state.0.lock().unwrap();
    let seq = inner.snapshot.seq + 1;
    inner.snapshot = build_snapshot(&inner.merged, seq);
    inner.snapshot.clone()
  };
  if let Err(err) = app.emit(EVENT_NOW_PLAYING, &snapshot) {
    log::warn!("now-playing emit failed: {err}");
  }
}

/// An adapter left behind by a crashed / SIGKILLed instance of this app only exits at its next
/// write (SIGPIPE). Remove such leftovers of *our* script copy before starting a new one.
fn kill_stale_adapters(script: &std::path::Path) {
  let pattern = format!("^/usr/bin/perl {} .* stream", regex_escape(&script.display().to_string()));
  let _ = Command::new("/usr/bin/pkill")
    .arg("-f")
    .arg(pattern)
    .stdin(Stdio::null())
    .stdout(Stdio::null())
    .stderr(Stdio::null())
    .status();
}

fn regex_escape(text: &str) -> String {
  let mut out = String::with_capacity(text.len());
  for c in text.chars() {
    if !(c.is_ascii_alphanumeric() || c == '/' || c == '_' || c == '-' || c == ' ') {
      out.push('\\');
    }
    out.push(c);
  }
  out
}

/// Run the adapter once; returns when the process exits.
fn run_adapter_once(
  app: &AppHandle,
  state: &NowPlayingState,
  script: &PathBuf,
  framework: &PathBuf,
) -> Result<(), String> {
  kill_stale_adapters(script);
  let mut child = Command::new("/usr/bin/perl")
    .arg(script)
    .arg(framework)
    .arg("stream")
    .arg("--micros")
    .arg(format!("--debounce={DEBOUNCE_MS}"))
    .stdin(Stdio::null())
    .stdout(Stdio::piped())
    .stderr(Stdio::piped())
    .spawn()
    .map_err(|e| format!("failed to spawn /usr/bin/perl: {e}"))?;

  let stdout = child.stdout.take().ok_or("adapter stdout missing")?;
  let stderr = child.stderr.take();
  {
    let mut inner = state.0.lock().unwrap();
    if inner.shutdown {
      let _ = child.kill();
      let _ = child.wait();
      return Ok(());
    }
    inner.child = Some(child);
    inner.status.running = true;
    // A fresh stream starts with a full (non-diff) payload; drop stale state.
    inner.merged.clear();
  }

  // Lines on stderr are non-fatal adapter errors unless the exit code is non-zero.
  let last_stderr = Arc::new(Mutex::new(None::<String>));
  let stderr_thread = stderr.map(|stderr| {
    let last = last_stderr.clone();
    std::thread::spawn(move || {
      for line in BufReader::new(stderr).lines().map_while(Result::ok) {
        log::debug!("mediaremote-adapter: {line}");
        *last.lock().unwrap() = Some(line);
      }
    })
  });

  for line in BufReader::new(stdout).lines() {
    let line = match line {
      Ok(line) => line,
      Err(err) => {
        log::warn!("mediaremote-adapter read error: {err}");
        break;
      }
    };
    if line.trim().is_empty() {
      continue;
    }
    match serde_json::from_str::<Value>(&line) {
      Ok(message) => {
        let changed = {
          let mut inner = state.0.lock().unwrap();
          apply_stream_message(&mut inner.merged, &message)
        };
        if changed {
          emit_snapshot(app, state);
        }
      }
      Err(err) => log::warn!("mediaremote-adapter: bad JSON line ({err})"),
    }
  }

  let child = state.0.lock().unwrap().child.take();
  let exit = child.map(|mut c| {
    let _ = c.kill();
    c.wait()
  });
  if let Some(t) = stderr_thread {
    let _ = t.join();
  }
  {
    let mut inner = state.0.lock().unwrap();
    inner.status.running = false;
    inner.merged.clear();
  }
  // Tell the frontend that nothing is known any more.
  emit_snapshot(app, state);

  match exit {
    Some(Ok(status)) if status.success() => Ok(()),
    Some(Ok(status)) => Err(format!(
      "adapter exited with {status}{}",
      last_stderr
        .lock()
        .unwrap()
        .as_ref()
        .map(|l| format!(": {l}"))
        .unwrap_or_default()
    )),
    Some(Err(err)) => Err(format!("adapter wait failed: {err}")),
    None => Ok(()),
  }
}

/// Windows: the system media transport controls (now_playing_win.rs).
#[cfg(windows)]
#[path = "now_playing_win.rs"]
mod win;

/// Start the supervisor thread. Call once from `setup`.
pub fn start(app: AppHandle, state: NowPlayingState) {
  #[cfg(windows)]
  win::start(app, state);
  #[cfg(not(windows))]
  start_adapter(app, state);
}

#[cfg(not(windows))]
fn start_adapter(app: AppHandle, state: NowPlayingState) {
  std::thread::Builder::new()
    .name("now-playing".into())
    .spawn(move || {
      let mut quick_failures: u32 = 0;
      loop {
        if state.0.lock().unwrap().shutdown {
          break;
        }
        let started = Instant::now();
        let result = resolve_adapter_paths(&app).and_then(|(script, framework)| {
          {
            let mut inner = state.0.lock().unwrap();
            inner.status.script_path = Some(script.display().to_string());
            inner.status.framework_path = Some(framework.display().to_string());
          }
          run_adapter_once(&app, &state, &script, &framework)
        });
        if state.0.lock().unwrap().shutdown {
          break;
        }
        if let Err(err) = &result {
          log::error!("now playing: {err}");
        } else {
          log::warn!("now playing: adapter exited, restarting");
        }
        // Back off when the adapter keeps dying right away (e.g. a macOS update broke it).
        if started.elapsed() < Duration::from_secs(5) {
          quick_failures = quick_failures.saturating_add(1);
        } else {
          quick_failures = 0;
        }
        let delay = match quick_failures {
          0..=2 => Duration::from_millis(500),
          3..=5 => Duration::from_secs(3),
          _ => Duration::from_secs(15),
        };
        {
          let mut inner = state.0.lock().unwrap();
          inner.status.restarts += 1;
          inner.status.last_error = result.err();
        }
        std::thread::sleep(delay);
      }
    })
    .expect("failed to spawn now-playing thread");
}

#[tauri::command]
pub fn now_playing_snapshot(state: tauri::State<'_, NowPlayingState>) -> NowPlayingSnapshot {
  state.snapshot()
}

#[tauri::command]
pub fn now_playing_status(state: tauri::State<'_, NowPlayingState>) -> AdapterStatus {
  state.status()
}

/// Adapter arguments for a player control request (package 10: "record this part" seeks the
/// player to the clip's start). Pure. `play` / `pause` are MediaRemote commands 0 / 1.
pub fn control_args(action: &str, position_sec: Option<f64>) -> Result<Vec<String>, String> {
  match action {
    "play" => Ok(vec!["send".into(), "0".into()]),
    "pause" => Ok(vec!["send".into(), "1".into()]),
    "seek" => {
      let sec = position_sec.filter(|p| p.is_finite() && *p >= 0.0).ok_or("seek needs a position")?;
      Ok(vec!["seek".into(), format!("{}", (sec * 1e6).round() as u64)])
    }
    other => Err(format!("unknown player action '{other}'")),
  }
}

/// Ask the now-playing app to play, pause or seek (seconds). Only ever called for the user's own
/// click in the export sheet. The adapter validates that the player supports the command.
#[tauri::command]
pub async fn now_playing_control(app: AppHandle, action: String, position: Option<f64>) -> Result<(), String> {
  #[cfg(windows)]
  {
    let _ = app;
    tauri::async_runtime::spawn_blocking(move || win::control(&action, position))
      .await
      .map_err(|e| format!("player control: {e}"))?
  }
  #[cfg(not(windows))]
  {
    adapter_control(app, action, position).await
  }
}

#[cfg(not(windows))]
async fn adapter_control(app: AppHandle, action: String, position: Option<f64>) -> Result<(), String> {
  let args = control_args(&action, position)?;
  let (script, framework) = resolve_adapter_paths(&app)?;
  tauri::async_runtime::spawn_blocking(move || {
    let out = Command::new("/usr/bin/perl")
      .arg(&script)
      .arg(&framework)
      .args(&args)
      .stdin(Stdio::null())
      .output()
      .map_err(|e| format!("failed to run the adapter: {e}"))?;
    if out.status.success() {
      Ok(())
    } else {
      Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
  })
  .await
  .map_err(|e| format!("player control: {e}"))?
}

#[cfg(test)]
mod tests {
  use super::*;
  use serde_json::json;

  /// Spotify's desktop app, as recorded through mediaremote-adapter on macOS 27 (names replaced):
  /// no playbackRate, no uniqueIdentifier, no genre; its own process id.
  #[test]
  fn spotify_payload() {
    let mut merged = Map::new();
    assert!(apply_stream_message(
      &mut merged,
      &json!({"type":"data","diff":false,"payload":{
        "playing":false,"timestampEpochMicros":1796830000000000u64,"album":"Test Album","mediaType":"MRMediaRemoteMediaTypeMusic",
        "trackNumber":3,"elapsedTimeMicros":12500000,"supportedCommands":[],
        "bundleIdentifier":"com.spotify.client","processIdentifier":4242,"title":"Test Track",
        "totalDiscCount":1,"totalTrackCount":12,"artworkMimeType":"image/jpeg","durationMicros":215400000u64,
        "artist":"Test Artist","contentItemIdentifier":"spotify:track:0000000000000000000000","artworkData":"AAAA"
      }})
    ));
    let s = build_snapshot(&merged, 1);
    assert!(s.active && !s.is_apple_music && !s.playing);
    assert_eq!(s.bundle_id.as_deref(), Some("com.spotify.client"));
    assert_eq!(s.process_id, Some(4242));
    assert_eq!(s.title.as_deref(), Some("Test Track"));
    assert_eq!(s.duration, Some(215.4));
    assert_eq!(s.elapsed_time, Some(12.5));
    assert_eq!(s.playback_rate, 0.0);
    assert_eq!(s.unique_id, None);
    assert_eq!(s.genre, None);
    assert_eq!(s.track_number, Some(3));

    // resume: only what changed arrives; the missing rate follows `playing`
    assert!(apply_stream_message(
      &mut merged,
      &json!({"type":"data","diff":true,"payload":{"playing":true,"elapsedTimeMicros":12500000,"timestampEpochMicros":1796830005000000u64}})
    ));
    let s = build_snapshot(&merged, 2);
    assert!(s.playing);
    assert_eq!(s.playback_rate, 1.0);
    assert_eq!(s.timestamp_epoch_ms, Some(1796830005000.0));
  }

  #[test]
  fn merges_full_then_diff() {
    let mut merged = Map::new();
    assert!(apply_stream_message(
      &mut merged,
      &json!({"type":"data","diff":false,"payload":{
        "title":"A","artist":"B","album":"C","bundleIdentifier":"com.apple.Music",
        "playing":true,"durationMicros":200000000u64,"elapsedTimeMicros":1500000,
        "timestampEpochMicros":1796717781614297u64,"playbackRate":1,
        "artworkData":"AAAA","artworkMimeType":"image/jpeg",
        "uniqueIdentifier":-444592713050995650i64
      }})
    ));
    let s = build_snapshot(&merged, 1);
    assert!(s.active && s.is_apple_music && s.playing);
    assert_eq!(s.title.as_deref(), Some("A"));
    assert_eq!(s.duration, Some(200.0));
    assert_eq!(s.elapsed_time, Some(1.5));
    assert_eq!(s.timestamp_epoch_ms, Some(1796717781614.297));
    assert_eq!(s.unique_id.as_deref(), Some("-444592713050995650"));

    // diff: pause, artwork vanishes
    assert!(apply_stream_message(
      &mut merged,
      &json!({"type":"data","diff":true,"payload":{
        "playing":false,"playbackRate":0,"elapsedTimeMicros":9000000,"artworkData":null
      }})
    ));
    let s = build_snapshot(&merged, 2);
    assert!(!s.playing);
    assert_eq!(s.playback_rate, 0.0);
    assert_eq!(s.elapsed_time, Some(9.0));
    assert_eq!(s.title.as_deref(), Some("A"));
    assert_eq!(s.artwork_data, None);
    assert_eq!(s.artwork_mime_type.as_deref(), Some("image/jpeg"));

    // non-diff empty payload: nothing playing
    assert!(apply_stream_message(
      &mut merged,
      &json!({"type":"data","diff":false,"payload":{}})
    ));
    let s = build_snapshot(&merged, 3);
    assert!(!s.active);
    assert_eq!(s.title, None);
  }

  #[test]
  fn control_arguments() {
    assert_eq!(control_args("play", None).unwrap(), vec!["send", "0"]);
    assert_eq!(control_args("pause", None).unwrap(), vec!["send", "1"]);
    assert_eq!(control_args("seek", Some(61.25)).unwrap(), vec!["seek", "61250000"]);
    assert!(control_args("seek", None).is_err());
    assert!(control_args("seek", Some(-1.0)).is_err());
    assert!(control_args("next", None).is_err());
  }

  #[test]
  fn ignores_non_data() {
    let mut merged = Map::new();
    assert!(!apply_stream_message(&mut merged, &json!({"type":"other"})));
    assert!(!apply_stream_message(&mut merged, &json!(null)));
  }
}
