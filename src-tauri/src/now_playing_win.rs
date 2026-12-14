//! Windows: now playing through the system media transport controls (GSMTC,
//! `GlobalSystemMediaTransportControlsSessionManager`). Spotify, Apple Music for Windows, TIDAL,
//! browsers… all report there. Polled (cheap) rather than event-driven: the snapshot has the same
//! shape as on macOS, so the page needs no Windows-specific path.
//!
//! The player's app id is mapped to the macOS bundle id of the same app where one exists
//! ([`bundle_for_app`]), so players.ts (which apps to follow, which to ignore) applies unchanged.
use std::time::Duration;

use tauri::{AppHandle, Emitter};
use windows::Media::Control::{
  GlobalSystemMediaTransportControlsSession as Session, GlobalSystemMediaTransportControlsSessionManager as Manager,
  GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
};
use windows::Storage::Streams::DataReader;

use super::{EVENT_NOW_PLAYING, NowPlayingSnapshot, NowPlayingState, now_epoch_ms};

const POLL: Duration = Duration::from_millis(250);
/// 100 ns ticks between 1601-01-01 (Windows FILETIME) and 1970-01-01
const EPOCH_DIFF_TICKS: i64 = 116_444_736_000_000_000;
/// artwork larger than this is not sent (a normal cover is 30–300 KB)
const MAX_ARTWORK: u64 = 4 * 1024 * 1024;

/// Map a GSMTC source app id (AUMID or exe name) to the bundle id players.ts knows. Pure.
pub fn bundle_for_app(app_id: &str) -> String {
  let id = app_id.to_ascii_lowercase();
  let table: &[(&str, &str)] = &[
    ("spotify", "com.spotify.client"),
    ("applemusic", "com.apple.Music"),
    ("itunes", "com.apple.Music"),
    ("tidal", "com.tidal.desktop"),
    ("deezer", "com.deezer.deezer-desktop"),
    ("amazonmusic", "com.amazon.music"),
    ("amazon music", "com.amazon.music"),
    ("qobuz", "com.qobuz.desktop"),
    ("msedge", "com.microsoft.edgemac"),
    ("microsoftedge", "com.microsoft.edgemac"),
    ("chrome", "com.google.Chrome"),
    ("firefox", "org.mozilla.firefox"),
    ("brave", "com.brave.Browser"),
    ("opera", "com.operasoftware.Opera"),
    ("vivaldi", "com.vivaldi.Vivaldi"),
    ("thebrowsercompany", "company.thebrowser.Browser"),
    ("arc.exe", "company.thebrowser.Browser"),
    ("zen.exe", "app.zen-browser.zen"),
  ];
  for (needle, bundle) in table {
    if id.contains(needle) {
      return (*bundle).to_string();
    }
  }
  app_id.to_string()
}

/// FILETIME-style ticks (100 ns since 1601) → Unix epoch ms. 0 / negative → None.
pub fn ticks_to_epoch_ms(ticks: i64) -> Option<f64> {
  (ticks > EPOCH_DIFF_TICKS).then(|| (ticks - EPOCH_DIFF_TICKS) as f64 / 10_000.0)
}

