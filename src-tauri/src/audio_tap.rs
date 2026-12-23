//! System audio without a virtual device: a Core Audio process tap (macOS 14.2+) on the app that
//! is playing now, streamed to the webview as mono float PCM.
//!
//! * target: the now-playing app's audio process object(s) (bundle id / pid from mediaremote);
//!   everything-but-us when that app is unknown to Core Audio or stays silent ([`pick_target`]).
//!   Re-targeted while running. The tap is unmuted and private: the listener's output device,
//!   volume and what they hear are never touched.
//! * permission: "System Audio Recording Only" (TCC). The prompt is shown at most once per launch
//!   and only on request; denied / undetermined are reported, never retried in a loop.
//! * data path: IOProc → lock-free ring (native/audio_tap.m) → reader thread → [`Hub`] →
//!   long-polled `audiotap://localhost/pull` responses. The page fetches from a Worker, so audio
//!   keeps flowing while the main thread is busy drawing.
use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::http::{Request, Response, StatusCode};
use tauri::{AppHandle, Emitter, Manager, UriSchemeResponder};

use crate::now_playing::NowPlayingState;

pub const EVENT_STATUS: &str = "audio-tap-status";
pub const SCHEME: &str = "audiotap";
const MAGIC: u32 = 0x3154_4753; // "SGT1" little endian
pub const HEADER_BYTES: usize = 40;
/// seconds of audio kept for a reader that fell behind
const HUB_SECONDS: f64 = 1.0;
/// a new reader starts this far behind the live edge (frames)
const JOIN_BACKLOG_FRAMES: usize = 1024;
/// a pull with nothing new is answered empty after this long
const PULL_TIMEOUT: Duration = Duration::from_millis(1000);
const SUPERVISOR_TICK: Duration = Duration::from_millis(400);
/// the now-playing app plays, but none of its processes runs output for this long → global tap
pub const SILENT_MATCH_SECS: f64 = 3.0;
/// IOProc not called for this long → the tap is dead (device change, coreaudiod restart)
const STALL: Duration = Duration::from_millis(2500);
const RESTART_BACKOFF: Duration = Duration::from_secs(3);

// ---- pure: which processes to tap ------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AudioProcess {
  pub object_id: u32,
  pub pid: i32,
  pub bundle_id: String,
  pub running_output: bool,
}

/// What mediaremote says about the now-playing app.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct PlayerHint {
  pub bundle_id: Option<String>,
  pub parent_bundle_id: Option<String>,
  pub pid: Option<i32>,
  pub playing: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TapTarget {
  /// stereo mixdown of these process objects (sorted)
  Processes(Vec<u32>),
  /// the whole output mix except this app
  Global,
}

/// `candidate` belongs to the app `bundle`: the app itself or one of its helpers
/// ("com.spotify.client" → "com.spotify.client.helper", "com.google.Chrome.helper").
fn bundle_matches(candidate: &str, bundle: &str) -> bool {
  !bundle.is_empty()
    && (candidate == bundle
      || candidate
        .strip_prefix(bundle)
        .is_some_and(|rest| rest.starts_with('.')))
}

/// Process objects of the now-playing app, by pid, bundle id, parent bundle id and helper prefix.
pub fn matching_processes<'a>(procs: &'a [AudioProcess], hint: &PlayerHint, own_pid: i32) -> Vec<&'a AudioProcess> {
  procs
    .iter()
    .filter(|p| p.pid != own_pid)
    .filter(|p| {
      hint.pid.is_some_and(|pid| pid == p.pid)
        || hint.bundle_id.as_deref().is_some_and(|b| bundle_matches(&p.bundle_id, b))
        || hint.parent_bundle_id.as_deref().is_some_and(|b| bundle_matches(&p.bundle_id, b))
    })
    .collect()
}

/// The tap to run now.
///
/// * no now-playing app, or none of its processes is known to Core Audio → [`TapTarget::Global`]
/// * its processes are known → tap exactly those (all of them: a helper may start output later)
/// * it is playing, but none of them has been running output for [`SILENT_MATCH_SECS`]
///   (`silent_secs`): the sound comes out of a process we cannot attribute → global
pub fn pick_target(procs: &[AudioProcess], hint: Option<&PlayerHint>, own_pid: i32, silent_secs: f64) -> TapTarget {
  let Some(hint) = hint else { return TapTarget::Global };
  let matched = matching_processes(procs, hint, own_pid);
  if matched.is_empty() {
    return TapTarget::Global;
  }
  if hint.playing && silent_secs >= SILENT_MATCH_SECS && !matched.iter().any(|p| p.running_output) {
    return TapTarget::Global;
  }
  let mut ids: Vec<u32> = matched.iter().map(|p| p.object_id).collect();
  ids.sort_unstable();
  ids.dedup();
  TapTarget::Processes(ids)
}

// ---- pure: PCM hub + wire format ---------------------------------------------------------------

/// Mono PCM of the running tap, addressed by a running frame index. A restart of the tap bumps
/// `generation` and restarts the index.
#[derive(Debug, Default)]
pub struct Hub {
  pub generation: u32,
  pub sample_rate: f64,
  buf: VecDeque<f32>,
  /// index of the frame after the newest one
  next_frame: u64,
  /// wall clock (Unix ms) at which the newest frame was delivered by Core Audio
  end_epoch_ms: f64,
}

