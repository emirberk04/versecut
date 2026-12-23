//! Clip export, native side (package 10).
//!
//! * [`Recorder`]: while the process tap runs, the last [`KEEP_SECS`] of its stereo are kept in
//!   memory (16-bit, with wall-clock anchors) so a part of the song that was just heard can be
//!   exported without playing it again. Memory only: nothing touches the disk until the user
//!   exports a clip, and then only that range. `clip_keep(false)` switches it off and frees it.
//! * a clip session: `clip_begin` (file + format) → `clip_video` (H.264 access units the page
//!   encoded with WebCodecs, as one raw IPC body per batch) → `clip_finish` (audio range from the
//!   recorder → AAC, everything interleaved into an .mp4 by AVFoundation, native/clip_writer.m).
//!   Video frames never cross the IPC uncompressed.
//! * `?demo` has no real audio: a synthetic click track on the demo's beat grid stands in, which
//!   also makes the A/V alignment of the file measurable (scripts/clip-verify).
use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

/// seconds of stereo kept for instant export (48 kHz, 16 bit: ≈ 11.5 MB per minute)
pub const KEEP_SECS: f64 = 360.0;
/// one anchor per this many milliseconds of audio
const ANCHOR_MS: f64 = 100.0;
/// delivery jitter tolerated inside one clip before the audio counts as interrupted
const MAX_SPREAD_MS: f64 = 60.0;
const AUDIO_BITRATE: i32 = 256_000;

// ---- recorder (pure) ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq)]
struct Anchor {
  /// running index of the frame after the block's last frame
  end_frame: u64,
  /// wall clock (ms since the epoch) at which that block was delivered
  epoch_ms: f64,
  /// when this anchor's window opened
  window_ms: f64,
}

