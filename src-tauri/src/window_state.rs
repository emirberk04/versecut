//! Remembers the main window's frame (size, position and with it the display) across launches.
//!
//! The frame is kept in logical points in the global desktop space (top-left origin of the primary
//! display), which is what tao reports and accepts on macOS whatever the display's scale factor.
//! It is stored in `<app data>/window-state.json`. Fullscreen is never stored or restored (the
//! frontend has its own "start fullscreen" setting): while the window is fullscreen the last
//! windowed frame is kept. A stored frame whose title-bar strip is not on any connected display
//! (display unplugged, arrangement changed) is re-centred on the display it was on if that one
//! still exists, otherwise on the primary display.
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Manager, Monitor, WebviewWindow};

const FILE: &str = "window-state.json";
/// How much of the window's top strip must be on a display for the frame to count as reachable.
const MIN_VISIBLE_W: f64 = 120.0;
const TITLE_STRIP_H: f64 = 40.0;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Frame {
  pub x: f64,
  pub y: f64,
  pub width: f64,
  pub height: f64,
  /// name of the display the window was on (used only when the position is no longer valid)
  #[serde(default)]
  pub monitor: Option<String>,
}

/// A display in logical points.
#[derive(Debug, Clone, PartialEq)]
pub struct Screen {
  pub name: Option<String>,
  pub x: f64,
  pub y: f64,
  pub width: f64,
  pub height: f64,
  pub primary: bool,
}

impl Screen {
  fn from_monitor(m: &Monitor, primary: bool) -> Self {
    let scale = m.scale_factor();
    let pos = m.position().to_logical::<f64>(scale);
    let size = m.size().to_logical::<f64>(scale);
    Screen { name: m.name().cloned(), x: pos.x, y: pos.y, width: size.width, height: size.height, primary }
  }
}

fn screens(app: &AppHandle) -> Vec<Screen> {
  let primary = app.primary_monitor().ok().flatten();
  app
    .available_monitors()
    .unwrap_or_default()
    .iter()
    .map(|m| {
      let is_primary = primary.as_ref().is_some_and(|p| p.position() == m.position() && p.size() == m.size());
      Screen::from_monitor(m, is_primary)
    })
    .collect()
}

/// Is the window's top strip (what one grabs to move it) reachable on this display?
fn reachable(f: &Frame, s: &Screen) -> bool {
  let overlap_w = (f.x + f.width).min(s.x + s.width) - f.x.max(s.x);
  overlap_w >= MIN_VISIBLE_W && f.y >= s.y - 1.0 && f.y + TITLE_STRIP_H <= s.y + s.height
}

/// The frame to open with: the stored one if it is still reachable, otherwise the same size
/// (shrunk to fit) centred on the display it was on, or on the primary display. Pure.
pub fn fit(saved: &Frame, screens: &[Screen], min: (f64, f64)) -> Option<Frame> {
  if screens.is_empty() || !(saved.width.is_finite() && saved.height.is_finite() && saved.x.is_finite() && saved.y.is_finite()) {
    return None;
  }
  let mut f = saved.clone();
  f.width = f.width.max(min.0);
  f.height = f.height.max(min.1);
  if let Some(s) = screens.iter().find(|s| reachable(&f, s)) {
    // never larger than the display it opens on
    f.width = f.width.min(s.width);
    f.height = f.height.min(s.height);
    return Some(f);
  }
  let target = screens
    .iter()
    .find(|s| saved.monitor.is_some() && s.name == saved.monitor)
    .or_else(|| screens.iter().find(|s| s.primary))
    .or_else(|| screens.first())?;
  f.width = f.width.min(target.width);
  f.height = f.height.min(target.height);
  f.x = target.x + (target.width - f.width) / 2.0;
  f.y = target.y + (target.height - f.height) / 2.0;
  f.monitor = target.name.clone();
  Some(f)
}

#[derive(Default)]
pub struct WindowState {
  frame: Mutex<Option<Frame>>,
  dirty: AtomicBool,
  /// off for throw-away windows (`SARKI_WINDOW=pip`): nothing is read or written
  enabled: AtomicBool,
}

fn path(app: &AppHandle) -> Option<PathBuf> {
  app.path().app_data_dir().ok().map(|d| d.join(FILE))
}

/// The stored frame, validated against the displays connected now.
pub fn load(app: &AppHandle, min: (f64, f64)) -> Option<Frame> {
  let text = std::fs::read_to_string(path(app)?).ok()?;
  let saved: Frame = serde_json::from_str(&text).ok()?;
  fit(&saved, &screens(app), min)
}

impl WindowState {
  pub fn enable(&self) {
    self.enabled.store(true, Ordering::Relaxed);
  }

  /// Note the window's current frame (called on move / resize). Ignored while fullscreen or
  /// minimized, so the last windowed frame survives.
  pub fn capture(&self, win: &WebviewWindow) {
    if !self.enabled.load(Ordering::Relaxed) {
      return;
    }
    if win.is_fullscreen().unwrap_or(false) || win.is_minimized().unwrap_or(false) {
      return;
    }
    let (Ok(pos), Ok(size), Ok(scale)) = (win.outer_position(), win.inner_size(), win.scale_factor()) else {
      return;
    };
    let pos = pos.to_logical::<f64>(scale);
    let size = size.to_logical::<f64>(scale);
    if size.width < 1.0 || size.height < 1.0 {
      return;
    }
    let monitor = win.current_monitor().ok().flatten();
    // a frame that covers its whole display is a fullscreen transition in flight, not a size
    // the user chose (a zoomed window is shorter by the menu bar)
    if let Some(m) = &monitor {
      let ms = m.size().to_logical::<f64>(m.scale_factor());
      if (size.width - ms.width).abs() < 1.0 && (size.height - ms.height).abs() < 1.0 {
        return;
      }
    }
    let frame = Frame {
      x: pos.x.round(),
      y: pos.y.round(),
      width: size.width.round(),
      height: size.height.round(),
      monitor: monitor.and_then(|m| m.name().cloned()),
    };
    let Ok(mut guard) = self.frame.lock() else { return };
    if guard.as_ref() != Some(&frame) {
      *guard = Some(frame);
      self.dirty.store(true, Ordering::Relaxed);
    }
  }