impl Hub {
  pub fn restart(&mut self, sample_rate: f64) {
    self.generation = self.generation.wrapping_add(1).max(1);
    self.sample_rate = sample_rate;
    self.buf.clear();
    self.next_frame = 0;
    self.end_epoch_ms = 0.0;
  }

  /// The tap stopped: readers see generation 0 / rate 0.
  pub fn close(&mut self) {
    self.sample_rate = 0.0;
    self.buf.clear();
    self.next_frame = 0;
  }

  pub fn is_open(&self) -> bool {
    self.sample_rate > 0.0
  }

  pub fn push(&mut self, samples: &[f32], end_epoch_ms: f64) {
    let cap = (self.sample_rate * HUB_SECONDS) as usize;
    self.buf.extend(samples.iter().copied());
    while self.buf.len() > cap.max(samples.len()) {
      self.buf.pop_front();
    }
    self.next_frame += samples.len() as u64;
    self.end_epoch_ms = end_epoch_ms;
  }

  /// Does a reader that has everything before `after` of generation `generation` get data now?
  /// A reader of the current stream is answered once `min` new frames are there (it may ask for
  /// several Core Audio blocks per response to make fewer requests); a reader of another
  /// generation at once.
  pub fn ready(&self, generation: u32, after: u64, min: u32) -> bool {
    if !self.is_open() {
      return false;
    }
    generation != self.generation || after + u64::from(min.max(1)) <= self.next_frame
  }

  /// Response body for a reader at (`generation`, `after`): header + every newer frame. A reader
  /// of another generation (or one that fell out of the buffer) joins near the live edge.
  pub fn encode(&self, generation: u32, after: u64) -> Vec<u8> {
    if !self.is_open() {
      return encode_block(0, 0.0, 0, 0.0, &[]);
    }
    let oldest = self.next_frame - self.buf.len() as u64;
    let mut from = if generation != self.generation {
      self.next_frame.saturating_sub(JOIN_BACKLOG_FRAMES as u64)
    } else {
      after.min(self.next_frame)
    };
    if from < oldest {
      // fell out of the buffer: skip to the live edge rather than replaying a second of audio
      from = self.next_frame.saturating_sub(JOIN_BACKLOG_FRAMES as u64).max(oldest);
    }
    let skip = (from - oldest) as usize;
    let (a, b) = self.buf.as_slices();
    let mut samples: Vec<f32> = Vec::with_capacity(self.buf.len() - skip);
    if skip < a.len() {
      samples.extend_from_slice(&a[skip..]);
      samples.extend_from_slice(b);
    } else {
      samples.extend_from_slice(&b[skip - a.len()..]);
    }
    encode_block(self.generation, self.sample_rate, from, self.end_epoch_ms, &samples)
  }
}

/// Wire format of one pull response (little endian):
/// `u32 magic · u32 generation · f64 sampleRate · f64 firstFrame · f64 endEpochMs · u32 frames · u32 0 · f32 × frames`
/// generation 0 = no tap running.
pub fn encode_block(generation: u32, sample_rate: f64, first_frame: u64, end_epoch_ms: f64, samples: &[f32]) -> Vec<u8> {
  let mut out = Vec::with_capacity(HEADER_BYTES + samples.len() * 4);
  out.extend_from_slice(&MAGIC.to_le_bytes());
  out.extend_from_slice(&generation.to_le_bytes());
  out.extend_from_slice(&sample_rate.to_le_bytes());
  out.extend_from_slice(&(first_frame as f64).to_le_bytes());
  out.extend_from_slice(&end_epoch_ms.to_le_bytes());
  out.extend_from_slice(&(samples.len() as u32).to_le_bytes());
  out.extend_from_slice(&0u32.to_le_bytes());
  for s in samples {
    out.extend_from_slice(&s.to_le_bytes());
  }
  out
}

/// `gen`, `after` and `min` of `/pull?gen=3&after=48000&min=1024` (missing / malformed → 0, 0, 1).
/// `min` is capped at a quarter second of audio.
pub fn parse_pull_query(query: Option<&str>) -> (u32, u64, u32) {
  let mut generation = 0u32;
  let mut after = 0u64;
  let mut min = 1u32;
  for pair in query.unwrap_or("").split('&') {
    match pair.split_once('=') {
      Some(("gen", v)) => generation = v.parse().unwrap_or(0),
      Some(("after", v)) => after = v.parse::<f64>().map(|f| f.max(0.0) as u64).unwrap_or(0),
      Some(("min", v)) => min = v.parse::<u32>().unwrap_or(1).clamp(1, 12_000),
      _ => {}
    }
  }
  (generation, after, min)
}

// ---- status ----------------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Permission {
  Granted,
  Denied,
  Undetermined,
  Unsupported,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TapStatus {
  /// macOS 14.2+ with the tap API present
  pub supported: bool,
  pub permission: Permission,
  /// false when the permission state had to be guessed from the samples
  pub permission_known: bool,
  /// the prompt was requested in this launch but the system refused to show it (the state is
  /// still "undetermined"): the process TCC holds responsible for us cannot ask — see
  /// [`own_tcc_identity`]. Nothing will change until the app is started another way.
  pub prompt_unavailable: bool,
  /// the frontend asked for the tap
  pub wanted: bool,
  pub running: bool,
  /// "process" | "global" | null
  pub target: Option<String>,
  /// bundle ids of the tapped processes (empty for the global tap)
  pub target_bundles: Vec<String>,
  pub target_pids: Vec<i32>,
  pub sample_rate: f64,
  /// frames per Core Audio callback (the block size of the stream)
  pub block_frames: u32,
  pub generation: u32,
  pub restarts: u32,
  /// why the tap was last rebuilt ("target", "stalled", "rate")
  pub restart_reason: Option<String>,
  /// peak |sample| of the last ~second (0 = digital silence)
  pub peak: f32,
  pub error: Option<String>,
}

