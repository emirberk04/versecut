//! Word aligner, native side: the sound of a stretch that was just heard (clip.rs `Recorder`) →
//! 16 kHz mono → log-mel features → the lyrics model → letter probabilities for the page
//! (src/core/align). Nothing is stored: neither the sound nor the features.
//!
//! The features are the ones the model was trained on (transformers `SeamlessM4TFeatureExtractor`:
//! Kaldi fbank, 80 mel bins, normalised per bin, two 10 ms frames per row); a test pins them.

use std::f64::consts::PI;

pub const MODEL_RATE: f64 = 16_000.0;
const FRAME: usize = 400;
const HOP: usize = 160;
const FFT: usize = 512;
pub const MELS: usize = 80;
/// features per model frame (two 10 ms frames side by side)
pub const FEATURES: usize = MELS * 2;

/// Windowed-sinc resampling to 16 kHz (mono in, any rate).
pub fn resample(x: &[f32], from: f64) -> Vec<f32> {
  if (from - MODEL_RATE).abs() < 1e-6 {
    return x.to_vec();
  }
  let ratio = from / MODEL_RATE;
  let cut = 0.95 * (1.0 / ratio).min(1.0); // of the input's Nyquist
  let half = 24.0 / cut;
  let n = (x.len() as f64 / ratio).floor() as usize;
  let mut out = Vec::with_capacity(n);
  for i in 0..n {
    let c = i as f64 * ratio;
    let a = (c - half).ceil().max(0.0) as usize;
    let b = ((c + half).floor() as usize).min(x.len().saturating_sub(1));
    let mut s = 0.0f64;
    for (k, v) in x.iter().enumerate().take(b + 1).skip(a) {
      let d = k as f64 - c;
      let w = 0.5 + 0.5 * (PI * d / half).cos();
      let t = PI * d * cut;
      let sinc = if t.abs() < 1e-9 { 1.0 } else { t.sin() / t };
      s += f64::from(*v) * sinc * w;
    }
    out.push((s * cut) as f32);
  }
  out
}

