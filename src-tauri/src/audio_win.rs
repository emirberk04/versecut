//! Windows: system audio through WASAPI loopback on the default output device.
//!
//! The same contract as the macOS process tap (audio_tap.rs): mono float PCM into the [`Hub`],
//! long-polled by the page; stereo into the clip recorder. Windows needs no permission for
//! loopback capture, so the status always reports `granted`. The default device is followed:
//! when the user switches output (headphones, HDMI) the capture is rebuilt on the new one.
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use tauri::AppHandle;
use windows::Win32::Media::Audio::{
  AUDCLNT_BUFFERFLAGS_SILENT, AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, IAudioCaptureClient, IAudioClient,
  IMMDevice, IMMDeviceEnumerator, MMDeviceEnumerator, WAVEFORMATEX, WAVEFORMATEXTENSIBLE, eConsole, eRender,
};
use windows::Win32::System::Com::{CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize};
use windows::Win32::System::Performance::{QueryPerformanceCounter, QueryPerformanceFrequency};

use super::{Permission, RESTART_BACKOFF, SUPERVISOR_TICK, TapState};

const WAVE_FORMAT_PCM: u16 = 1;
const WAVE_FORMAT_IEEE_FLOAT: u16 = 3;
const WAVE_FORMAT_EXTENSIBLE: u16 = 0xFFFE;
/// 200 ms engine buffer (100 ns units)
const BUFFER_HNS: i64 = 2_000_000;

fn now_epoch_ms() -> f64 {
  std::time::SystemTime::now()
    .duration_since(std::time::UNIX_EPOCH)
    .map(|d| d.as_secs_f64() * 1000.0)
    .unwrap_or(0.0)
}