impl Default for TapStatus {
  fn default() -> Self {
    Self {
      supported: false,
      permission: Permission::Unsupported,
      permission_known: true,
      prompt_unavailable: false,
      wanted: false,
      running: false,
      target: None,
      target_bundles: Vec::new(),
      target_pids: Vec::new(),
      sample_rate: 0.0,
      block_frames: 0,
      generation: 0,
      restarts: 0,
      restart_reason: None,
      peak: 0.0,
      error: None,
    }
  }
}

// ---- runtime ---------------------------------------------------------------------------------

struct Waiter {
  generation: u32,
  after: u64,
  min: u32,
  responder: UriSchemeResponder,
  since: Instant,
}

struct Session {
  target: TapTarget,
  stop: Arc<AtomicBool>,
  thread: Option<std::thread::JoinHandle<()>>,
  started: Instant,
  /// reader's view of the IOProc counter, for stall detection
  last_callbacks: u64,
  last_progress: Instant,
}

#[derive(Default)]
struct Inner {
  status: TapStatus,
  emitted: Option<TapStatus>,
  hub: Hub,
  waiters: Vec<Waiter>,
  shutdown: bool,
  /// the permission prompt was asked for in this launch
  prompted: bool,
  /// samples were non-zero at some point: capture is certainly allowed
  heard: bool,
  /// running peak of the current second / when it started
  peak_acc: f32,
  peak_since: Option<Instant>,
  /// when the reader thread last delivered samples (a tap that is not called keeps no peak)
  last_push: Option<Instant>,
  /// IOProc calls reported by the reader thread
  callbacks: u64,
  /// the reader thread saw the tap's sample rate change
  rate_changed: bool,
}

#[derive(Clone, Default)]
pub struct TapState(Arc<Mutex<Inner>>);

fn respond(responder: UriSchemeResponder, body: Vec<u8>) {
  let response = Response::builder()
    .status(StatusCode::OK)
    .header("Content-Type", "application/octet-stream")
    .header("Cache-Control", "no-store")
    // the dev page lives on http://localhost:5173, the packaged one on tauri://localhost
    .header("Access-Control-Allow-Origin", "*")
    .body(body)
    .unwrap_or_else(|_| Response::new(Vec::new()));
  responder.respond(response);
}

impl TapState {
  pub fn status(&self) -> TapStatus {
    self.0.lock().unwrap().status.clone()
  }

  pub fn shutdown(&self) {
    let mut inner = self.0.lock().unwrap();
    inner.shutdown = true;
    inner.status.wanted = false;
  }

  /// `audiotap://localhost/pull?gen=G&after=N`: answered at once when there is newer audio,
  /// otherwise when the next block arrives (or empty after [`PULL_TIMEOUT`]).
  pub fn handle_request(&self, request: Request<Vec<u8>>, responder: UriSchemeResponder) {
    let (generation, after, min) = parse_pull_query(request.uri().query());
    let mut inner = self.0.lock().unwrap();
    if inner.hub.ready(generation, after, min) {
      let body = inner.hub.encode(generation, after);
      drop(inner);
      respond(responder, body);
    } else {
      inner.waiters.push(Waiter { generation, after, min, responder, since: Instant::now() });
    }
  }

  fn push(&self, samples: &[f32], end_epoch_ms: f64, callbacks: u64) {
    let mut ready = Vec::new();
    {
      let mut inner = self.0.lock().unwrap();
      inner.hub.push(samples, end_epoch_ms);
      inner.callbacks = callbacks;
      let peak = samples.iter().fold(0f32, |m, s| m.max(s.abs()));
      inner.peak_acc = inner.peak_acc.max(peak);
      if peak > 0.0 {
        inner.heard = true;
      }
      let now = Instant::now();
      inner.last_push = Some(now);
      if inner.peak_since.is_none_or(|t| now.duration_since(t) >= Duration::from_secs(1)) {
        inner.status.peak = inner.peak_acc;
        inner.peak_acc = 0.0;
        inner.peak_since = Some(now);
      }
      let mut i = 0;
      while i < inner.waiters.len() {
        if inner.hub.ready(inner.waiters[i].generation, inner.waiters[i].after, inner.waiters[i].min) {
          let w = inner.waiters.swap_remove(i);
          let body = inner.hub.encode(w.generation, w.after);
          ready.push((w.responder, body));
        } else {
          i += 1;
        }
      }
    }
    for (responder, body) in ready {
      respond(responder, body);
    }
  }

  /// Answer pulls that waited too long (and all of them when the tap is closed).
  fn expire_waiters(&self, all: bool) {
    let mut ready = Vec::new();
    {
      let mut inner = self.0.lock().unwrap();
      let now = Instant::now();
      let mut i = 0;
      while i < inner.waiters.len() {
        if all || now.duration_since(inner.waiters[i].since) >= PULL_TIMEOUT {
          let w = inner.waiters.swap_remove(i);
          let body = inner.hub.encode(w.generation, w.after);
          ready.push((w.responder, body));
        } else {
          i += 1;
        }
      }
    }
    for (responder, body) in ready {
      respond(responder, body);
    }
  }