/// In-place radix-2 FFT, `re.len()` a power of two.
fn fft(re: &mut [f64], im: &mut [f64], cos: &[f64], sin: &[f64]) {
  let n = re.len();
  let mut j = 0;
  for i in 1..n {
    let mut bit = n >> 1;
    while j & bit != 0 {
      j ^= bit;
      bit >>= 1;
    }
    j |= bit;
    if i < j {
      re.swap(i, j);
      im.swap(i, j);
    }
  }
  let mut len = 2;
  while len <= n {
    let step = n / len;
    for start in (0..n).step_by(len) {
      for k in 0..len / 2 {
        let (wr, wi) = (cos[k * step], -sin[k * step]);
        let (a, b) = (start + k, start + k + len / 2);
        let (tr, ti) = (re[b] * wr - im[b] * wi, re[b] * wi + im[b] * wr);
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
    len <<= 1;
  }
}

fn mel(hz: f64) -> f64 {
  1127.0 * (1.0 + hz / 700.0).ln()
}

/// 16 kHz mono (±1) → rows of [`FEATURES`], 50 per second.
pub fn features(x: &[f32]) -> Vec<f32> {
  let rows10 = if x.len() < FRAME { 0 } else { 1 + (x.len() - FRAME) / HOP };
  if rows10 < 2 {
    return Vec::new();
  }
  // Povey window, triangular filters in mel space, 20 Hz … 8 kHz
  let window: Vec<f64> = (0..FRAME).map(|i| (0.5 - 0.5 * (2.0 * PI * i as f64 / (FRAME - 1) as f64).cos()).powf(0.85)).collect();
  let (lo, hi) = (mel(20.0), mel(MODEL_RATE / 2.0));
  let step = (hi - lo) / (MELS + 1) as f64;
  let mut filters: Vec<(usize, Vec<f64>)> = Vec::with_capacity(MELS);
  for m in 0..MELS {
    let (l, c, r) = (lo + step * m as f64, lo + step * (m + 1) as f64, lo + step * (m + 2) as f64);
    let mut first = 0;
    let mut w = Vec::new();
    for k in 0..FFT / 2 {
      let f = mel(k as f64 * MODEL_RATE / FFT as f64);
      let v = ((f - l) / (c - l)).min((r - f) / (r - c)).max(0.0);
      if v > 0.0 {
        if w.is_empty() {
          first = k;
        }
        w.push(v);
      }
    }
    filters.push((first, w));
  }
  let cos: Vec<f64> = (0..FFT / 2).map(|k| (2.0 * PI * k as f64 / FFT as f64).cos()).collect();
  let sin: Vec<f64> = (0..FFT / 2).map(|k| (2.0 * PI * k as f64 / FFT as f64).sin()).collect();

  let mut out = vec![0f64; rows10 * MELS];
  let (mut re, mut im) = (vec![0f64; FFT], vec![0f64; FFT]);
  for t in 0..rows10 {
    let frame = &x[t * HOP..t * HOP + FRAME];
    re.fill(0.0);
    im.fill(0.0);
    for (d, s) in re.iter_mut().zip(frame) {
      *d = f64::from(*s) * 32768.0;
    }
    let mean = re[..FRAME].iter().sum::<f64>() / FRAME as f64;
    for v in &mut re[..FRAME] {
      *v -= mean;
    }
    for i in (1..FRAME).rev() {
      re[i] -= 0.97 * re[i - 1];
    }
    re[0] *= 1.0 - 0.97;
    for (v, w) in re.iter_mut().zip(&window) {
      *v *= w;
    }
    fft(&mut re, &mut im, &cos, &sin);
    for (m, (first, w)) in filters.iter().enumerate() {
      let e: f64 = w.iter().enumerate().map(|(i, w)| w * (re[first + i].powi(2) + im[first + i].powi(2))).sum();
      out[t * MELS + m] = e.max(1.192_092_955_078_125e-7).ln();
    }
  }
  // zero mean, unit variance per mel bin over the stretch
  for m in 0..MELS {
    let mean = (0..rows10).map(|t| out[t * MELS + m]).sum::<f64>() / rows10 as f64;
    let var = (0..rows10).map(|t| (out[t * MELS + m] - mean).powi(2)).sum::<f64>() / (rows10 - 1) as f64;
    let k = 1.0 / (var + 1e-7).sqrt();
    for t in 0..rows10 {
      out[t * MELS + m] = (out[t * MELS + m] - mean) * k;
    }
  }
  let rows = rows10 / 2;
  out[..rows * FEATURES].iter().map(|v| *v as f32).collect()
}

// ---- the model -----------------------------------------------------------------------------------

/// `<app data>/models/<this>`: put there by the user's download (Settings), never bundled
pub const MODEL_DIR: &str = "lyrics-align-v1.mlmodelc";
/// the model is let go after this long without work (it is large)
const IDLE_SECS: u64 = 60;

/// Where the reduced model comes from (built from mrfakename/w2v-bert-2.0-music-lyrics-ctc, MIT).
const MODEL_URL: &str = "https://github.com/emirberk04/versecut/releases/download/word-sync-model-v1/lyrics-align-v1.tgz";
const MODEL_SHA256: &str = "3005b5cf10729e93dbcd74572e4c64f928cf483debca296e5b575774c0ad6d93";
const MODEL_BYTES: u64 = 517943263;

#[derive(Clone, serde::Serialize)]
pub struct AlignStatus {
  /// unsupported | absent | downloading | preparing | ready | error
  pub state: &'static str,
  pub progress: f64,
  pub error: Option<String>,
}

/// what an installation is doing, or how the last one failed
static INSTALL: std::sync::Mutex<Option<(&'static str, Option<String>)>> = std::sync::Mutex::new(None);

fn set_install(s: Option<(&'static str, Option<String>)>) {
  *INSTALL.lock().unwrap_or_else(|e| e.into_inner()) = s;
}

fn models_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
  use tauri::Manager;
  Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("models"))
}

fn model_path(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
  if let Ok(p) = std::env::var("SARKI_ALIGN_MODEL") {
    return Ok(p.into());
  }
  Ok(models_dir(app)?.join(MODEL_DIR))
}

/// Apple Silicon only: the model runs on the GPU there in about 0.1 s per part.
fn supported() -> bool {
  cfg!(all(target_os = "macos", target_arch = "aarch64")) && crate::audio_tap::system_supported()
}

#[tauri::command]
pub fn align_status(app: tauri::AppHandle) -> AlignStatus {
  let of = |state, progress, error| AlignStatus { state, progress, error };
  if !supported() {
    return of("unsupported", 0.0, None);
  }
  match INSTALL.lock().unwrap_or_else(|e| e.into_inner()).clone() {
    Some(("downloading", _)) => {
      let got = models_dir(&app).ok().and_then(|d| std::fs::metadata(d.join("download.part")).ok()).map_or(0, |m| m.len());
      of("downloading", (got as f64 / MODEL_BYTES.max(1) as f64).min(1.0), None)
    }
    Some((state, error)) => of(state, 0.0, error),
    None if model_path(&app).is_ok_and(|p| p.exists()) => of("ready", 1.0, None),
    None => of("absent", 0.0, None),
  }
}

/// Download → check → unpack → first load (the system prepares the model once, ~30 s).
#[tauri::command]
pub fn align_install(app: tauri::AppHandle) -> Result<(), String> {
  if !supported() {
    return Err("not available on this system".into());
  }
  {
    let mut s = INSTALL.lock().unwrap_or_else(|e| e.into_inner());
    if matches!(*s, Some(("downloading" | "preparing", _))) {
      return Ok(());
    }
    *s = Some(("downloading", None));
  }
  let dir = models_dir(&app)?;
  std::thread::spawn(move || {
    let r = install(&dir, MODEL_URL, MODEL_SHA256);
    let _ = std::fs::remove_file(dir.join("download.part"));
    let _ = std::fs::remove_dir_all(dir.join("unpack"));
    match r {
      Ok(()) => set_install(None),
      Err(e) => {
        log::warn!("word sync model: {e}");
        set_install(Some(("error", Some(e))));
      }
    }
  });
  Ok(())
}

fn tool(cmd: &str, args: &[&std::ffi::OsStr]) -> Result<String, String> {
  let out = std::process::Command::new(cmd).args(args).output().map_err(|e| format!("{cmd}: {e}"))?;
  if out.status.success() {
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
  } else {
    Err(format!("{cmd}: {}", String::from_utf8_lossy(&out.stderr).trim()))
  }
}

fn install(dir: &std::path::Path, url: &str, sha256: &str) -> Result<(), String> {
  std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
  let part = dir.join("download.part");
  let unpack = dir.join("unpack");
  let _ = std::fs::remove_file(&part);
  let _ = std::fs::remove_dir_all(&unpack);
  tool("/usr/bin/curl", &["-fsSL".as_ref(), "--retry".as_ref(), "3".as_ref(), "-o".as_ref(), part.as_os_str(), url.as_ref()])?;
  let sum = tool("/usr/bin/shasum", &["-a".as_ref(), "256".as_ref(), part.as_os_str()])?;
  if sum.split_whitespace().next() != Some(sha256) {
    return Err("the download is damaged".into());
  }
  std::fs::create_dir_all(&unpack).map_err(|e| e.to_string())?;
  tool("/usr/bin/tar", &["-xzf".as_ref(), part.as_os_str(), "-C".as_ref(), unpack.as_os_str()])?;
  let _ = std::fs::remove_file(&part);
  set_install(Some(("preparing", None)));
  let fresh = unpack.join(MODEL_DIR);
  let to = dir.join(MODEL_DIR);
  let _ = std::fs::remove_dir_all(&to);
  std::fs::rename(&fresh, &to).map_err(|e| format!("unexpected archive: {e}"))?;
  // the first load is the slow one; a model that cannot run here is not kept
  run(&to, &vec![0.0; FEATURES * 50], &[0]).map(|_| ()).inspect_err(|_| {
    let _ = std::fs::remove_dir_all(&to);
  })
}

#[tauri::command]
pub fn align_remove(app: tauri::AppHandle) -> Result<(), String> {
  if matches!(*INSTALL.lock().unwrap_or_else(|e| e.into_inner()), Some(("downloading" | "preparing", _))) {
    return Err("still installing".into());
  }
  set_install(None);
  let p = models_dir(&app)?.join(MODEL_DIR);
  if p.exists() { std::fs::remove_dir_all(p).map_err(|e| e.to_string()) } else { Ok(()) }
}

/// Letter probabilities of the sound heard from `start_epoch_ms` on: little-endian f32 rows of
/// `cols` + voicing, 50 per second.
#[tauri::command]
pub async fn align_emit(app: tauri::AppHandle, start_epoch_ms: f64, secs: f64, cols: Vec<i32>) -> Result<tauri::ipc::Response, String> {
  if !(1.0..=30.0).contains(&secs) || cols.is_empty() || cols.len() > 2000 {
    return Err("bad request".into());
  }
  let path = model_path(&app)?;
  tauri::async_runtime::spawn_blocking(move || {
    let heard = crate::clip::recorder_extract(start_epoch_ms, secs)?;
    let mono: Vec<f32> = heard.pcm.chunks_exact(2).map(|s| (f32::from(s[0]) + f32::from(s[1])) / 65_536.0).collect();
    let rows = run(&path, &features(&resample(&mono, heard.rate)), &cols)?;
    Ok(tauri::ipc::Response::new(rows.iter().flat_map(|v| v.to_le_bytes()).collect::<Vec<u8>>()))
  })
  .await
  .map_err(|e| e.to_string())?
}

#[cfg(target_os = "macos")]
mod model {
  use std::ffi::{CStr, CString, c_char, c_int, c_void};
  use std::path::Path;
  use std::sync::Mutex;
  use std::time::{Duration, Instant};

  unsafe extern "C" {
    fn sg_align_open(path: *const c_char, units: c_int, err: *mut c_char, cap: c_int) -> *mut c_void;
    fn sg_align_close(h: *mut c_void);
    fn sg_align_run(h: *mut c_void, feat: *const f32, rows: c_int, cols: *const c_int, ncols: c_int, out: *mut f32, err: *mut c_char, cap: c_int) -> c_int;
  }

  struct Loaded {
    handle: *mut c_void,
    path: std::path::PathBuf,
    used: Instant,
  }
  // the handle is only touched under the lock
  unsafe impl Send for Loaded {}
  impl Drop for Loaded {
    fn drop(&mut self) {
      unsafe { sg_align_close(self.handle) };
    }
  }
  static MODEL: Mutex<Option<Loaded>> = Mutex::new(None);

  fn text(buf: &[c_char]) -> String {
    unsafe { CStr::from_ptr(buf.as_ptr()) }.to_string_lossy().into_owned()
  }

  pub fn run(path: &Path, feat: &[f32], cols: &[i32]) -> Result<Vec<f32>, String> {
    let rows = feat.len() / super::FEATURES;
    let mut err = [0 as c_char; 512];
    let mut slot = MODEL.lock().map_err(|_| "the model lock is broken")?;
    if slot.as_ref().is_none_or(|m| m.path != path) {
      *slot = None;
      let c = CString::new(path.to_string_lossy().as_bytes()).map_err(|e| e.to_string())?;
      let units = std::env::var("SARKI_ALIGN_UNITS").ok().and_then(|v| v.parse().ok()).unwrap_or(3);
      let handle = unsafe { sg_align_open(c.as_ptr(), units, err.as_mut_ptr(), err.len() as c_int) };
      if handle.is_null() {
        return Err(format!("model: {}", text(&err)));
      }
      *slot = Some(Loaded { handle, path: path.to_path_buf(), used: Instant::now() });
      std::thread::spawn(|| {
        loop {
          std::thread::sleep(Duration::from_secs(10));
          let Ok(mut s) = MODEL.lock() else { return };
          match s.as_ref() {
            Some(m) if m.used.elapsed() < Duration::from_secs(super::IDLE_SECS) => {}
            _ => {
              *s = None;
              return;
            }
          }
        }
      });
    }
    let m = slot.as_mut().unwrap();
    let mut out = vec![0f32; rows * (cols.len() + 1)];
    let ok = unsafe { sg_align_run(m.handle, feat.as_ptr(), rows as c_int, cols.as_ptr(), cols.len() as c_int, out.as_mut_ptr(), err.as_mut_ptr(), err.len() as c_int) };
    m.used = Instant::now();
    if ok == 0 { Err(format!("model: {}", text(&err))) } else { Ok(out) }
  }
}
#[cfg(target_os = "macos")]
pub use model::run;
#[cfg(not(target_os = "macos"))]
pub fn run(_path: &std::path::Path, _feat: &[f32], _cols: &[i32]) -> Result<Vec<f32>, String> {
  Err("not available on this system yet".into())
}

#[cfg(test)]
mod tests {
  use super::*;

  /// a rising tone over quiet deterministic noise
  fn signal(n: usize) -> Vec<f32> {
    let mut seed: u32 = 1;
    (0..n)
      .map(|i| {
        seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12_345) & 0x7fff_ffff;
        let t = i as f64 / MODEL_RATE;
        (0.3 * (2.0 * PI * (200.0 + 300.0 * t) * t).sin() + 0.02 * (f64::from(seed) / f64::from(0x7fff_ffffu32) - 0.5)) as f32
      })
      .collect()
  }

  #[test]
  fn features_match_the_models_own_extractor() {
    let f = features(&signal(16_000));
    assert_eq!(f.len(), 49 * FEATURES);
    // (row, column, value) from SeamlessM4TFeatureExtractor on the same signal
    for (t, c, v) in REFERENCE {
      let got = f[t * FEATURES + c];
      assert!((got - v).abs() < 0.01, "row {t} col {c}: {got} vs {v}");
    }
  }

  #[test]
  fn resampling_keeps_tones_in_place_and_removes_what_does_not_fit() {
    let tone = |hz: f64| -> Vec<f32> { (0..48_000).map(|i| (2.0 * PI * hz * i as f64 / 48_000.0).sin() as f32).collect() };
    let y = resample(&tone(440.0), 48_000.0);
    assert_eq!(y.len(), 16_000);
    for i in 200..15_800 {
      let want = (2.0 * PI * 440.0 * i as f64 / 16_000.0).sin() as f32;
      assert!((y[i] - want).abs() < 0.01, "{i}: {} vs {want}", y[i]);
    }
    let high = resample(&tone(11_000.0), 48_000.0);
    assert!(high[200..15_800].iter().all(|v| v.abs() < 0.02));
  }

  #[test]
  #[cfg(target_os = "macos")]
  fn a_damaged_download_is_refused_and_leaves_no_model() {
    let dir = std::env::temp_dir().join(format!("versecut-align-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let file = dir.join("not-a-model.tgz");
    std::fs::write(&file, b"nothing").unwrap();
    let to = dir.join("models");
    let err = install(&to, &format!("file://{}", file.display()), &"0".repeat(64)).unwrap_err();
    assert!(err.contains("damaged"), "{err}");
    assert!(!to.join(MODEL_DIR).exists());
    assert!(install(&to, "file:///does/not/exist", "").is_err());
    std::fs::remove_dir_all(&dir).unwrap();
  }

  /// By hand: a part every three seconds, to watch the picture's frame rate meanwhile.
  #[test]
  #[ignore]
  fn model_every_three_seconds() {
    let path = std::path::PathBuf::from(std::env::var("SARKI_ALIGN_MODEL").unwrap());
    for i in 0..9 {
      let t = std::time::Instant::now();
      run(&path, &vec![0.1; FEATURES * 700], &[0, 1, 2]).unwrap();
      println!("part {i}: {} ms", t.elapsed().as_millis());
      std::thread::sleep(std::time::Duration::from_secs(3));
    }
  }

  /// By hand: the whole native path on a song. ALIGN_WAV=<48 kHz stereo s16le raw>
  /// ALIGN_COLS=<json list> ALIGN_OUT=<f32 file> SARKI_ALIGN_MODEL=… (and ALIGN_TGZ to install first)
  #[test]
  #[ignore]
  fn song_through_the_recorder() {
    let env = |k: &str| std::env::var(k).unwrap();
    let mut path = std::path::PathBuf::from(std::env::var("SARKI_ALIGN_MODEL").unwrap_or_default());
    if let Ok(tgz) = std::env::var("ALIGN_TGZ") {
      let dir = std::path::PathBuf::from(env("ALIGN_DIR"));
      let t = std::time::Instant::now();
      install(&dir, &format!("file://{tgz}"), MODEL_SHA256).unwrap();
      assert_eq!(std::fs::metadata(&tgz).unwrap().len(), MODEL_BYTES);
      println!("installed in {} ms", t.elapsed().as_millis());
      path = dir.join(MODEL_DIR);
    }
    let pcm: Vec<f32> = std::fs::read(env("ALIGN_WAV")).unwrap().chunks_exact(2).map(|b| f32::from(i16::from_le_bytes([b[0], b[1]])) / 32_768.0).collect();
    let cols: Vec<i32> = serde_json::from_str(&env("ALIGN_COLS")).unwrap();
    let mut out: Vec<u8> = Vec::new();
    let secs = pcm.len() as f64 / 2.0 / 48_000.0;
    crate::clip::test_recorder(&pcm, 48_000.0, 1e6, |extract| {
      let (mut at, mut worst) = (0.0, 0);
      while at + 1.0 < secs {
        let from = f64::max(0.0, at - 2.0);
        let to = f64::min(secs - 0.05, at + 12.0);
        let t = std::time::Instant::now();
        let ex = extract(1e6 + from * 1000.0, to - from).unwrap();
        let mono: Vec<f32> = ex.pcm.chunks_exact(2).map(|s| (f32::from(s[0]) + f32::from(s[1])) / 65_536.0).collect();
        let rows = run(&path, &features(&resample(&mono, ex.rate)), &cols).unwrap();
        if at > 0.0 { worst = worst.max(t.elapsed().as_millis()); }
        let w = cols.len() + 1;
        let a = ((at - from) * 50.0).round() as usize;
        let b = (rows.len() / w).min(a + 500);
        for r in rows[a * w..b * w].chunks_exact(w) {
          out.extend(r.iter().chain([&0.0f32]).flat_map(|v| v.to_le_bytes()));
        }
        at += 10.0;
      }
      println!("{secs:.0} s of song, slowest part {worst} ms");
    });
    std::fs::write(env("ALIGN_OUT"), out).unwrap();
  }

  /// By hand, with a model: SARKI_ALIGN_MODEL=….mlmodelc ALIGN_REF=<dir with ref_F.f32, ref_b.f32>
  /// SARKI_ALIGN_UNITS=0..3 cargo test --lib align::tests::model -- --ignored --nocapture
  #[test]
  #[ignore]
  fn model_speed_and_parity() {
    let dir = std::path::PathBuf::from(std::env::var("ALIGN_REF").unwrap());
    let read = |f: &str| -> Vec<f32> { std::fs::read(dir.join(f)).unwrap().chunks_exact(4).map(|b| f32::from_le_bytes(b.try_into().unwrap())).collect() };
    let path = std::path::PathBuf::from(std::env::var("SARKI_ALIGN_MODEL").unwrap());
    let (f, b) = (read("ref_F.f32"), read("ref_b.f32"));
    let rows: usize = std::env::var("ALIGN_ROWS").ok().and_then(|v| v.parse().ok()).unwrap_or(600);
    let v = b.len() / (f.len() / FEATURES);
    let cols: Vec<i32> = (0..v as i32).collect();
    let best = |r: &[f32]| r.iter().enumerate().max_by(|a, b| a.1.total_cmp(b.1)).unwrap().0;
    for i in 0..4 {
      let t = std::time::Instant::now();
      let out = run(&path, &f[..rows * FEATURES], &cols).unwrap();
      let ms = t.elapsed().as_millis();
      let same = (0..rows).filter(|t| best(&out[t * (v + 1)..t * (v + 1) + v]) == best(&b[t * v..(t + 1) * v])).count();
      println!("run {i}: {ms} ms, best letter same {same}/{rows}");
    }
  }

  const REFERENCE: [(usize, usize, f32); 32] = [
    (0, 0, 0.3361),
    (0, 5, 3.2209),
    (0, 20, -0.8364),
    (0, 41, -0.4457),
    (0, 79, 0.2640),
    (0, 80, 1.8637),
    (0, 103, -0.5282),
    (0, 159, 0.0628),
    (7, 0, -1.1230),
    (7, 5, 1.0367),
    (7, 20, -0.6588),
    (7, 41, 0.4683),
    (7, 79, 0.3470),
    (7, 80, 0.6472),
    (7, 103, -0.2444),
    (7, 159, -0.2363),
    (24, 0, 1.2075),
    (24, 5, -0.3000),
    (24, 20, -0.9564),
    (24, 41, 0.0043),
    (24, 79, -1.0667),
    (24, 80, 1.2633),
    (24, 103, -0.9536),
    (24, 159, 0.7662),
    (48, 0, 0.7475),
    (48, 5, -1.0780),
    (48, 20, 0.3071),
    (48, 41, 2.0050),
    (48, 79, 0.0950),
    (48, 80, -0.3172),
    (48, 103, 2.8727),
    (48, 159, 1.1068),
  ];
}