/// QPC "now" in 100 ns units (the unit of IAudioCaptureClient's qpc position)
fn qpc_now_hns() -> u64 {
  let mut c = 0i64;
  let mut f = 0i64;
  unsafe {
    let _ = QueryPerformanceCounter(&mut c);
    let _ = QueryPerformanceFrequency(&mut f);
  }
  if f <= 0 {
    return 0;
  }
  ((c as i128 * 10_000_000) / f as i128) as u64
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum SampleKind {
  F32,
  I16,
  I32,
}

/// Decode the mix format. Shared-mode mix formats are float32 on every current Windows, but
/// PCM 16/32 are handled too.
fn sample_kind(fmt: &WAVEFORMATEX, sub_data1: Option<u32>) -> Option<SampleKind> {
  let tag = match fmt.wFormatTag {
    WAVE_FORMAT_EXTENSIBLE => sub_data1.map(|d| d as u16)?,
    t => t,
  };
  match (tag, fmt.wBitsPerSample) {
    (WAVE_FORMAT_IEEE_FLOAT, 32) => Some(SampleKind::F32),
    (WAVE_FORMAT_PCM, 16) => Some(SampleKind::I16),
    (WAVE_FORMAT_PCM, 32) => Some(SampleKind::I32),
    _ => None,
  }
}

/// Interleaved frames of `channels` → mono (mean) + stereo (first two channels, mono duplicated).
fn convert(raw: &[u8], kind: SampleKind, channels: usize, frames: usize, mono: &mut Vec<f32>, stereo: &mut Vec<f32>) {
  mono.clear();
  stereo.clear();
  let size = match kind {
    SampleKind::F32 | SampleKind::I32 => 4,
    SampleKind::I16 => 2,
  };
  let read = |i: usize| -> f32 {
    let b = &raw[i * size..i * size + size];
    match kind {
      SampleKind::F32 => f32::from_le_bytes([b[0], b[1], b[2], b[3]]),
      SampleKind::I16 => i16::from_le_bytes([b[0], b[1]]) as f32 / 32768.0,
      SampleKind::I32 => i32::from_le_bytes([b[0], b[1], b[2], b[3]]) as f32 / 2_147_483_648.0,
    }
  };
  let ch = channels.max(1);
  for f in 0..frames {
    let base = f * ch;
    let l = read(base);
    let r = if ch > 1 { read(base + 1) } else { l };
    let mut sum = 0f32;
    for c in 0..ch {
      sum += read(base + c);
    }
    mono.push(sum / ch as f32);
    stereo.push(l);
    stereo.push(r);
  }
}

struct Capture {
  stop: Arc<AtomicBool>,
  thread: Option<std::thread::JoinHandle<()>>,
  /// set by the thread when it ended on its own (device lost / changed, error)
  ended: Arc<AtomicBool>,
}

impl Capture {
  fn stop(mut self) {
    self.stop.store(true, Ordering::SeqCst);
    if let Some(t) = self.thread.take() {
      let _ = t.join();
    }
  }
}

fn default_device(enumerator: &IMMDeviceEnumerator) -> windows::core::Result<(IMMDevice, String)> {
  unsafe {
    let device = enumerator.GetDefaultAudioEndpoint(eRender, eConsole)?;
    let id = device.GetId()?;
    let s = id.to_string().unwrap_or_default();
    CoTaskMemFree(Some(id.0 as *const _));
    Ok((device, s))
  }
}

/// One capture run on the current default device; returns when stopped, when the default
/// device changes or on an error.
fn run_capture(state: &TapState, stop: &AtomicBool) -> Result<(), String> {
  unsafe {
    let enumerator: IMMDeviceEnumerator =
      CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|e| format!("device enumerator: {e}"))?;
    let (device, device_id) = default_device(&enumerator).map_err(|e| format!("no output device: {e}"))?;
    let client: IAudioClient = device.Activate(CLSCTX_ALL, None).map_err(|e| format!("audio client: {e}"))?;
    let fmt_ptr = client.GetMixFormat().map_err(|e| format!("mix format: {e}"))?;
    let fmt = std::ptr::read_unaligned(fmt_ptr);
    let sub = if fmt.wFormatTag == WAVE_FORMAT_EXTENSIBLE {
      let ext = std::ptr::read_unaligned(fmt_ptr as *const WAVEFORMATEXTENSIBLE);
      Some(ext.SubFormat.data1)
    } else {
      None
    };
    let kind = sample_kind(&fmt, sub);
    let channels = fmt.nChannels as usize;
    let rate = fmt.nSamplesPerSec as f64;
    let block_align = fmt.nBlockAlign as usize;
    let init = client.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, BUFFER_HNS, 0, fmt_ptr, None);
    CoTaskMemFree(Some(fmt_ptr as *const _));
    let kind = kind.ok_or_else(|| {
      let (tag, bits) = (fmt.wFormatTag, fmt.wBitsPerSample);
      format!("unsupported mix format (tag {tag}, {bits} bit)")
    })?;
    init.map_err(|e| format!("loopback init: {e}"))?;
    let capture: IAudioCaptureClient = client.GetService().map_err(|e| format!("capture client: {e}"))?;
    client.Start().map_err(|e| format!("loopback start: {e}"))?;

    crate::clip::recorder_restart(rate);
    {
      let mut inner = state.0.lock().unwrap();
      inner.hub.restart(rate);
      inner.callbacks = 0;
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
      st.target = Some("global".into());
      st.target_bundles.clear();
      st.target_pids.clear();
    }
    log::info!("audio loopback: started ({rate} Hz, {channels} ch)");

    let mut mono = Vec::with_capacity(4096);
    let mut stereo = Vec::with_capacity(8192);
    let mut packets = 0u64;
    let mut checked = Instant::now();
    let result = loop {
      if stop.load(Ordering::SeqCst) {
        break Ok(());
      }
      // the user switched the output device: rebuild on the new default
      if checked.elapsed() >= Duration::from_secs(1) {
        checked = Instant::now();
        match default_device(&enumerator) {
          Ok((_, id)) if id != device_id => break Err("output device changed".into()),
          Err(e) => break Err(format!("output device lost: {e}")),
          _ => {}
        }
      }
      let mut next = match capture.GetNextPacketSize() {
        Ok(n) => n,
        Err(e) => break Err(format!("loopback: {e}")),
      };
      let mut failed = None;
      while next > 0 {
        let mut data = std::ptr::null_mut();
        let mut frames = 0u32;
        let mut flags = 0u32;
        let mut qpc = 0u64;
        if let Err(e) = capture.GetBuffer(&mut data, &mut frames, &mut flags, None, Some(&mut qpc)) {
          failed = Some(format!("loopback read: {e}"));
          break;
        }
        let n = frames as usize;
        if n > 0 {
          if flags & (AUDCLNT_BUFFERFLAGS_SILENT.0 as u32) != 0 || data.is_null() {
            mono.clear();
            stereo.clear();
            mono.resize(n, 0.0);
            stereo.resize(n * 2, 0.0);
          } else {
            let raw = std::slice::from_raw_parts(data, n * block_align);
            convert(raw, kind, channels, n, &mut mono, &mut stereo);
          }
        }
        let _ = capture.ReleaseBuffer(frames);
        if n > 0 {
          packets += 1;
          // end of this packet on the wall clock: its first frame was captured at `qpc`
          let now_hns = qpc_now_hns();
          let lag_ms = if qpc > 0 && now_hns >= qpc { (now_hns - qpc) as f64 / 1e4 } else { 0.0 };
          let end_ms = now_epoch_ms() - lag_ms + n as f64 / rate * 1000.0;
          state.push(&mono, end_ms, packets);
          crate::clip::recorder_push(&stereo, end_ms);
          let mut inner = state.0.lock().unwrap();
          if inner.status.block_frames == 0 || (n as u32) < inner.status.block_frames {
            inner.status.block_frames = n as u32;
          }
        }
        next = match capture.GetNextPacketSize() {
          Ok(n) => n,
          Err(e) => {
            failed = Some(format!("loopback: {e}"));
            break;
          }
        };
      }
      if let Some(err) = failed {
        break Err(err);
      }
      std::thread::sleep(Duration::from_millis(5));
    };
    let _ = client.Stop();
    result
  }
}