  fn emit_if_changed(&self, app: &AppHandle) {
    let status = {
      let mut inner = self.0.lock().unwrap();
      // the peak is a meter, not a state: only its silent / audible edge is worth an event
      let mut key = inner.status.clone();
      key.peak = if key.peak > 0.0 { 1.0 } else { 0.0 };
      if inner.emitted.as_ref() == Some(&key) {
        return;
      }
      inner.emitted = Some(key);
      inner.status.clone()
    };
    let _ = app.emit(EVENT_STATUS, &status);
  }
}

#[cfg(target_os = "macos")]
mod native {
  use super::AudioProcess;
  use std::ffi::{CStr, c_char, c_void};
  use std::sync::atomic::{AtomicI32, Ordering};

  #[repr(C)]
  struct RawProcess {
    object_id: u32,
    pid: i32,
    running_output: u8,
    bundle_id: [c_char; 256],
  }

  unsafe extern "C" {
    fn sg_tap_supported() -> i32;
    fn sg_tap_permission() -> i32;
    fn sg_tap_request_permission(done: Option<extern "C" fn(i32, *mut c_void)>, ctx: *mut c_void) -> i32;
    fn sg_disclaim_and_reexec() -> i32;
    fn sg_input_device_present(needle: *const c_char) -> i32;
    fn sg_tap_list_processes(out: *mut RawProcess, max: i32) -> i32;
    fn sg_tap_start(objects: *const u32, n: i32, err: *mut c_char, err_len: i32) -> *mut c_void;
    fn sg_tap_sample_rate(handle: *mut c_void) -> f64;
    fn sg_tap_current_rate(handle: *mut c_void) -> f64;
    fn sg_tap_callbacks(handle: *mut c_void) -> u64;
    fn sg_tap_read2(handle: *mut c_void, out: *mut f32, stereo: *mut f32, max: i32, timeout_ms: i32, end_epoch_ns: *mut u64, first_frame: *mut u64) -> i32;
    fn sg_tap_stop(handle: *mut c_void);
  }

  pub fn supported() -> bool {
    unsafe { sg_tap_supported() == 1 }
  }

  /// 0 granted · 1 denied · 2 not determined · -1 cannot tell
  pub fn permission() -> i32 {
    unsafe { sg_tap_permission() }
  }

  /// answer of the last permission request: -1 none yet (not asked, or the dialog is open),
  /// 0 not granted, 1 granted
  pub static PROMPT_RESULT: AtomicI32 = AtomicI32::new(-1);

  extern "C" fn permission_done(granted: i32, _ctx: *mut c_void) {
    PROMPT_RESULT.store(if granted != 0 { 1 } else { 0 }, Ordering::SeqCst);
  }

  /// A BlackHole input device exists (the fallback source; needs no permission to find out).
  pub fn blackhole_present() -> bool {
    unsafe { sg_input_device_present(c"blackhole".as_ptr()) == 1 }
  }

  /// See native/audio_tap.m: returns only when the process was not replaced.
  pub fn disclaim_and_reexec() -> i32 {
    unsafe { sg_disclaim_and_reexec() }
  }

  /// false when the request entry point is missing (the system prompts on first capture instead)
  pub fn request_permission() -> bool {
    unsafe { sg_tap_request_permission(Some(permission_done), std::ptr::null_mut()) == 1 }
  }

  pub fn list_processes() -> Vec<AudioProcess> {
    const MAX: usize = 256;
    let mut raw: Vec<RawProcess> = Vec::with_capacity(MAX);
    let n = unsafe { sg_tap_list_processes(raw.as_mut_ptr(), MAX as i32) };
    unsafe { raw.set_len(n.clamp(0, MAX as i32) as usize) };
    raw
      .iter()
      .map(|p| AudioProcess {
        object_id: p.object_id,
        pid: p.pid,
        bundle_id: unsafe { CStr::from_ptr(p.bundle_id.as_ptr()) }.to_string_lossy().into_owned(),
        running_output: p.running_output != 0,
      })
      .collect()
  }

  /// A running tap. Stopped (tap + private aggregate device destroyed) on drop.
  pub struct Tap(*mut c_void);
  // the handle is only used from the reader thread after creation
  unsafe impl Send for Tap {}

  impl Tap {
    pub fn start(objects: &[u32]) -> Result<Tap, String> {
      let mut err = [0 as c_char; 256];
      let handle = unsafe { sg_tap_start(objects.as_ptr(), objects.len() as i32, err.as_mut_ptr(), err.len() as i32) };
      if handle.is_null() {
        let msg = unsafe { CStr::from_ptr(err.as_ptr()) }.to_string_lossy().into_owned();
        return Err(if msg.is_empty() { "could not start the audio tap".into() } else { msg });
      }
      Ok(Tap(handle))
    }
    pub fn sample_rate(&self) -> f64 {
      unsafe { sg_tap_sample_rate(self.0) }
    }
    pub fn current_rate(&self) -> f64 {
      unsafe { sg_tap_current_rate(self.0) }
    }
    pub fn callbacks(&self) -> u64 {
      unsafe { sg_tap_callbacks(self.0) }
    }
    /// (frames, wall clock ms of the last frame). `stereo` (2 × out.len()) gets the same frames
    /// interleaved L R (clip export keeps them, clip.rs).
    pub fn read(&mut self, out: &mut [f32], stereo: &mut [f32], timeout_ms: i32) -> (usize, f64) {
      debug_assert!(stereo.len() >= out.len() * 2);
      let mut end_ns = 0u64;
      let mut first = 0u64;
      let n = unsafe { sg_tap_read2(self.0, out.as_mut_ptr(), stereo.as_mut_ptr(), out.len() as i32, timeout_ms, &mut end_ns, &mut first) };
      (n.max(0) as usize, end_ns as f64 / 1e6)
    }
  }