#[derive(Debug, Default)]
pub struct Recorder {
  on: bool,
  rate: f64,
  /// interleaved L R
  buf: VecDeque<i16>,
  /// frames ever written since the last restart
  total: u64,
  anchors: VecDeque<Anchor>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AudioInfo {
  pub keeping: bool,
  pub sample_rate: f64,
  pub keep_secs: f64,
  /// wall clock range of the audio held now (0 / 0 when empty)
  pub from_epoch_ms: f64,
  pub to_epoch_ms: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Extract {
  pub rate: f64,
  pub pcm: Vec<i16>,
  /// spread of the delivery clock over the range, ms (jitter; large = the stream was interrupted)
  pub spread_ms: f64,
}

fn to_i16(v: f32) -> i16 {
  (v.clamp(-1.0, 1.0) * 32767.0).round() as i16
}

impl Recorder {
  pub fn set_on(&mut self, on: bool) {
    self.on = on;
    if !on {
      self.clear();
      self.buf.shrink_to_fit();
    }
  }

  fn clear(&mut self) {
    self.buf.clear();
    self.anchors.clear();
    self.total = 0;
  }

  /// A new tap session (another rate, another target): what was held no longer lines up.
  pub fn restart(&mut self, rate: f64) {
    self.clear();
    self.rate = rate;
  }

  /// `stereo`: interleaved frames whose last one was delivered at `end_epoch_ms`.
  pub fn push(&mut self, stereo: &[f32], end_epoch_ms: f64) {
    if !self.on || self.rate <= 0.0 || stereo.len() < 2 {
      return;
    }
    let frames = stereo.len() / 2;
    self.buf.extend(stereo[..frames * 2].iter().map(|v| to_i16(*v)));
    self.total += frames as u64;
    let cap = (KEEP_SECS * self.rate) as usize * 2;
    if self.buf.len() > cap {
      let drop = self.buf.len() - cap;
      self.buf.drain(..drop);
    }
    // one anchor per ANCHOR_MS window: the block of the window that was delivered least late
    let per_ms = self.rate / 1000.0;
    let off = end_epoch_ms - self.total as f64 / per_ms;
    match self.anchors.back_mut() {
      Some(a) if end_epoch_ms >= a.window_ms && end_epoch_ms - a.window_ms < ANCHOR_MS => {
        if off < a.epoch_ms - a.end_frame as f64 / per_ms {
          a.end_frame = self.total;
          a.epoch_ms = end_epoch_ms;
        }
      }
      _ => self.anchors.push_back(Anchor { end_frame: self.total, epoch_ms: end_epoch_ms, window_ms: end_epoch_ms }),
    }
    let oldest = self.oldest_frame();
    while self.anchors.front().is_some_and(|a| a.end_frame < oldest) {
      self.anchors.pop_front();
    }
  }

  fn oldest_frame(&self) -> u64 {
    self.total - (self.buf.len() / 2) as u64
  }

  pub fn info(&self) -> AudioInfo {
    let (from, to) = match (self.anchors.front(), self.anchors.back()) {
      (Some(a), Some(b)) => (a.epoch_ms, b.epoch_ms),
      _ => (0.0, 0.0),
    };
    AudioInfo { keeping: self.on, sample_rate: self.rate, keep_secs: KEEP_SECS, from_epoch_ms: from, to_epoch_ms: to }
  }

  /// The audio heard from wall clock `start_epoch_ms` for `secs` seconds.
  ///
  /// A block's delivery time is never early, only late: the earliest "epoch − index / rate" of
  /// the anchors inside the range is the stream's clock; frames are then taken contiguously (the
  /// device clock, not the delivery jitter, spaces them).
  pub fn extract(&self, start_epoch_ms: f64, secs: f64) -> Result<Extract, String> {
    if self.rate <= 0.0 || self.anchors.is_empty() {
      return Err("no audio was captured".into());
    }
    let end_epoch_ms = start_epoch_ms + secs * 1000.0;
    let per_ms = self.rate / 1000.0;
    let mut lo = f64::INFINITY;
    let mut hi = f64::NEG_INFINITY;
    for a in self.anchors.iter().filter(|a| a.epoch_ms >= start_epoch_ms - 2.0 * ANCHOR_MS && a.epoch_ms <= end_epoch_ms + 2.0 * ANCHOR_MS) {
      let off = a.epoch_ms - a.end_frame as f64 / per_ms;
      lo = lo.min(off);
      hi = hi.max(off);
    }
    if !lo.is_finite() {
      return Err("that part of the song is not in the audio buffer".into());
    }
    let spread_ms = hi - lo;
    if spread_ms > MAX_SPREAD_MS {
      return Err(format!("the audio was interrupted inside the clip ({spread_ms:.0} ms)"));
    }
    let first = ((start_epoch_ms - lo) * per_ms).round();
    let frames = (secs * self.rate).round() as u64;
    let oldest = self.oldest_frame();
    if first < oldest as f64 || first as u64 + frames > self.total {
      return Err("that part of the song is not in the audio buffer".into());
    }
    let at = ((first as u64 - oldest) * 2) as usize;
    let pcm: Vec<i16> = self.buf.range(at..at + frames as usize * 2).copied().collect();
    Ok(Extract { rate: self.rate, pcm, spread_ms })
  }
}

static RECORDER: Mutex<Recorder> = Mutex::new(Recorder { on: false, rate: 0.0, buf: VecDeque::new(), total: 0, anchors: VecDeque::new() });

/// audio_tap.rs: a tap session started at `rate`.
pub fn recorder_restart(rate: f64) {
  RECORDER.lock().unwrap().restart(rate);
}

/// audio_tap.rs reader thread: the stereo of the block it just read.
pub fn recorder_push(stereo: &[f32], end_epoch_ms: f64) {
  RECORDER.lock().unwrap().push(stereo, end_epoch_ms);
}

/// align.rs: a stretch of what was just heard.
pub fn recorder_extract(start_epoch_ms: f64, secs: f64) -> Result<Extract, String> {
  RECORDER.lock().unwrap().extract(start_epoch_ms, secs)
}

/// align.rs by-hand test: a filled recorder.
#[cfg(test)]
pub fn test_recorder(stereo: &[f32], rate: f64, t0_ms: f64, f: impl FnOnce(&dyn Fn(f64, f64) -> Result<Extract, String>)) {
  let mut r = Recorder::default();
  r.set_on(true);
  r.restart(rate);
  let mut n = 0;
  for block in stereo.chunks(960) {
    n += block.len() / 2;
    r.push(block, t0_ms + n as f64 / rate * 1000.0);
  }
  f(&|at, secs| r.extract(at, secs));
}

// ---- audio shaping (pure) ----------------------------------------------------------------------

/// Linear fade in / out over interleaved stereo.
pub fn apply_fades(pcm: &mut [i16], rate: f64, fade_in: f64, fade_out: f64) {
  let frames = pcm.len() / 2;
  let n_in = ((fade_in * rate) as usize).min(frames / 2);
  let n_out = ((fade_out * rate) as usize).min(frames / 2);
  for i in 0..n_in {
    let g = i as f32 / n_in as f32;
    pcm[i * 2] = (pcm[i * 2] as f32 * g) as i16;
    pcm[i * 2 + 1] = (pcm[i * 2 + 1] as f32 * g) as i16;
  }
  for i in 0..n_out {
    let g = i as f32 / n_out as f32;
    let at = frames - 1 - i;
    pcm[at * 2] = (pcm[at * 2] as f32 * g) as i16;
    pcm[at * 2 + 1] = (pcm[at * 2 + 1] as f32 * g) as i16;
  }
}

/// Demo track: a click on every beat of a grid whose beat 0 is song time 0 (higher on every
/// fourth), over a quiet low tone. `start` = song time of the first frame.
pub fn synth_clicks(rate: f64, start: f64, secs: f64, bpm: f64) -> Vec<i16> {
  let frames = (secs * rate).round() as usize;
  let beat = 60.0 / bpm.max(1.0);
  let mut out = Vec::with_capacity(frames * 2);
  for i in 0..frames {
    let t = start + i as f64 / rate;
    let n = (t / beat).floor();
    let tau = t - n * beat;
    let freq = if (n as i64).rem_euclid(4) == 0 { 1320.0 } else { 880.0 };
    let click = (std::f64::consts::TAU * freq * tau).sin() * (-tau / 0.025).exp() * 0.5;
    let pad = (std::f64::consts::TAU * 110.0 * t).sin() * 0.04;
    let v = to_i16((click + pad) as f32);
    out.push(v);
    out.push(v);
  }
  out
}

// ---- video samples (pure) ----------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq)]
pub struct VideoSample {
  /// presentation time, microseconds from the clip start
  pub pts_us: i64,
  pub key: bool,
  pub data: Vec<u8>,
}

/// One IPC body: repeated `[i64 pts_us][u8 key][u32 len][len bytes]`, little endian.
pub fn parse_samples(body: &[u8]) -> Result<Vec<VideoSample>, String> {
  let mut out = Vec::new();
  let mut at = 0usize;
  while at < body.len() {
    if body.len() - at < 13 {
      return Err("truncated sample header".into());
    }
    let pts_us = i64::from_le_bytes(body[at..at + 8].try_into().unwrap());
    let key = body[at + 8] != 0;
    let len = u32::from_le_bytes(body[at + 9..at + 13].try_into().unwrap()) as usize;
    at += 13;
    if len == 0 || body.len() - at < len {
      return Err("truncated sample".into());
    }
    out.push(VideoSample { pts_us, key, data: body[at..at + len].to_vec() });
    at += len;
  }
  Ok(out)
}

/// (pts, dts) per sample in units of 1 / (fps × 1000) s, in the order the encoder emitted them.
/// Frame times are snapped to the frame grid (constant frame rate). Without reordering dts = pts;
/// with B-frames the decode clock runs one frame per sample, shifted so that dts ≤ pts everywhere.
pub fn frame_times(samples: &[VideoSample], fps: u32) -> Vec<(i64, i64)> {
  let index = |us: i64| ((us as f64) * fps as f64 / 1e6).round() as i64;
  let pts: Vec<i64> = samples.iter().map(|s| index(s.pts_us)).collect();
  let first = pts.iter().copied().min().unwrap_or(0);
  let delay = pts.iter().enumerate().map(|(i, p)| i as i64 - (p - first)).max().unwrap_or(0).max(0);
  pts.iter().enumerate().map(|(i, p)| ((p - first) * 1000, (i as i64 - delay) * 1000)).collect()
}

// ---- file names (pure) -------------------------------------------------------------------------

/// A file name the Finder accepts, from free text (song titles carry slashes, colons, quotes).
pub fn safe_file_name(name: &str) -> String {
  let cleaned: String = name
    .chars()
    .map(|c| if c == '/' || c == ':' || c == '\\' || c.is_control() { '-' } else { c })
    .collect();
  let trimmed = cleaned.trim().trim_matches('.').trim();
  let short: String = trimmed.chars().take(120).collect();
  if short.is_empty() { "clip".into() } else { short }
}

/// `dir/name.mp4`, or `dir/name 2.mp4`… when that exists.
pub fn unique_path(dir: &Path, name: &str, exists: impl Fn(&Path) -> bool) -> PathBuf {
  let base = safe_file_name(name);
  let first = dir.join(format!("{base}.mp4"));
  if !exists(&first) {
    return first;
  }
  (2..10_000)
    .map(|n| dir.join(format!("{base} {n}.mp4")))
    .find(|p| !exists(p))
    .unwrap_or(first)
}

// ---- session + commands ------------------------------------------------------------------------

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum AudioSpec {
  /// no audio track
  None,
  /// the recorder's audio from this wall clock on
  #[serde(rename_all = "camelCase")]
  Tap { start_epoch_ms: f64 },
  /// demo: clicks on a beat grid, from this song time on
  #[serde(rename_all = "camelCase")]
  Synth { start_sec: f64, bpm: f64 },
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipSpec {
  /// folder ("" = ~/Movies/<app name>) and file name without extension
  pub dir: String,
  pub name: String,
  pub width: i32,
  pub height: i32,
  pub fps: u32,
  /// AVCDecoderConfigurationRecord
  pub avcc: Vec<u8>,
  pub full_range: bool,
  pub duration_sec: f64,
  pub audio: AudioSpec,
  pub fade_in_sec: f64,
  pub fade_out_sec: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipResult {
  pub path: String,
  pub bytes: u64,
  pub frames: usize,
  pub duration_sec: f64,
  pub audio_rate: f64,
  /// delivery jitter of the audio range (tap audio only)
  pub audio_spread_ms: f64,
  pub reordered: bool,
}

struct Session {
  spec: ClipSpec,
  path: PathBuf,
  samples: Vec<VideoSample>,
}

#[derive(Default)]
pub struct ClipState(Mutex<Option<Session>>);

fn default_dir(app_name: &str) -> Result<PathBuf, String> {
  native::movies_dir().map(|d| d.join(safe_file_name(app_name))).ok_or_else(|| "no Movies folder".to_string())
}

/// The folder clips are saved to by default.
#[tauri::command]
pub fn clip_default_dir(app: tauri::AppHandle) -> Result<String, String> {
  default_dir(&app.package_info().name).map(|p| p.display().to_string())
}

/// Keep (or stop keeping) the tap's stereo in memory for instant export.
#[tauri::command]
pub fn clip_keep(on: bool) -> AudioInfo {
  let mut r = RECORDER.lock().unwrap();
  r.set_on(on);
  r.info()
}

#[tauri::command]
pub fn clip_audio_info() -> AudioInfo {
  RECORDER.lock().unwrap().info()
}

/// Start a clip: decides the file path (never overwrites) and returns it.
#[tauri::command]
pub fn clip_begin(app: tauri::AppHandle, state: tauri::State<'_, ClipState>, spec: ClipSpec) -> Result<String, String> {
  if spec.width <= 0 || spec.height <= 0 || spec.fps == 0 || spec.avcc.len() < 7 || !(spec.duration_sec > 0.0) {
    return Err("bad clip parameters".into());
  }
  let dir = if spec.dir.trim().is_empty() { default_dir(&app.package_info().name)? } else { PathBuf::from(spec.dir.trim()) };
  std::fs::create_dir_all(&dir).map_err(|e| format!("create {}: {e}", dir.display()))?;
  let path = unique_path(&dir, &spec.name, |p| p.exists());
  *state.0.lock().unwrap() = Some(Session { spec, path: path.clone(), samples: Vec::new() });
  Ok(path.display().to_string())
}

/// A batch of encoded frames (raw body, see [`parse_samples`]). Returns the frames held so far.
#[tauri::command]
pub fn clip_video(state: tauri::State<'_, ClipState>, request: tauri::ipc::Request<'_>) -> Result<usize, String> {
  let tauri::ipc::InvokeBody::Raw(body) = request.body() else {
    return Err("clip_video expects a binary body".into());
  };
  let mut samples = parse_samples(body)?;
  let mut guard = state.0.lock().unwrap();
  let session = guard.as_mut().ok_or("no clip in progress")?;
  session.samples.append(&mut samples);
  Ok(session.samples.len())
}

#[tauri::command]
pub fn clip_cancel(state: tauri::State<'_, ClipState>) {
  *state.0.lock().unwrap() = None;
}

/// Write the file: audio range → AAC, frames passed through, interleaved.
#[tauri::command]
pub async fn clip_finish(state: tauri::State<'_, ClipState>) -> Result<ClipResult, String> {
  let session = state.0.lock().unwrap().take().ok_or("no clip in progress")?;
  tauri::async_runtime::spawn_blocking(move || write_clip(session))
    .await
    .map_err(|e| format!("clip writer: {e}"))?
}

fn write_clip(session: Session) -> Result<ClipResult, String> {
  let Session { spec, path, samples } = session;
  if samples.is_empty() {
    return Err("no video frames".into());
  }
  let mut spread = 0.0;
  let (rate, mut pcm) = match &spec.audio {
    AudioSpec::None => (0.0, Vec::new()),
    AudioSpec::Tap { start_epoch_ms } => {
      let ex = RECORDER.lock().unwrap().extract(*start_epoch_ms, spec.duration_sec)?;
      spread = ex.spread_ms;
      (ex.rate, ex.pcm)
    }
    AudioSpec::Synth { start_sec, bpm } => (48_000.0, synth_clicks(48_000.0, *start_sec, spec.duration_sec, *bpm)),
  };
  if rate > 0.0 {
    // a few milliseconds even when fades are off: a cut in the middle of a waveform clicks
    apply_fades(&mut pcm, rate, spec.fade_in_sec.max(0.004), spec.fade_out_sec.max(0.004));
  }
  let times = frame_times(&samples, spec.fps);
  let reordered = times.iter().any(|(p, d)| p != d);
  let timescale = spec.fps as i32 * 1000;
  let mut writer = native::Writer::open(&path, &spec, timescale, rate)?;
  let total_frames = pcm.len() / 2;
  let mut audio_at = 0usize;
  let mut video_at = 0usize;
  if total_frames == 0 {
    writer.end_input(1);
  }
  // The writer interleaves: an input stops taking samples while the other is behind. Feed
  // whichever is ready, the earlier one first; never wait on one input alone (the AAC encoder's
  // own delay would hold the video forever).
  let mut stalled = 0u32;
  while video_at < samples.len() || audio_at < total_frames {
    let audio_t = if audio_at < total_frames { audio_at as f64 / rate } else { f64::INFINITY };
    let video_t = if video_at < samples.len() { times[video_at].1 as f64 / timescale as f64 } else { f64::INFINITY };
    let order = if audio_t <= video_t { [1, 0] } else { [0, 1] };
    let mut fed = false;
    for which in order {
      let pending = if which == 1 { audio_at < total_frames } else { video_at < samples.len() };
      if !pending {
        continue;
      }
      match writer.ready(which) {
        r if r < 0 => return Err("the file writer stopped".into()),
        0 => continue,
        _ => {}
      }
      if which == 1 {
        // AAC likes modest blocks
        let n = (total_frames - audio_at).min(4096);
        writer.audio(&pcm[audio_at * 2..(audio_at + n) * 2], audio_at as i64)?;
        audio_at += n;
        if audio_at >= total_frames {
          writer.end_input(1);
        }
      } else {
        let (pts, dts) = times[video_at];
        writer.video(&samples[video_at].data, pts, dts, 1000, samples[video_at].key)?;
        video_at += 1;
        if video_at >= samples.len() {
          writer.end_input(0);
        }
      }
      fed = true;
      break;
    }
    if fed {
      stalled = 0;
    } else {
      stalled += 1;
      if stalled > 10_000 {
        return Err("the file writer does not take samples".into());
      }
      std::thread::sleep(std::time::Duration::from_millis(1));
    }
  }
  let end_units = (samples.len() as i64) * 1000;
  writer.finish(end_units)?;
  let bytes = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
  Ok(ClipResult {
    path: path.display().to_string(),
    bytes,
    frames: samples.len(),
    duration_sec: samples.len() as f64 / spec.fps as f64,
    audio_rate: rate,
    audio_spread_ms: spread,
    reordered,
  })
}

/// "Show in Finder" (the user's click).
#[tauri::command]
pub fn clip_reveal(path: String) -> Result<(), String> {
  if !Path::new(&path).exists() {
    return Err("the file is gone".into());
  }
  native::reveal(&path);
  Ok(())
}

/// # Safety
/// `webview` must be a live WKWebView; main thread.
#[cfg(target_os = "macos")]
pub unsafe fn keep_running(webview: *mut std::ffi::c_void, on: bool) {
  unsafe { native::sg_webview_keep_running(webview, on as i32) }
}

/// A clip is being rendered (`on`) / is over: the page keeps running although its window may be
/// hidden or closed (WebKit suspends a page that is in no window).
#[tauri::command]
pub fn clip_hold(window: tauri::WebviewWindow, on: bool) {
  #[cfg(target_os = "macos")]
  {
    let _ = window.with_webview(move |webview| {
      // SAFETY: a live WKWebView owned by the window; with_webview runs on the main thread
      unsafe { native::sg_webview_keep_running(webview.inner() as *mut std::ffi::c_void, on as i32) };
    });
  }
  #[cfg(not(target_os = "macos"))]
  let _ = (window, on);
}

/// Wall clock of this process, ms since the epoch (the same clock the recorder's anchors use);
/// the page compares it with its own Date.now().
#[tauri::command]
pub fn clip_clock() -> f64 {
  std::time::SystemTime::now()
    .duration_since(std::time::UNIX_EPOCH)
    .map(|d| d.as_secs_f64() * 1000.0)
    .unwrap_or(0.0)
}

#[cfg(target_os = "macos")]
mod native {
  use super::ClipSpec;
  use std::ffi::{CStr, CString, c_char, c_void};
  use std::path::{Path, PathBuf};

  unsafe extern "C" {
    fn sg_clip_open(
      path: *const c_char, width: i32, height: i32, avcc: *const u8, avcc_len: i32, timescale: i32, full_range: i32, audio_rate: f64,
      audio_channels: i32, audio_bitrate: i32, err: *mut c_char, err_len: i32,
    ) -> *mut c_void;
    fn sg_clip_video(handle: *mut c_void, data: *const u8, len: i32, pts: i64, dts: i64, duration: i64, key: i32, err: *mut c_char, err_len: i32) -> i32;
    fn sg_clip_audio(handle: *mut c_void, pcm: *const i16, frames: i32, start: i64, err: *mut c_char, err_len: i32) -> i32;
    fn sg_clip_finish(handle: *mut c_void, end: i64, err: *mut c_char, err_len: i32) -> i32;
    fn sg_clip_abort(handle: *mut c_void);
    fn sg_clip_ready(handle: *mut c_void, which: i32) -> i32;
    fn sg_clip_end_input(handle: *mut c_void, which: i32);
    fn sg_movies_dir(out: *mut c_char, len: i32) -> i32;
    fn sg_reveal_in_finder(path: *const c_char);
    pub fn sg_webview_keep_running(webview: *mut c_void, on: i32);
  }

  fn message(err: &[c_char]) -> String {
    let msg = unsafe { CStr::from_ptr(err.as_ptr()) }.to_string_lossy().into_owned();
    if msg.is_empty() { "clip writer failed".into() } else { msg }
  }

  pub fn movies_dir() -> Option<PathBuf> {
    let mut buf = [0 as c_char; 1024];
    (unsafe { sg_movies_dir(buf.as_mut_ptr(), buf.len() as i32) } == 1)
      .then(|| PathBuf::from(unsafe { CStr::from_ptr(buf.as_ptr()) }.to_string_lossy().into_owned()))
      .filter(|p| !p.as_os_str().is_empty())
  }

  pub fn reveal(path: &str) {
    if let Ok(c) = CString::new(path) {
      unsafe { sg_reveal_in_finder(c.as_ptr()) }
    }
  }

  /// An open file. Dropped without `finish` = cancelled, the partial file is deleted.
  pub struct Writer(*mut c_void);

  impl Writer {
    pub fn open(path: &Path, spec: &ClipSpec, timescale: i32, audio_rate: f64) -> Result<Writer, String> {
      let c_path = CString::new(path.display().to_string()).map_err(|_| "bad path".to_string())?;
      let mut err = [0 as c_char; 512];
      let handle = unsafe {
        sg_clip_open(
          c_path.as_ptr(), spec.width, spec.height, spec.avcc.as_ptr(), spec.avcc.len() as i32, timescale, spec.full_range as i32, audio_rate,
          if audio_rate > 0.0 { 2 } else { 0 }, super::AUDIO_BITRATE, err.as_mut_ptr(), err.len() as i32,
        )
      };
      if handle.is_null() { Err(message(&err)) } else { Ok(Writer(handle)) }
    }

    pub fn video(&mut self, data: &[u8], pts: i64, dts: i64, duration: i64, key: bool) -> Result<(), String> {
      let mut err = [0 as c_char; 512];
      let r = unsafe { sg_clip_video(self.0, data.as_ptr(), data.len() as i32, pts, dts, duration, key as i32, err.as_mut_ptr(), err.len() as i32) };
      if r == 0 { Ok(()) } else { Err(message(&err)) }
    }

    pub fn audio(&mut self, pcm: &[i16], start: i64) -> Result<(), String> {
      let mut err = [0 as c_char; 512];
      let r = unsafe { sg_clip_audio(self.0, pcm.as_ptr(), (pcm.len() / 2) as i32, start, err.as_mut_ptr(), err.len() as i32) };
      if r == 0 { Ok(()) } else { Err(message(&err)) }
    }

    pub fn ready(&self, which: i32) -> i32 {
      unsafe { sg_clip_ready(self.0, which) }
    }

    pub fn end_input(&mut self, which: i32) {
      unsafe { sg_clip_end_input(self.0, which) }
    }

    pub fn finish(mut self, end: i64) -> Result<(), String> {
      let mut err = [0 as c_char; 512];
      let handle = std::mem::replace(&mut self.0, std::ptr::null_mut());
      let r = unsafe { sg_clip_finish(handle, end, err.as_mut_ptr(), err.len() as i32) };
      if r == 0 { Ok(()) } else { Err(message(&err)) }
    }
  }

  impl Drop for Writer {
    fn drop(&mut self) {
      if !self.0.is_null() {
        unsafe { sg_clip_abort(self.0) }
      }
    }
  }
}

/// Windows: Media Foundation sink writer (clip_win.rs).
#[cfg(windows)]
#[path = "clip_win.rs"]
mod native;

#[cfg(not(any(target_os = "macos", windows)))]
mod native {
  use super::ClipSpec;
  use std::path::{Path, PathBuf};

  pub fn movies_dir() -> Option<PathBuf> {
    None
  }
  pub fn reveal(_path: &str) {}
  pub struct Writer;
  impl Writer {
    pub fn open(_path: &Path, _spec: &ClipSpec, _timescale: i32, _audio_rate: f64) -> Result<Writer, String> {
      Err("clip export needs macOS".into())
    }
    pub fn video(&mut self, _data: &[u8], _pts: i64, _dts: i64, _duration: i64, _key: bool) -> Result<(), String> {
      Ok(())
    }
    pub fn audio(&mut self, _pcm: &[i16], _start: i64) -> Result<(), String> {
      Ok(())
    }
    pub fn ready(&self, _which: i32) -> i32 {
      -1
    }

    pub fn end_input(&mut self, _which: i32) {}

    pub fn finish(self, _end: i64) -> Result<(), String> {
      Ok(())
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn recorder(rate: f64) -> Recorder {
    let mut r = Recorder::default();
    r.set_on(true);
    r.restart(rate);
    r
  }

  /// `secs` of a ramp (frame index in the left channel, low 15 bits) in 10 ms blocks; block k is delivered `jitter(k)` ms late
  fn feed(r: &mut Recorder, rate: f64, t0_ms: f64, secs: f64, jitter: impl Fn(usize) -> f64) {
    let block = (rate / 100.0) as usize;
    let blocks = (secs * 100.0) as usize;
    let mut n = r.total as usize;
    for k in 0..blocks {
      let stereo: Vec<f32> = (0..block).flat_map(|i| { let v = ((n + i) % 30000) as f32 / 32767.0; [v, -v] }).collect();
      n += block;
      r.push(&stereo, t0_ms + (k + 1) as f64 * 10.0 + jitter(k));
    }
  }

  #[test]
  fn extracts_the_frames_heard_at_a_wall_clock() {
    let mut r = recorder(48_000.0);
    feed(&mut r, 48_000.0, 1_000_000.0, 20.0, |k| if k % 7 == 0 { 0.0 } else { 3.0 + (k % 5) as f64 });
    // 5.0 s into the stream, 2 s long
    let ex = r.extract(1_005_000.0, 2.0).unwrap();
    assert_eq!(ex.pcm.len(), 96_000 * 2);
    let first = ex.pcm[0] as i64;
    assert!((first - (240_000 % 30000)).abs() <= 1, "first frame {first}");
    assert_eq!(ex.pcm[1], -ex.pcm[0]);
    assert!(ex.spread_ms < 10.0);
  }

  #[test]
  fn refuses_what_is_not_held_and_interrupted_audio() {
    let mut r = recorder(48_000.0);
    assert!(r.extract(0.0, 1.0).is_err());
    feed(&mut r, 48_000.0, 1_000_000.0, 5.0, |_| 0.0);
    assert!(r.extract(999_000.0, 2.0).is_err(), "before the buffer");
    assert!(r.extract(1_004_000.0, 2.0).is_err(), "runs past the live edge");
    // the player paused for 3 s: the tap was not called, the indices continue
    feed(&mut r, 48_000.0, 1_008_000.0, 5.0, |_| 0.0);
    assert!(r.extract(1_004_000.0, 6.0).is_err(), "spans the pause");
    assert!(r.extract(1_009_000.0, 2.0).is_ok(), "after the pause");
  }

  #[test]
  fn keeps_only_the_last_minutes_and_frees_when_off() {
    let mut r = recorder(8_000.0);
    feed(&mut r, 8_000.0, 0.0, KEEP_SECS + 30.0, |_| 0.0);
    assert_eq!(r.buf.len(), (KEEP_SECS * 8_000.0) as usize * 2);
    assert!(r.extract(10_000.0, 1.0).is_err());
    assert!(r.extract((KEEP_SECS) * 1000.0, 5.0).is_ok());
    let info = r.info();
    assert!(info.keeping && info.to_epoch_ms > info.from_epoch_ms);
    r.set_on(false);
    assert_eq!(r.buf.len(), 0);
    r.push(&[0.5, 0.5], 1.0);
    assert_eq!(r.buf.len(), 0, "off: nothing is kept");
  }

  #[test]
  fn fades_and_clicks() {
    let mut pcm = vec![10_000i16; 48_000 * 2];
    apply_fades(&mut pcm, 48_000.0, 0.1, 0.2);
    assert_eq!(pcm[0], 0);
    assert_eq!(pcm[pcm.len() - 1], 0);
    assert_eq!(pcm[48_000], 10_000);
    assert!(pcm[2 * 2400] > 4_000 && pcm[2 * 2400] < 6_000);
    // 120 BPM from song time 10.25 s: the first click is 0.25 s in
    let s = synth_clicks(48_000.0, 10.25, 1.0, 120.0);
    assert_eq!(s.len(), 96_000);
    let peak_at = |from: usize, to: usize| (from..to).max_by_key(|i| s[i * 2].unsigned_abs()).unwrap();
    let p = peak_at(6_000, 20_000);
    assert!((p as f64 / 48_000.0 - 0.25).abs() < 0.002, "click at {}", p as f64 / 48_000.0);
    let quiet = (0..5_000).map(|i| s[i * 2].unsigned_abs()).max().unwrap();
    assert!(quiet < 2_000);
  }

  #[test]
  fn sample_batches_and_frame_times() {
    let mut body = Vec::new();
    for (pts, key, data) in [(0i64, 1u8, vec![1u8, 2, 3]), (16_667, 0, vec![9u8; 5])] {
      body.extend_from_slice(&pts.to_le_bytes());
      body.push(key);
      body.extend_from_slice(&(data.len() as u32).to_le_bytes());
      body.extend_from_slice(&data);
    }
    let s = parse_samples(&body).unwrap();
    assert_eq!(s.len(), 2);
    assert!(s[0].key && !s[1].key);
    assert_eq!(s[1].data.len(), 5);
    assert!(parse_samples(&body[..body.len() - 1]).is_err());
    let mk = |us: &[i64]| us.iter().map(|u| VideoSample { pts_us: *u, key: false, data: vec![0] }).collect::<Vec<_>>();
    // in order: dts = pts, on the frame grid
    assert_eq!(frame_times(&mk(&[0, 16_667, 33_333, 50_000]), 60), vec![(0, 0), (1000, 1000), (2000, 2000), (3000, 3000)]);
    // I P B B order (display 0 3 1 2): decode clock shifted so dts ≤ pts
    let t = frame_times(&mk(&[0, 100_000, 33_333, 66_667]), 30);
    assert_eq!(t.iter().map(|x| x.0).collect::<Vec<_>>(), vec![0, 3000, 1000, 2000]);
    assert!(t.iter().all(|(p, d)| d <= p));
    assert!(t.windows(2).all(|w| w[1].1 - w[0].1 == 1000));
  }

  #[test]
  fn file_names() {
    assert_eq!(safe_file_name("AC/DC - Back: In Black "), "AC-DC - Back- In Black");
    assert_eq!(safe_file_name("..."), "clip");
    let dir = Path::new("/m");
    assert_eq!(unique_path(dir, "a", |_| false), dir.join("a.mp4"));
    assert_eq!(unique_path(dir, "a", |p| p == dir.join("a.mp4") || p == dir.join("a 2.mp4")), dir.join("a 3.mp4"));
  }
}
