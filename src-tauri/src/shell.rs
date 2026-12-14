//! The main window as a Mac app window: overlay title bar with inset traffic lights, dark from
//! the first frame (no white flash), frame remembered across launches, and the webview habits
//! that only the native side can switch off.
use crate::{desktop, menu, window_state};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::webview::PageLoadEvent;
use tauri::{App, Manager, WebviewWindow, WebviewWindowBuilder, WindowEvent};

/// Smallest window the interface is laid out for (logical points).
pub const MIN_SIZE: (f64, f64) = (720.0, 450.0);
/// The picture needs a moment after `load` to draw its first frame; the window (already the
/// right colour) appears after it.
const SHOW_AFTER_LOAD: Duration = Duration::from_millis(140);
/// Shown regardless after this long (dev server slow or down): a window that never appears is
/// worse than an empty dark one.
const SHOW_FALLBACK: Duration = Duration::from_millis(2500);

/// Runs before any page script, on every load. No dependency on the page's own code.
const INIT_SCRIPT: &str = r#"
(() => {
  if (window.__sarkiShell) return;
  window.__sarkiShell = true;
  const DEBUG = __DEBUG__;
  const STRIP = __STRIP__;
  const within = (t, sel) => t instanceof Element && t.closest(sel);

  // No web context menu (Reload / Back / Inspect) over the picture; text fields keep theirs.
  // Debug builds: Shift + right-click still opens it (Inspect Element).
  window.addEventListener('contextmenu', (e) => {
    if (within(e.target, 'input, textarea, [contenteditable]:not([contenteditable="false"])')) return;
    if (DEBUG && e.shiftKey) return;
    e.preventDefault();
  }, true);

  // No pinch / smart-zoom of the page.
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    window.addEventListener(type, (e) => e.preventDefault(), true);
  }
  window.addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { capture: true, passive: false });

  // The overlay title bar has no native drag area of its own: the top strip of the page moves
  // the window (double-click zooms), like a title bar. Controls and anything marked
  // data-no-drag are left alone; elements with data-tauri-drag-region are handled by Tauri.
  window.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || e.clientY >= STRIP) return;
    if (within(e.target, 'button, a, input, select, textarea, label, summary, [role="button"], [contenteditable], [data-no-drag], [data-tauri-drag-region]')) return;
    const internals = window.__TAURI_INTERNALS__;
    if (!internals) return;
    e.preventDefault();
    internals.invoke('plugin:window|' + (e.detail === 2 ? 'internal_toggle_maximize' : 'start_dragging')).catch(() => {});
  }, true);

})();
"#;


#[derive(Default)]
struct Shown(AtomicBool);

fn show_once(win: &WebviewWindow) {
  // a background start stays in the menu bar until the user opens the window (desktop.rs)
  if win.state::<desktop::Desktop>().background_start {
    return;
  }
  if win.state::<Shown>().0.swap(true, Ordering::SeqCst) {
    return;
  }
  let _ = win.show();
  let _ = win.set_focus();
}

pub fn create_main_window(app: &mut App) -> tauri::Result<WebviewWindow> {
  let handle = app.handle().clone();
  app.manage(Shown::default());

  // Benchmark aid: `SARKI_WINDOW=pip` keeps the window small, in the bottom-right corner and
  // above other windows, so WebKit does not throttle it as occluded while a benchmark runs
  // next to other work (the drawing-buffer size is forced by the benchmark, not the window).
  let pip = std::env::var("SARKI_WINDOW").as_deref() == Ok("pip");

  let config = app
    .config()
    .app
    .windows
    .iter()
    .find(|w| w.label == menu::MAIN_WINDOW)
    .cloned()
    .expect("tauri.conf.json has no 'main' window");

  let script = INIT_SCRIPT
    .replace("__DEBUG__", if cfg!(debug_assertions) { "true" } else { "false" })
    // Windows keeps its own title bar: no page strip that drags the window
    .replace("__STRIP__", if cfg!(windows) { "0" } else { "40" });

  let builder = WebviewWindowBuilder::from_config(&handle, &config)?
    .initialization_script(script)
    .zoom_hotkeys_enabled(false);
  // WKWebView extras a visualizer has no use for
  #[cfg(target_os = "macos")]
  let builder = builder.allow_link_preview(false);
  let mut builder = builder
    .on_page_load(|win, payload| {
      if payload.event() == PageLoadEvent::Finished {
        std::thread::spawn(move || {
          std::thread::sleep(SHOW_AFTER_LOAD);
          show_once(&win);
        });
      }
    });

  let state = app.state::<window_state::WindowState>();
  if pip {
    builder = builder.min_inner_size(200.0, 120.0);
  } else {
    state.enable();
    // first launch (or unreadable state): the configured size, centred
    builder = match window_state::load(&handle, MIN_SIZE) {
      Some(frame) => builder.inner_size(frame.width, frame.height).position(frame.x, frame.y),
      None => builder.center(),
    };
  }

  let win = builder.build()?;

  if pip {
    let _ = win.set_always_on_top(true);
    let _ = win.set_size(tauri::LogicalSize::new(420.0, 262.0));
    if let Ok(Some(mon)) = win.current_monitor() {
      let scale = mon.scale_factor();
      let size = mon.size().to_logical::<f64>(scale);
      let _ = win.set_position(tauri::LogicalPosition::new(size.width - 436.0, size.height - 300.0));
    }
  }

  {
    let win = win.clone();
    std::thread::spawn(move || {
      std::thread::sleep(SHOW_FALLBACK);
      show_once(&win);
    });
  }

  {
    let tracked = win.clone();
    win.on_window_event(move |event| match event {
      // (not while the window is drawn into the desktop on Windows: that frame is the display's)
      WindowEvent::Moved(_) | WindowEvent::Resized(_) if !desktop::window_on_wallpaper() => {
        #[cfg(windows)]
        if tracked.is_minimized().unwrap_or(false) {
          desktop::main_minimized(tracked.app_handle(), &tracked);
          return;
        }
        tracked.state::<window_state::WindowState>().capture(&tracked)
      }
      WindowEvent::CloseRequested { api, .. } => {
        tracked.state::<window_state::WindowState>().flush(tracked.app_handle());
        // run mode "always" / "stopped": the window hides and the app goes on in the menu bar
        if desktop::main_close_requested(tracked.app_handle(), &tracked) {
          api.prevent_close();
        }
      }
      WindowEvent::Destroyed => {
        tracked.state::<window_state::WindowState>().flush(tracked.app_handle());
      }
      _ => {}
    });
  }

  window_state::start_writer(handle);
  Ok(win)
}