  impl Drop for Tap {
    fn drop(&mut self) {
      unsafe { sg_tap_stop(self.0) }
    }
  }
}

#[cfg(target_os = "macos")]
fn permission_now(heard: bool) -> (Permission, bool) {
  if !native::supported() {
    return (Permission::Unsupported, true);
  }
  match native::permission() {
    0 => (Permission::Granted, true),
    1 => (Permission::Denied, true),
    2 => (Permission::Undetermined, true),
    // no way to ask: audible samples prove it, silence proves nothing
    _ => (if heard { Permission::Granted } else { Permission::Undetermined }, false),
  }
}

/// The prompt was requested, the system answered "no" and the state is still undetermined: it
/// never showed a dialog (a refusal by the user would have made the state "denied").
#[cfg(target_os = "macos")]
fn prompt_unavailable(prompted: bool, permission: Permission) -> bool {
  prompted && permission == Permission::Undetermined && native::PROMPT_RESULT.load(Ordering::SeqCst) == 0
}

/// Make this process its own TCC subject when the launcher's identity cannot be granted audio
/// capture (dev binary started from a terminal / IDE / agent session). Call first thing in
/// `run()`: when it acts, the process image is replaced and this never returns.
#[cfg(target_os = "macos")]
pub fn own_tcc_identity() {
  if !native::supported() || native::permission() == 0 {
    return; // nothing to gain: no tap on this system, or capture is already allowed as we are
  }
  if native::disclaim_and_reexec() < 0 {
    eprintln!("audio tap: could not re-exec with our own TCC identity; the audio prompt may not appear");
  }
}

#[cfg(not(target_os = "macos"))]
pub fn own_tcc_identity() {}

#[cfg(target_os = "macos")]
fn hint_from(np: &NowPlayingState) -> Option<PlayerHint> {
  let s = np.snapshot();
  if !s.active {
    return None;
  }
  Some(PlayerHint {
    bundle_id: s.bundle_id,
    parent_bundle_id: s.parent_bundle_id,
    pid: s.process_id.and_then(|p| i32::try_from(p).ok()),
    playing: s.playing,
  })
}

#[cfg(target_os = "macos")]
fn stop_session(state: &TapState, session: &mut Option<Session>) {
  if let Some(mut s) = session.take() {
    s.stop.store(true, Ordering::SeqCst);
    if let Some(t) = s.thread.take() {
      let _ = t.join();
    }
    {
      let mut inner = state.0.lock().unwrap();
      inner.hub.close();
      inner.status.running = false;
      inner.status.target = None;
      inner.status.target_bundles.clear();
      inner.status.target_pids.clear();
      inner.status.sample_rate = 0.0;
      inner.status.block_frames = 0;
      inner.status.peak = 0.0;
    }
    state.expire_waiters(true);
  }
}

#[cfg(target_os = "macos")]
fn start_session(state: &TapState, target: &TapTarget, procs: &[AudioProcess]) -> Result<Session, String> {
  let objects: &[u32] = match target {
    TapTarget::Processes(ids) => ids,
    TapTarget::Global => &[],
  };
  let mut tap = native::Tap::start(objects)?;
  let rate = tap.sample_rate();
  crate::clip::recorder_restart(rate);
  {
    let mut inner = state.0.lock().unwrap();
    inner.hub.restart(rate);
    inner.callbacks = 0;
    inner.rate_changed = false;
    inner.peak_acc = 0.0;
    inner.peak_since = None;
    inner.last_push = None;
    let generation = inner.hub.generation;
    let st = &mut inner.status;
    st.running = true;
    st.error = None;
    st.sample_rate = rate;
    st.generation = generation;
    st.block_frames = 0;
    st.peak = 0.0;
    st.target = Some(if objects.is_empty() { "global" } else { "process" }.into());
    let tapped: Vec<&AudioProcess> = procs.iter().filter(|p| objects.contains(&p.object_id)).collect();
    st.target_pids = tapped.iter().map(|p| p.pid).collect();
    let mut bundles: Vec<String> = tapped.iter().map(|p| p.bundle_id.clone()).filter(|b| !b.is_empty()).collect();
    bundles.sort();
    bundles.dedup();
    st.target_bundles = bundles;
  }
  let stop = Arc::new(AtomicBool::new(false));
  let thread = {
    let stop = stop.clone();
    let state = state.clone();
    std::thread::Builder::new()
      .name("audio-tap".into())
      .spawn(move || {
        let mut buf = vec![0f32; 16384];
        let mut stereo = vec![0f32; 16384 * 2];
        let mut calls_seen = 0u64;
        let mut rate_checked = Instant::now();
        while !stop.load(Ordering::SeqCst) {
          if rate_checked.elapsed() >= Duration::from_secs(2) {
            rate_checked = Instant::now();
            let now_rate = tap.current_rate();
            if now_rate > 0.0 && (now_rate - rate).abs() > 0.5 {
              state.0.lock().unwrap().rate_changed = true;
            }
          }
          let (n, end_ms) = tap.read(&mut buf, &mut stereo, 100);
          let calls = tap.callbacks();
          if n == 0 {
            if calls != calls_seen {
              calls_seen = calls;
              state.0.lock().unwrap().callbacks = calls;
            }
            continue;
          }
          // frames per callback, for the status (the stream's block size)
          let delta = calls.saturating_sub(calls_seen).max(1);
          calls_seen = calls;
          state.push(&buf[..n], end_ms, calls);
          crate::clip::recorder_push(&stereo[..n * 2], end_ms);
          let block = (n as u64 / delta) as u32;
          let mut inner = state.0.lock().unwrap();
          if inner.status.block_frames == 0 || block < inner.status.block_frames {
            inner.status.block_frames = block;
          }
        }
        drop(tap);
      })
      .map_err(|e| format!("audio tap thread: {e}"))?
  };
  let now = Instant::now();
  Ok(Session { target: target.clone(), stop, thread: Some(thread), started: now, last_callbacks: 0, last_progress: now })
}