  /// Write the frame if it changed since the last write.
  pub fn flush(&self, app: &AppHandle) {
    if !self.enabled.load(Ordering::Relaxed) || !self.dirty.swap(false, Ordering::Relaxed) {
      return;
    }
    let Some(frame) = self.frame.lock().ok().and_then(|g| g.clone()) else { return };
    let Some(path) = path(app) else { return };
    if let Some(dir) = path.parent() {
      let _ = std::fs::create_dir_all(dir);
    }
    // write-then-rename: a crash mid-write cannot leave a truncated file
    let tmp = path.with_extension("json.tmp");
    if let Ok(text) = serde_json::to_string_pretty(&frame)
      && std::fs::write(&tmp, text).is_ok()
    {
      let _ = std::fs::rename(&tmp, &path);
    }
  }
}

/// Moves and resizes arrive in bursts; a slow writer keeps the disk quiet and still survives a
/// kill (`tauri dev` stops the app without an exit event).
pub fn start_writer(app: AppHandle) {
  std::thread::spawn(move || {
    loop {
      std::thread::sleep(Duration::from_millis(1500));
      app.state::<WindowState>().flush(&app);
    }
  });
}

#[cfg(test)]
mod tests {
  use super::*;

  fn screen(name: &str, x: f64, y: f64, w: f64, h: f64, primary: bool) -> Screen {
    Screen { name: Some(name.into()), x, y, width: w, height: h, primary }
  }
  fn frame(x: f64, y: f64, w: f64, h: f64, monitor: &str) -> Frame {
    Frame { x, y, width: w, height: h, monitor: Some(monitor.into()) }
  }
  const MIN: (f64, f64) = (720.0, 450.0);

  #[test]
  fn keeps_a_reachable_frame() {
    let s = [screen("built-in", 0.0, 0.0, 1512.0, 982.0, true)];
    let f = frame(100.0, 80.0, 1280.0, 800.0, "built-in");
    assert_eq!(fit(&f, &s, MIN), Some(f));
  }

  #[test]
  fn keeps_a_frame_on_a_second_display() {
    let s = [screen("built-in", 0.0, 0.0, 1512.0, 982.0, true), screen("ext", 1512.0, -200.0, 1920.0, 1080.0, false)];
    let f = frame(1700.0, -100.0, 1280.0, 800.0, "ext");
    assert_eq!(fit(&f, &s, MIN), Some(f));
  }

  #[test]
  fn recentres_on_primary_when_the_display_is_gone() {
    let s = [screen("built-in", 0.0, 0.0, 1512.0, 982.0, true)];
    let f = frame(1700.0, -100.0, 1280.0, 800.0, "ext");
    let got = fit(&f, &s, MIN).unwrap();
    assert_eq!((got.width, got.height), (1280.0, 800.0));
    assert_eq!((got.x, got.y), (116.0, 91.0));
    assert_eq!(got.monitor.as_deref(), Some("built-in"));
  }

  #[test]
  fn recentres_on_the_same_display_when_it_moved() {
    // the external display is now left of the built-in one
    let s = [screen("built-in", 0.0, 0.0, 1512.0, 982.0, true), screen("ext", -1920.0, 0.0, 1920.0, 1080.0, false)];
    let f = frame(1700.0, 40.0, 1280.0, 800.0, "ext");
    let got = fit(&f, &s, MIN).unwrap();
    assert_eq!((got.x, got.y), (-1600.0, 140.0));
  }

  #[test]
  fn shrinks_to_a_smaller_display() {
    let s = [screen("built-in", 0.0, 0.0, 1280.0, 800.0, true)];
    let f = frame(3000.0, 0.0, 2400.0, 1300.0, "ext");
    let got = fit(&f, &s, MIN).unwrap();
    assert_eq!((got.x, got.y, got.width, got.height), (0.0, 0.0, 1280.0, 800.0));
  }

  #[test]
  fn a_title_strip_below_or_above_every_display_is_not_reachable() {
    let s = [screen("built-in", 0.0, 0.0, 1512.0, 982.0, true)];
    assert_ne!(fit(&frame(100.0, 970.0, 1280.0, 800.0, "built-in"), &s, MIN).unwrap().y, 970.0);
    assert_ne!(fit(&frame(100.0, -300.0, 1280.0, 800.0, "built-in"), &s, MIN).unwrap().y, -300.0);
    // only a sliver on the right edge
    assert_ne!(fit(&frame(1450.0, 80.0, 1280.0, 800.0, "built-in"), &s, MIN).unwrap().x, 1450.0);
  }

  #[test]
  fn enforces_the_minimum_size_and_rejects_garbage() {
    let s = [screen("built-in", 0.0, 0.0, 1512.0, 982.0, true)];
    let got = fit(&frame(100.0, 80.0, 10.0, 10.0, "built-in"), &s, MIN).unwrap();
    assert_eq!((got.width, got.height), MIN);
    assert_eq!(fit(&frame(f64::NAN, 0.0, 800.0, 600.0, "x"), &s, MIN), None);
    assert_eq!(fit(&frame(0.0, 0.0, 800.0, 600.0, "x"), &[], MIN), None);
  }
}