fn close_hub(state: &TapState) {
  {
    let mut inner = state.0.lock().unwrap();
    inner.hub.close();
    inner.status.running = false;
    inner.status.target = None;
    inner.status.sample_rate = 0.0;
    inner.status.block_frames = 0;
    inner.status.peak = 0.0;
  }
  state.expire_waiters(true);
}

fn start_capture(state: &TapState) -> Capture {
  let stop = Arc::new(AtomicBool::new(false));
  let ended = Arc::new(AtomicBool::new(false));
  let thread = {
    let stop = stop.clone();
    let ended = ended.clone();
    let state = state.clone();
    std::thread::Builder::new()
      .name("audio-loopback".into())
      .spawn(move || {
        unsafe {
          let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
        if let Err(err) = run_capture(&state, &stop) {
          log::warn!("audio loopback: {err}");
          state.0.lock().unwrap().status.error = Some(err);
        }
        close_hub(&state);
        unsafe { CoUninitialize() };
        ended.store(true, Ordering::SeqCst);
      })
      .ok()
  };
  Capture { stop, thread, ended }
}

/// Supervisor: runs the loopback while the page wants it, rebuilds it when it ends on its own
/// (device change / loss) after a short back-off.
pub fn start(app: AppHandle, state: TapState) {
  {
    let mut inner = state.0.lock().unwrap();
    inner.status.supported = true;
    inner.status.permission = Permission::Granted;
    inner.status.permission_known = true;
  }
  std::thread::Builder::new()
    .name("audio-loopback-supervisor".into())
    .spawn(move || {
      let mut capture: Option<Capture> = None;
      let mut last_end: Option<Instant> = None;
      loop {
        std::thread::sleep(SUPERVISOR_TICK);
        let (shutdown, wanted) = {
          let inner = state.0.lock().unwrap();
          (inner.shutdown, inner.status.wanted)
        };
        if shutdown {
          if let Some(c) = capture.take() {
            c.stop();
          }
          break;
        }
        state.expire_waiters(false);
        {
          let mut inner = state.0.lock().unwrap();
          if inner.last_push.is_none_or(|t| t.elapsed() >= Duration::from_millis(1500)) {
            inner.status.peak = 0.0;
            inner.peak_acc = 0.0;
          }
        }
        if !wanted {
          if let Some(c) = capture.take() {
            c.stop();
          }
          state.emit_if_changed(&app);
          continue;
        }
        if capture.as_ref().is_some_and(|c| c.ended.load(Ordering::SeqCst)) {
          if let Some(c) = capture.take() {
            c.stop();
          }
          last_end = Some(Instant::now());
          let mut inner = state.0.lock().unwrap();
          inner.status.restarts += 1;
          inner.status.restart_reason = Some("device".into());
        }
        // a device switch rebuilds at once; repeated failures back off
        let quick = Duration::from_millis(300);
        if capture.is_none() && last_end.is_none_or(|t| t.elapsed() >= quick) {
          let failing = state.0.lock().unwrap().status.error.is_some();
          if !failing || last_end.is_none_or(|t| t.elapsed() >= RESTART_BACKOFF) {
            capture = Some(start_capture(&state));
          }
        }
        state.emit_if_changed(&app);
      }
    })
    .expect("failed to spawn audio loopback supervisor");
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn converts_float_stereo() {
    let samples: [f32; 4] = [0.5, -0.5, 1.0, 0.0];
    let raw: Vec<u8> = samples.iter().flat_map(|s| s.to_le_bytes()).collect();
    let (mut m, mut s) = (Vec::new(), Vec::new());
    convert(&raw, SampleKind::F32, 2, 2, &mut m, &mut s);
    assert_eq!(m, vec![0.0, 0.5]);
    assert_eq!(s, samples.to_vec());
  }

  #[test]
  fn converts_pcm16_surround() {
    // 1 frame of 6 channels
    let samples: [i16; 6] = [16384, -16384, 0, 0, 0, 0];
    let raw: Vec<u8> = samples.iter().flat_map(|s| s.to_le_bytes()).collect();
    let (mut m, mut s) = (Vec::new(), Vec::new());
    convert(&raw, SampleKind::I16, 6, 1, &mut m, &mut s);
    assert_eq!(m, vec![0.0]);
    assert_eq!(s, vec![0.5, -0.5]);
  }
}