/// Start the supervisor thread. Call once from `setup`. It idles (one cheap lock every
/// [`SUPERVISOR_TICK`]) until the frontend asks for the tap.
#[cfg(target_os = "macos")]
pub fn start(app: AppHandle, state: TapState) {
  {
    let mut inner = state.0.lock().unwrap();
    let (permission, known) = permission_now(false);
    inner.status.supported = native::supported();
    inner.status.permission = permission;
    inner.status.permission_known = known;
  }
  std::thread::Builder::new()
    .name("audio-tap-supervisor".into())
    .spawn(move || {
      let own_pid = std::process::id() as i32;
      let np = app.state::<NowPlayingState>().inner().clone();
      let mut session: Option<Session> = None;
      let mut silent_since: Option<Instant> = None;
      let mut last_failure: Option<Instant> = None;
      loop {
        std::thread::sleep(SUPERVISOR_TICK);
        let (shutdown, wanted, heard, prompted, callbacks) = {
          let inner = state.0.lock().unwrap();
          (inner.shutdown, inner.status.wanted, inner.heard, inner.prompted, inner.callbacks)
        };
        if shutdown {
          stop_session(&state, &mut session);
          break;
        }
        state.expire_waiters(false);
        let (permission, known) = permission_now(heard);
        {
          let mut inner = state.0.lock().unwrap();
          inner.status.permission = permission;
          inner.status.permission_known = known;
          inner.status.prompt_unavailable = prompt_unavailable(prompted, permission);
          // the meter is only refreshed by arriving audio: no callbacks = no signal
          if inner.last_push.is_none_or(|t| t.elapsed() >= Duration::from_millis(1500)) {
            inner.status.peak = 0.0;
            inner.peak_acc = 0.0;
          }
        }
        // run only when capture is allowed — or when the system itself has to ask on first
        // capture (no way to ask up front) and the frontend requested the prompt
        let allowed = match permission {
          Permission::Granted => true,
          Permission::Undetermined => !known && prompted,
          _ => false,
        };
        if !wanted || !allowed {
          stop_session(&state, &mut session);
          silent_since = None;
          state.emit_if_changed(&app);
          continue;
        }

        let procs = native::list_processes();
        let hint = hint_from(&np);
        let matched_running = hint
          .as_ref()
          .is_some_and(|h| matching_processes(&procs, h, own_pid).iter().any(|p| p.running_output));
        if matched_running || !hint.as_ref().is_some_and(|h| h.playing) {
          silent_since = None;
        } else if silent_since.is_none() {
          silent_since = Some(Instant::now());
        }
        let silent_secs = silent_since.map_or(0.0, |t| t.elapsed().as_secs_f64());
        let target = pick_target(&procs, hint.as_ref(), own_pid, silent_secs);

        let mut restart: Option<String> = None;
        if let Some(s) = session.as_mut() {
          if s.target != target {
            restart = Some(format!("target {:?} -> {:?}", s.target, target));
          } else {
            if callbacks != s.last_callbacks {
              s.last_callbacks = callbacks;
              s.last_progress = Instant::now();
            }
            // an idle tap is not called at all; only silence from a process that claims to be
            // playing (or, for the global tap, from a system that is) means the tap is dead
            let expecting = match &s.target {
              TapTarget::Processes(ids) => procs.iter().any(|p| p.running_output && ids.contains(&p.object_id)),
              TapTarget::Global => procs.iter().any(|p| p.running_output && p.pid != own_pid),
            };
            if !expecting {
              s.last_progress = Instant::now();
            }
            let stalled = s.last_progress.elapsed() >= STALL && s.started.elapsed() >= RESTART_BACKOFF;
            if stalled {
              log::warn!("audio tap: no callbacks for {:?}, restarting", s.last_progress.elapsed());
              restart = Some("stalled".into());
            }
          }
        }
        // the output format changed under the tap (44.1 ↔ 48 kHz device): rebuild at the new rate
        if session.is_some() && std::mem::take(&mut state.0.lock().unwrap().rate_changed) {
          log::info!("audio tap: sample rate changed, restarting");
          restart = Some("rate".into());
        }
        if let Some(reason) = restart {
          stop_session(&state, &mut session);
          let mut inner = state.0.lock().unwrap();
          inner.status.restarts += 1;
          inner.status.restart_reason = Some(reason);
        }
        if session.is_none() && last_failure.is_none_or(|t| t.elapsed() >= RESTART_BACKOFF) {
          match start_session(&state, &target, &procs) {
            Ok(s) => {
              log::info!("audio tap: started ({:?})", s.target);
              session = Some(s);
              last_failure = None;
            }
            Err(err) => {
              log::error!("audio tap: {err}");
              state.0.lock().unwrap().status.error = Some(err);
              last_failure = Some(Instant::now());
            }
          }
        }
        state.emit_if_changed(&app);
      }
    })
    .expect("failed to spawn audio-tap supervisor");
}