pub fn base64(bytes: &[u8]) -> String {
  const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
  for chunk in bytes.chunks(3) {
    let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
    let n = (b[0] as u32) << 16 | (b[1] as u32) << 8 | b[2] as u32;
    out.push(T[(n >> 18) as usize & 63] as char);
    out.push(T[(n >> 12) as usize & 63] as char);
    out.push(if chunk.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
    out.push(if chunk.len() > 2 { T[n as usize & 63] as char } else { '=' });
  }
  out
}

fn hstr(r: windows::core::Result<windows::core::HSTRING>) -> Option<String> {
  r.ok().map(|h| h.to_string()).filter(|s| !s.trim().is_empty())
}

/// The cover of the current item (base64, mime). Best effort.
fn artwork(props: &windows::Media::Control::GlobalSystemMediaTransportControlsSessionMediaProperties) -> Option<(String, String)> {
  let thumb = props.Thumbnail().ok()?;
  let stream = thumb.OpenReadAsync().ok()?.join().ok()?;
  let size = stream.Size().ok()?;
  if size == 0 || size > MAX_ARTWORK {
    return None;
  }
  let mime = hstr(stream.ContentType()).unwrap_or_else(|| "image/png".into());
  let reader = DataReader::CreateDataReader(&stream).ok()?;
  reader.LoadAsync(size as u32).ok()?.join().ok()?;
  let mut buf = vec![0u8; size as usize];
  reader.ReadBytes(&mut buf).ok()?;
  Some((base64(&buf), mime))
}

/// Everything but the artwork and the bookkeeping fields, to tell when a new snapshot is due.
#[derive(Clone, PartialEq, Default)]
struct Key {
  app: Option<String>,
  title: Option<String>,
  artist: Option<String>,
  album: Option<String>,
  duration_ms: i64,
  /// position at the reported update time; `elapsed + (now - stamp)` moves on its own while
  /// playing, so only the reported pair is compared
  position_ticks: i64,
  updated_ticks: i64,
  playing: bool,
  rate: i64,
}

struct Read {
  key: Key,
  snapshot: NowPlayingSnapshot,
}

fn read_session(session: &Session) -> Option<Read> {
  let app = hstr(session.SourceAppUserModelId());
  let props = session.TryGetMediaPropertiesAsync().ok()?.join().ok()?;
  let title = hstr(props.Title());
  let artist = hstr(props.Artist()).or_else(|| hstr(props.AlbumArtist()));
  let album = hstr(props.AlbumTitle());
  let timeline = session.GetTimelineProperties().ok()?;
  let start = timeline.StartTime().map(|t| t.Duration).unwrap_or(0);
  let end = timeline.EndTime().map(|t| t.Duration).unwrap_or(0);
  let position = timeline.Position().map(|t| t.Duration).unwrap_or(0);
  let updated = timeline.LastUpdatedTime().map(|t| t.UniversalTime).unwrap_or(0);
  let info = session.GetPlaybackInfo().ok()?;
  let playing = info.PlaybackStatus().ok() == Some(Status::Playing);
  let rate = info
    .PlaybackRate()
    .ok()
    .and_then(|r| r.Value().ok())
    .filter(|r| r.is_finite() && *r > 0.0)
    .unwrap_or(1.0);
  let track_number = props.TrackNumber().ok().filter(|n| *n > 0).map(i64::from);
  let genre = props
    .Genres()
    .ok()
    .and_then(|g| g.into_iter().next())
    .map(|h| h.to_string())
    .filter(|s| !s.trim().is_empty());

  let key = Key {
    app: app.clone(),
    title: title.clone(),
    artist: artist.clone(),
    album: album.clone(),
    duration_ms: (end - start).max(0) / 10_000,
    position_ticks: position,
    updated_ticks: updated,
    playing,
    rate: (rate * 1000.0) as i64,
  };
  let duration = (end > start).then(|| (end - start) as f64 / 1e7);
  let bundle = app.as_deref().map(bundle_for_app);
  let snapshot = NowPlayingSnapshot {
    active: title.is_some(),
    title,
    artist,
    album,
    duration,
    elapsed_time: Some((position - start).max(0) as f64 / 1e7),
    timestamp_epoch_ms: Some(ticks_to_epoch_ms(updated).unwrap_or_else(now_epoch_ms)),
    playing,
    playback_rate: if playing { rate } else { 0.0 },
    artwork_data: None,
    artwork_mime_type: None,
    is_apple_music: bundle.as_deref() == Some(super::APPLE_MUSIC_BUNDLE_ID),
    bundle_id: bundle,
    parent_bundle_id: None,
    process_id: None,
    unique_id: None,
    track_number,
    genre,
    emitted_at_epoch_ms: 0.0,
    seq: 0,
  };
  Some(Read { key, snapshot })
}

fn emit(app: &AppHandle, state: &NowPlayingState, mut snapshot: NowPlayingSnapshot) {
  let snapshot = {
    let mut inner = state.0.lock().unwrap();
    snapshot.seq = inner.snapshot.seq + 1;
    snapshot.emitted_at_epoch_ms = now_epoch_ms();
    inner.snapshot = snapshot;
    inner.snapshot.clone()
  };
  if let Err(err) = app.emit(EVENT_NOW_PLAYING, &snapshot) {
    log::warn!("now-playing emit failed: {err}");
  }
}

pub fn start(app: AppHandle, state: NowPlayingState) {
  std::thread::Builder::new()
    .name("now-playing".into())
    .spawn(move || {
      unsafe {
        let _ = windows::Win32::System::Com::CoInitializeEx(None, windows::Win32::System::Com::COINIT_MULTITHREADED);
      }
      let mut manager: Option<Manager> = None;
      let mut last: Option<Key> = None;
      // artwork of the current item, fetched once per (app, title, artist, album)
      let mut art: Option<(Key, Option<(String, String)>)> = None;
      loop {
        if state.0.lock().unwrap().shutdown {
          break;
        }
        if manager.is_none() {
          match Manager::RequestAsync().and_then(|op| op.join()) {
            Ok(m) => {
              manager = Some(m);
              let mut inner = state.0.lock().unwrap();
              inner.status.running = true;
              inner.status.last_error = None;
            }
            Err(e) => {
              let mut inner = state.0.lock().unwrap();
              inner.status.running = false;
              inner.status.last_error = Some(format!("media controls unavailable: {e}"));
              drop(inner);
              std::thread::sleep(Duration::from_secs(5));
              continue;
            }
          }
        }
        let read = manager
          .as_ref()
          .and_then(|m| m.GetCurrentSession().ok())
          .and_then(|s| read_session(&s).map(|r| (s, r)));
        match read {
          None => {
            if last.is_some() {
              last = None;
              art = None;
              emit(&app, &state, NowPlayingSnapshot::default());
            }
          }
          Some((session, r)) => {
            if last.as_ref() != Some(&r.key) {
              let item = Key {
                app: r.key.app.clone(),
                title: r.key.title.clone(),
                artist: r.key.artist.clone(),
                album: r.key.album.clone(),
                ..Key::default()
              };
              if art.as_ref().is_none_or(|(k, _)| *k != item) {
                let cover = session.TryGetMediaPropertiesAsync().ok().and_then(|op| op.join().ok()).and_then(|p| artwork(&p));
                art = Some((item, cover));
              }
              let mut snapshot = r.snapshot;
              if let Some((_, Some((data, mime)))) = &art {
                snapshot.artwork_data = Some(data.clone());
                snapshot.artwork_mime_type = Some(mime.clone());
              }
              last = Some(r.key);
              emit(&app, &state, snapshot);
            }
          }
        }
        std::thread::sleep(POLL);
      }
    })
    .expect("failed to spawn now-playing thread");
}

/// play / pause / seek (seconds) on the current media session (clip export's "record this part").
pub fn control(action: &str, position_sec: Option<f64>) -> Result<(), String> {
  let manager = Manager::RequestAsync().and_then(|op| op.join()).map_err(|e| format!("media controls: {e}"))?;
  let session = manager.GetCurrentSession().map_err(|_| "nothing is playing".to_string())?;
  let ok = match action {
    "play" => session.TryPlayAsync().and_then(|op| op.join()),
    "pause" => session.TryPauseAsync().and_then(|op| op.join()),
    "seek" => {
      let sec = position_sec.filter(|p| p.is_finite() && *p >= 0.0).ok_or("seek needs a position")?;
      let start = session.GetTimelineProperties().and_then(|t| t.StartTime()).map(|t| t.Duration).unwrap_or(0);
      session.TryChangePlaybackPositionAsync(start + (sec * 1e7).round() as i64).and_then(|op| op.join())
    }
    other => return Err(format!("unknown player action '{other}'")),
  }
  .map_err(|e| format!("player control: {e}"))?;
  if ok { Ok(()) } else { Err("the player refused the command".into()) }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn maps_player_ids() {
    assert_eq!(bundle_for_app("Spotify.exe"), "com.spotify.client");
    assert_eq!(bundle_for_app("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"), "com.spotify.client");
    assert_eq!(bundle_for_app("AppleInc.AppleMusicWin_nzyj5cx40ttqa!App"), "com.apple.Music");
    assert_eq!(bundle_for_app("MSEdge"), "com.microsoft.edgemac");
    assert_eq!(bundle_for_app("Chrome"), "com.google.Chrome");
    assert_eq!(bundle_for_app("SomePlayer.exe"), "SomePlayer.exe");
  }

  #[test]
  fn converts_ticks_and_base64() {
    assert_eq!(ticks_to_epoch_ms(EPOCH_DIFF_TICKS + 10_000), Some(1.0));
    assert_eq!(ticks_to_epoch_ms(0), None);
    assert_eq!(base64(b"Man"), "TWFu");
    assert_eq!(base64(b"Ma"), "TWE=");
    assert_eq!(base64(b"M"), "TQ==");
  }
}