/// Windows: WASAPI loopback of the default output device (audio_win.rs).
#[cfg(windows)]
#[path = "audio_win.rs"]
mod win;

#[cfg(windows)]
pub fn start(app: AppHandle, state: TapState) {
  win::start(app, state);
}

#[cfg(not(any(target_os = "macos", windows)))]
pub fn start(_app: AppHandle, _state: TapState) {}

/// Ask for the tap. `prompt` = the system permission dialog may be shown (once per launch) when
/// the state is "not determined"; without it an undetermined state just stays reported.
/// The word aligner needs the same system version (align.rs).
#[cfg(target_os = "macos")]
pub fn system_supported() -> bool {
  native::supported()
}
#[cfg(not(target_os = "macos"))]
pub fn system_supported() -> bool {
  false
}

#[tauri::command]
pub fn audio_tap_start(state: tauri::State<'_, TapState>, prompt: bool) -> TapStatus {
  #[cfg(target_os = "macos")]
  {
    let ask = {
      let mut inner = state.0.lock().unwrap();
      inner.status.wanted = true;
      inner.status.error = None;
      let (permission, known) = permission_now(inner.heard);
      inner.status.permission = permission;
      inner.status.permission_known = known;
      inner.status.prompt_unavailable = prompt_unavailable(inner.prompted, permission);
      let ask = prompt && !inner.prompted && permission == Permission::Undetermined;
      if ask {
        inner.prompted = true;
      }
      ask && known
    };
    // outside the lock: the request can call back synchronously
    if ask {
      native::request_permission();
    }
  }
  #[cfg(not(target_os = "macos"))]
  let _ = prompt;
  state.status()
}

#[tauri::command]
pub fn audio_tap_stop(state: tauri::State<'_, TapState>) -> TapStatus {
  state.0.lock().unwrap().status.wanted = false;
  state.status()
}

#[tauri::command]
pub fn audio_tap_status(state: tauri::State<'_, TapState>) -> TapStatus {
  #[cfg(target_os = "macos")]
  {
    let mut inner = state.0.lock().unwrap();
    let (permission, known) = permission_now(inner.heard);
    inner.status.permission = permission;
    inner.status.permission_known = known;
  }
  state.status()
}

/// Is a BlackHole input device installed? The page cannot tell before microphone access was
/// granted (device labels are empty until then); Core Audio can.
#[tauri::command]
pub fn audio_blackhole_present() -> bool {
  #[cfg(target_os = "macos")]
  {
    native::blackhole_present()
  }
  #[cfg(not(target_os = "macos"))]
  {
    false
  }
}

/// Open System Settings → Privacy & Security → Screen & System Audio Recording.
#[tauri::command]
pub fn audio_tap_open_settings() -> Result<(), String> {
  #[cfg(target_os = "macos")]
  {
    std::process::Command::new("/usr/bin/open")
      .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_AudioCapture")
      .status()
      .map_err(|e| format!("could not open System Settings: {e}"))?;
  }
  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;

  fn p(object_id: u32, pid: i32, bundle: &str, running: bool) -> AudioProcess {
    AudioProcess { object_id, pid, bundle_id: bundle.into(), running_output: running }
  }

  fn hint(bundle: &str, pid: Option<i32>, playing: bool) -> PlayerHint {
    PlayerHint { bundle_id: Some(bundle.into()), parent_bundle_id: None, pid, playing }
  }

  fn procs() -> Vec<AudioProcess> {
    vec![
      p(118, 341, "com.apple.mediaremoted", false),
      p(129, 726, "com.apple.Music", true),
      p(140, 1640, "com.apple.WebKit.GPU", false),
      p(141, 1832, "com.spotify.client", false),
      p(150, 1900, "com.spotify.client.helper", true),
      p(160, 4000, "com.emir.sarkigorsel", false),
    ]
  }

  #[test]
  fn taps_the_now_playing_app() {
    let t = pick_target(&procs(), Some(&hint("com.apple.Music", Some(726), true)), 4000, 0.0);
    assert_eq!(t, TapTarget::Processes(vec![129]));
  }

  #[test]
  fn spotify_includes_its_helpers() {
    let t = pick_target(&procs(), Some(&hint("com.spotify.client", Some(1832), true)), 4000, 0.0);
    assert_eq!(t, TapTarget::Processes(vec![141, 150]));
    // a look-alike bundle id is not a helper
    let mut ps = procs();
    ps.push(p(170, 5000, "com.spotify.clientele", true));
    let t = pick_target(&ps, Some(&hint("com.spotify.client", None, true)), 4000, 0.0);
    assert_eq!(t, TapTarget::Processes(vec![141, 150]));
  }

  #[test]
  fn parent_bundle_and_pid_match() {
    // Safari plays through a WebKit process: mediaremote names the parent app
    let h = PlayerHint { bundle_id: Some("com.apple.WebKit.GPU".into()), parent_bundle_id: Some("com.apple.Safari".into()), pid: Some(1640), playing: true };
    assert_eq!(pick_target(&procs(), Some(&h), 4000, 0.0), TapTarget::Processes(vec![140]));
    // pid alone is enough (bundle id unknown to Core Audio)
    let h = PlayerHint { bundle_id: Some("org.example.player".into()), parent_bundle_id: None, pid: Some(341), playing: true };
    assert_eq!(pick_target(&procs(), Some(&h), 4000, 0.0), TapTarget::Processes(vec![118]));
  }

  #[test]
  fn global_when_unknown_or_nothing_playing() {
    assert_eq!(pick_target(&procs(), None, 4000, 0.0), TapTarget::Global);
    assert_eq!(pick_target(&procs(), Some(&hint("org.example.player", None, true)), 4000, 0.0), TapTarget::Global);
    // our own process never counts as the player
    assert_eq!(pick_target(&procs(), Some(&hint("com.emir.sarkigorsel", Some(4000), true)), 4000, 0.0), TapTarget::Global);
  }

  #[test]
  fn global_when_the_player_stays_silent_while_playing() {
    let mut ps = procs();
    ps[3].running_output = false;
    ps.remove(4); // no helper: Spotify itself, not running output
    let h = hint("com.spotify.client", Some(1832), true);
    assert_eq!(pick_target(&ps, Some(&h), 4000, 1.0), TapTarget::Processes(vec![141]));
    assert_eq!(pick_target(&ps, Some(&h), 4000, SILENT_MATCH_SECS), TapTarget::Global);
    // paused: silence is expected, stay on the player
    let paused = hint("com.spotify.client", Some(1832), false);
    assert_eq!(pick_target(&ps, Some(&paused), 4000, 60.0), TapTarget::Processes(vec![141]));
  }

  fn header(body: &[u8]) -> (u32, u32, f64, f64, f64, u32) {
    let u32_at = |o: usize| u32::from_le_bytes(body[o..o + 4].try_into().unwrap());
    let f64_at = |o: usize| f64::from_le_bytes(body[o..o + 8].try_into().unwrap());
    (u32_at(0), u32_at(4), f64_at(8), f64_at(16), f64_at(24), u32_at(32))
  }

  fn samples(body: &[u8]) -> Vec<f32> {
    body[HEADER_BYTES..].as_chunks::<4>().0.iter().map(|c| f32::from_le_bytes(*c)).collect()
  }

  #[test]
  fn hub_serves_only_newer_frames() {
    let mut hub = Hub::default();
    assert!(!hub.ready(0, 0, 1));
    assert_eq!(header(&hub.encode(0, 0)).1, 0); // closed: generation 0
    hub.restart(48_000.0);
    let generation = hub.generation;
    assert!(!hub.ready(generation, 0, 1));
    hub.push(&[0.1, 0.2, 0.3], 1000.0);
    assert!(hub.ready(generation, 0, 1));
    let body = hub.encode(generation, 0);
    assert_eq!(body.len(), HEADER_BYTES + 12);
    let (magic, g, rate, first, end, frames) = header(&body);
    assert_eq!((magic, g, rate, first, end, frames), (MAGIC, generation, 48_000.0, 0.0, 1000.0, 3));
    assert_eq!(samples(&body), vec![0.1, 0.2, 0.3]);
    assert!(!hub.ready(generation, 3, 1));
    // a reader that wants two frames at a time waits for the second
    assert!(hub.ready(generation, 2, 1));
    assert!(!hub.ready(generation, 2, 2));
    assert!(hub.ready(generation, 1, 2));
    assert!(hub.ready(generation + 1, 3, 1000));
    hub.push(&[0.4, 0.5], 1010.0);
    let body = hub.encode(generation, 3);
    assert_eq!(header(&body).3, 3.0);
    assert_eq!(samples(&body), vec![0.4, 0.5]);
  }

  #[test]
  fn hub_new_reader_and_laggard_join_near_the_live_edge() {
    let mut hub = Hub::default();
    hub.restart(48_000.0);
    let block: Vec<f32> = (0..512).map(|i| i as f32).collect();
    for i in 0..200 {
      hub.push(&block, i as f64);
    }
    // 200 × 512 frames pushed, one second kept
    let total = 200 * 512u64;
    let stale = hub.encode(hub.generation.wrapping_add(7), 0);
    let (_, _, _, first, _, frames) = header(&stale);
    assert_eq!(frames as usize, JOIN_BACKLOG_FRAMES);
    assert_eq!(first as u64, total - JOIN_BACKLOG_FRAMES as u64);
    // same generation but far behind the buffer: not a second of old audio
    let lag = hub.encode(hub.generation, 10);
    assert_eq!(header(&lag).5 as usize, JOIN_BACKLOG_FRAMES);
    // slightly behind: everything it misses, contiguous
    let near = hub.encode(hub.generation, total - 700);
    let (_, _, _, first, _, frames) = header(&near);
    assert_eq!((first as u64, frames), (total - 700, 700));
    // a restart invalidates the old generation
    let old = hub.generation;
    hub.restart(44_100.0);
    hub.push(&[1.0], 5.0);
    assert!(hub.ready(old, total, 1));
    assert_eq!(header(&hub.encode(old, total)).2, 44_100.0);
  }

  #[test]
  fn pull_query() {
    assert_eq!(parse_pull_query(Some("gen=3&after=48000")), (3, 48_000, 1));
    assert_eq!(parse_pull_query(Some("after=12.0&gen=1&min=1024")), (1, 12, 1024));
    assert_eq!(parse_pull_query(Some("gen=x&after=-5&min=0")), (0, 0, 1));
    assert_eq!(parse_pull_query(Some("min=99999999")), (0, 0, 12_000));
    assert_eq!(parse_pull_query(None), (0, 0, 1));
  }
}
