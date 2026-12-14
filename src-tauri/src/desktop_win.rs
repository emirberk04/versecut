//! Windows: the wallpaper surface. The main window itself (with its one WebView2) is re-parented
//! behind the desktop icons while it is closed to the tray, the way Lively / Wallpaper Engine do:
//! Progman is asked (message 0x052C) to split the desktop into the icon layer and a WorkerW below
//! it, and the window becomes a child of the layer under the icons. When the window is opened
//! again it is put back exactly as it was (parent, styles, frame).
//!
//! Once a second while it is the wallpaper: how much of the primary display normal windows cover
//! (grid, like desktop.m), whether a fullscreen app / game / presentation runs and whether the
//! session is locked. The page lowers its frame rate or stops from that (renderMode.ts).
//!
//! Simpler than the Mac surface on purpose: the picture leaves the window only when it was closed
//! to the tray (a minimized or covered window keeps it — a re-parented window has no taskbar
//! button, so the user could not get it back from there), and there is no fade.
use std::io::Write;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use windows::Win32::Foundation::{HWND, LPARAM, RECT, TRUE, WPARAM};
use windows::Win32::Graphics::Dwm::{DWMWA_CLOAKED, DwmGetWindowAttribute};
use windows::Win32::Foundation::POINT;
use windows::Win32::Graphics::Gdi::{
  GetMonitorInfoW, MONITOR_DEFAULTTOPRIMARY, MONITORINFO, MapWindowPoints, MonitorFromPoint, RDW_ALLCHILDREN, RDW_ERASE, RDW_FRAME,
  RDW_INVALIDATE, RDW_UPDATENOW, RedrawWindow,
};
use windows::Win32::UI::HiDpi::GetDpiForWindow;
use windows::Win32::System::StationsAndDesktops::{CloseDesktop, DESKTOP_ACCESS_FLAGS, DESKTOP_CONTROL_FLAGS, OpenInputDesktop};
use windows::Win32::UI::Shell::{QUNS_BUSY, QUNS_PRESENTATION_MODE, QUNS_RUNNING_D3D_FULL_SCREEN, SHQueryUserNotificationState};
use windows::Win32::UI::WindowsAndMessaging::{
  EnumWindows, FindWindowExW, FindWindowW, GWL_EXSTYLE, GWL_STYLE, GetClassNameW, GetSystemMetrics, GetWindowLongPtrW,
  GetWindowPlacement, GetWindowRect, IsIconic, IsWindowVisible, SPI_GETDESKWALLPAPER, SPI_SETDESKWALLPAPER, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS,
  SetWindowPlacement, SystemParametersInfoW, WINDOWPLACEMENT, WS_MAXIMIZE, WS_MINIMIZE, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN, SMTO_NORMAL, SW_HIDE, SW_SHOW, SW_SHOWNOACTIVATE, SetForegroundWindow,
  SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOZORDER, SendMessageTimeoutW, SetParent, SetWindowLongPtrW, SetWindowPos, ShowWindow,
  WS_CAPTION, WS_CHILD, WS_EX_APPWINDOW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT, WS_MAXIMIZEBOX, WS_MINIMIZEBOX,
  WS_POPUP, WS_SYSMENU, WS_THICKFRAME,
};
use windows::core::w;

use super::{Desktop, DesktopState, EVENT_STATE};

const POLL: Duration = Duration::from_secs(1);
const GRID_W: usize = 48;
const GRID_H: usize = 30;

struct Saved {
  style: isize,
  ex_style: isize,
  /// the window's normal frame (right even when it was minimized)
  placement: WINDOWPLACEMENT,
}

#[derive(Default)]
struct Win {
  /// main window (HWND as isize: HWND is not Send)
  main: isize,
  wanted: bool,
  main_closed: bool,
  present: bool,
  /// the main window is re-parented into the desktop now
  on_wall: bool,
  shown: bool,
  saved: Option<Saved>,
  /// the desktop window it was put into (to repaint it when the window leaves)
  parent: isize,
  /// re-placements after drifting (bounded: a frame that cannot be fixed is logged, not fought)
  drift: u8,
  last: Option<DesktopState>,
  shutdown: bool,
}

static WIN: Mutex<Option<Win>> = Mutex::new(None);

fn hwnd(v: isize) -> HWND {
  HWND(v as *mut _)
}

/// `<app data>/test-logs/desktop-win.log`: what the wallpaper placement did, for testers to send.
static LOG: OnceLock<PathBuf> = OnceLock::new();

fn dlog(msg: impl AsRef<str>) {
  log::info!("desktop: {}", msg.as_ref());
  let Some(path) = LOG.get() else { return };
  let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
  if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
    let _ = writeln!(f, "{ms} {}", msg.as_ref());
  }
}

fn rect_str(r: &RECT) -> String {
  format!("{},{} {}x{}", r.left, r.top, r.right - r.left, r.bottom - r.top)
}

fn screen_rect(h: HWND) -> RECT {
  let mut r = RECT::default();
  unsafe {
    let _ = GetWindowRect(h, &mut r);
  }
  r
}

/// The window the wallpaper goes into, and (24H2+) the icon view it must stay under.
unsafe fn desktop_parent() -> Option<(HWND, Option<HWND>)> {
  unsafe {
    let progman = FindWindowW(w!("Progman"), None).ok()?;
    let mut result = 0usize;
    // ask Explorer for the WorkerW split (harmless when it exists already)
    SendMessageTimeoutW(progman, 0x052C, WPARAM(0xD), LPARAM(0x1), SMTO_NORMAL, 1000, Some(&mut result));
    SendMessageTimeoutW(progman, 0x052C, WPARAM(0), LPARAM(0), SMTO_NORMAL, 1000, Some(&mut result));
    // Windows 11 24H2+: the WorkerW and the icon view are children of Progman
    if FindWindowExW(Some(progman), None, w!("WorkerW"), None).is_ok() {
      let icons = FindWindowExW(Some(progman), None, w!("SHELLDLL_DefView"), None).ok();
      return Some((progman, icons));
    }
    // older: the top-level WorkerW right after the one that holds the icon view
    let mut found: isize = 0;
    let _ = EnumWindows(Some(find_worker), LPARAM(&mut found as *mut isize as isize));
    if found != 0 {
      return Some((hwnd(found), None));
    }
    let icons = FindWindowExW(Some(progman), None, w!("SHELLDLL_DefView"), None).ok();
    Some((progman, icons))
  }
}

unsafe extern "system" fn find_worker(top: HWND, lparam: LPARAM) -> windows::core::BOOL {
  unsafe {
    if FindWindowExW(Some(top), None, w!("SHELLDLL_DefView"), None).is_ok()
      && let Ok(worker) = FindWindowExW(None, Some(top), w!("WorkerW"), None)
    {
      *(lparam.0 as *mut isize) = worker.0 as isize;
    }
  }
  TRUE
}

/// Primary display in screen pixels.
fn primary_rect() -> RECT {
  unsafe {
    let mon = MonitorFromPoint(windows::Win32::Foundation::POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY);
    let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
    let _ = GetMonitorInfoW(mon, &mut info);
    info.rcMonitor
  }
}

/// Put the (child) window over the primary display. The position is given in the parent's client
/// coordinates; then the real frame is measured and corrected, since Windows may scale a child of
/// another process' window when their DPI handling differs (seen: the picture covered only part
/// of the screen).
fn place_on_wall(main: HWND, parent: HWND, icons: Option<HWND>) -> bool {
  let target = primary_rect();
  let (tw, th) = (target.right - target.left, target.bottom - target.top);
  // in parent coordinates
  let mut pts = [POINT { x: target.left, y: target.top }];
  unsafe {
    MapWindowPoints(None, Some(parent), &mut pts);
  }
  let (mut x, mut y, mut cw, mut ch) = (pts[0].x, pts[0].y, tw, th);
  for attempt in 0..3 {
    unsafe {
      let flags = SWP_NOACTIVATE | SWP_FRAMECHANGED | if icons.is_some() { Default::default() } else { SWP_NOZORDER };
      if let Err(e) = SetWindowPos(main, icons, x, y, cw, ch, flags) {
        dlog(format!("place: SetWindowPos failed: {e}"));
      }
    }
    let got = screen_rect(main);
    let (gw, gh) = (got.right - got.left, got.bottom - got.top);
    dlog(format!("place #{attempt}: asked {x},{y} {cw}x{ch} → screen {} (display {})", rect_str(&got), rect_str(&target)));
    if (got.left - target.left).abs() <= 2 && (got.top - target.top).abs() <= 2 && (gw - tw).abs() <= 2 && (gh - th).abs() <= 2 {
      return true;
    }
    if gw <= 0 || gh <= 0 {
      break;
    }
    // linear correction: same scale for position and size
    let (sx, sy) = (cw as f64 / gw as f64, ch as f64 / gh as f64);
    cw = (tw as f64 * sx).round() as i32;
    ch = (th as f64 * sy).round() as i32;
    x += ((target.left - got.left) as f64 * sx).round() as i32;
    y += ((target.top - got.top) as f64 * sy).round() as i32;
  }
  false
}

fn move_to_wall(app: &AppHandle, w: &mut Win) -> bool {
  let main = hwnd(w.main);
  unsafe {
    let Some((parent, icons)) = desktop_parent() else {
      dlog("no desktop window to draw into");
      return false;
    };
    let mut placement = WINDOWPLACEMENT { length: std::mem::size_of::<WINDOWPLACEMENT>() as u32, ..Default::default() };
    let _ = GetWindowPlacement(main, &mut placement);
    let style = GetWindowLongPtrW(main, GWL_STYLE);
    // it comes back as a normal window, not minimized
    let state_bits = (WS_MINIMIZE | WS_MAXIMIZE).0 as isize;
    w.saved = Some(Saved { style: style & !state_bits, ex_style: GetWindowLongPtrW(main, GWL_EXSTYLE), placement });
    let frame = (WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_POPUP).0 as isize;
    SetWindowLongPtrW(main, GWL_STYLE, (style & !frame & !state_bits) | WS_CHILD.0 as isize);
    let ex = (GetWindowLongPtrW(main, GWL_EXSTYLE) & !(WS_EX_APPWINDOW.0 as isize)) | WS_EX_NOACTIVATE.0 as isize;
    SetWindowLongPtrW(main, GWL_EXSTYLE, ex);
    if let Err(e) = SetParent(main, Some(parent)) {
      dlog(format!("SetParent failed: {e}"));
    }
    w.parent = parent.0 as isize;
    dlog(format!(
      "to wallpaper: parent {} ({}, dpi {}), icons {}, window dpi {}, parent frame {}",
      parent.0 as isize,
      class_of(parent),
      GetDpiForWindow(parent),
      icons.map(|h| h.0 as isize).unwrap_or(0),
      GetDpiForWindow(main),
      rect_str(&screen_rect(parent)),
    ));
    if !place_on_wall(main, parent, icons) {
      dlog("place: the window does not cover the display");
    }
  }
  notify_moved(app);
  w.drift = 0;
  w.on_wall = true;
  w.shown = false;
  true
}

/// Explorer does not repaint the area the window covered: the wallpaper is set again (same file)
/// and the desktop window redrawn, or a black rectangle stays.
fn repaint_desktop(parent: isize) {
  unsafe {
    if parent != 0 {
      let _ = RedrawWindow(Some(hwnd(parent)), None, None, RDW_INVALIDATE | RDW_ERASE | RDW_FRAME | RDW_ALLCHILDREN | RDW_UPDATENOW);
    }
    let mut buf = [0u16; 520];
    if SystemParametersInfoW(SPI_GETDESKWALLPAPER, buf.len() as u32, Some(buf.as_mut_ptr() as *mut _), SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0)).is_ok() {
      let _ = SystemParametersInfoW(SPI_SETDESKWALLPAPER, 0, Some(buf.as_mut_ptr() as *mut _), SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0));
    }
  }
}

fn back_home(app: Option<&AppHandle>, w: &mut Win) {
  let main = hwnd(w.main);
  let reopen = !w.main_closed && !w.shutdown;
  unsafe {
    let _ = ShowWindow(main, SW_HIDE);
    let _ = SetParent(main, None);
    if let Some(mut s) = w.saved.take() {
      SetWindowLongPtrW(main, GWL_STYLE, s.style);
      SetWindowLongPtrW(main, GWL_EXSTYLE, s.ex_style);
      // opened again from the tray (tauri showed the window while it was still the wallpaper)
      s.placement.showCmd = if reopen { 1 /* SW_SHOWNORMAL */ } else { 0 /* SW_HIDE */ };
      let _ = SetWindowPlacement(main, &s.placement);
      let _ = SetWindowPos(main, None, 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOZORDER | SWP_FRAMECHANGED | windows::Win32::UI::WindowsAndMessaging::SWP_NOMOVE | windows::Win32::UI::WindowsAndMessaging::SWP_NOSIZE);
    }
    if reopen {
      let _ = ShowWindow(main, SW_SHOW);
      let _ = SetForegroundWindow(main);
    }
  }
  repaint_desktop(w.parent);
  dlog(format!("back to the window (shown {reopen}): {}", rect_str(&screen_rect(main))));
  w.on_wall = false;
  w.shown = false;
  if let Some(app) = app
    && reopen
  {
    webview_visible(app, true);
    notify_moved(app);
  }
}

/// WebView2 has to hear that an ancestor window moved (input and popups land right then).
fn notify_moved(app: &AppHandle) {
  if let Some(win) = app.get_webview_window(crate::menu::MAIN_WINDOW) {
    let _ = win.with_webview(|w| unsafe {
      let _ = w.controller().NotifyParentWindowPositionChanged();
    });
  }
}

/// WebView2 stops drawing while its controller is invisible (tauri hides it with the window);
/// a window shown by us has to make it visible again.
fn webview_visible(app: &AppHandle, on: bool) {
  if let Some(win) = app.get_webview_window(crate::menu::MAIN_WINDOW) {
    let _ = win.with_webview(move |w| unsafe {
      let _ = w.controller().SetIsVisible(on);
    });
  }
}

fn set_shown(app: &AppHandle, w: &mut Win, show: bool) {
  if show == w.shown {
    return;
  }
  w.shown = show;
  unsafe {
    let _ = ShowWindow(hwnd(w.main), if show { SW_SHOWNOACTIVATE } else { SW_HIDE });
  }
  webview_visible(app, show);
}

fn locked() -> bool {
  unsafe {
    match OpenInputDesktop(DESKTOP_CONTROL_FLAGS(0), false, DESKTOP_ACCESS_FLAGS(0x0100)) {
      Ok(d) => {
        let _ = CloseDesktop(d);
        false
      }
      // the input desktop is the secure one (lock screen, UAC)
      Err(_) => true,
    }
  }
}

fn fullscreen_app() -> bool {
  unsafe { SHQueryUserNotificationState().is_ok_and(|s| s == QUNS_BUSY || s == QUNS_RUNNING_D3D_FULL_SCREEN || s == QUNS_PRESENTATION_MODE) }
}

struct Cover {
  grid: Vec<u8>,
  screen: RECT,
  own: isize,
  full: bool,
}

fn class_of(h: HWND) -> String {
  let mut buf = [0u16; 64];
  let n = unsafe { GetClassNameW(h, &mut buf) };
  String::from_utf16_lossy(&buf[..n.max(0) as usize])
}

unsafe extern "system" fn cover_window(h: HWND, lparam: LPARAM) -> windows::core::BOOL {
  unsafe {
    let c = &mut *(lparam.0 as *mut Cover);
    if h.0 as isize == c.own || !IsWindowVisible(h).as_bool() || IsIconic(h).as_bool() {
      return TRUE;
    }
    let ex = GetWindowLongPtrW(h, GWL_EXSTYLE);
    if ex & (WS_EX_TOOLWINDOW.0 as isize) != 0 || ex & (WS_EX_TRANSPARENT.0 as isize) != 0 {
      return TRUE;
    }
    let mut cloaked = 0u32;
    if DwmGetWindowAttribute(h, DWMWA_CLOAKED, &mut cloaked as *mut u32 as *mut _, 4).is_ok() && cloaked != 0 {
      return TRUE;
    }
    let class = class_of(h);
    if matches!(class.as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd") {
      return TRUE;
    }
    let mut r = RECT::default();
    if GetWindowRect(h, &mut r).is_err() {
      return TRUE;
    }
    let s = c.screen;
    let (sw, sh) = ((s.right - s.left).max(1) as f64, (s.bottom - s.top).max(1) as f64);
    if r.left <= s.left && r.top <= s.top && r.right >= s.right && r.bottom >= s.bottom {
      c.full = true;
    }
    let x0 = (((r.left - s.left) as f64 / sw) * GRID_W as f64).floor().max(0.0) as usize;
    let x1 = (((r.right - s.left) as f64 / sw) * GRID_W as f64).ceil().min(GRID_W as f64) as usize;
    let y0 = (((r.top - s.top) as f64 / sh) * GRID_H as f64).floor().max(0.0) as usize;
    let y1 = (((r.bottom - s.top) as f64 / sh) * GRID_H as f64).ceil().min(GRID_H as f64) as usize;
    for y in y0..y1 {
      for x in x0..x1 {
        c.grid[y * GRID_W + x] = 1;
      }
    }
  }
  TRUE
}

/// Share of the primary display covered by normal windows, and whether one covers all of it.
fn coverage(own: isize) -> (f32, bool) {
  let mut c = Cover { grid: vec![0; GRID_W * GRID_H], screen: primary_rect(), own, full: false };
  unsafe {
    let _ = EnumWindows(Some(cover_window), LPARAM(&mut c as *mut Cover as isize));
  }
  let n = c.grid.iter().filter(|v| **v != 0).count();
  (n as f32 / (GRID_W * GRID_H) as f32, c.full)
}

/// Decide the surface and report. Main thread (it re-parents windows of this thread).
fn evaluate(app: &AppHandle) {
  let report = {
    let mut guard = WIN.lock().unwrap();
    let Some(w) = guard.as_mut() else { return };
    if w.main == 0 {
      return;
    }
    let want_wall = w.wanted && w.main_closed && !w.shutdown;
    if want_wall && !w.on_wall {
      move_to_wall(app, w);
    } else if !want_wall && w.on_wall {
      back_home(Some(app), w);
    }
    let (mut cover, mut full, mut lock) = (0.0f32, false, false);
    if w.on_wall {
      // the display changed (resolution, scale) or something moved the window: put it back
      let target = primary_rect();
      let got = screen_rect(hwnd(w.main));
      if got != target
        && w.drift < 3
        && let Some((parent, icons)) = unsafe { desktop_parent() }
      {
        dlog(format!("frame drifted to {} (display {})", rect_str(&got), rect_str(&target)));
        w.drift += 1;
        if place_on_wall(hwnd(w.main), parent, icons) {
          w.drift = 0;
        }
      }
      lock = locked();
      set_shown(app, w, w.present && !lock);
      if w.shown {
        let (c, f) = coverage(w.main);
        cover = c;
        full = f || fullscreen_app();
      }
    }
    let main_visible = !w.on_wall && unsafe { IsWindowVisible(hwnd(w.main)).as_bool() && !IsIconic(hwnd(w.main)).as_bool() };
    let next = DesktopState {
      surface: if w.on_wall {
        "wallpaper"
      } else if w.main_closed {
        "none"
      } else {
        "window"
      },
      shown: w.shown,
      coverage: (cover * 50.0).round() / 50.0,
      fullscreen: full,
      locked: lock,
      asleep: false,
      main_visible,
    };
    if w.last.as_ref() == Some(&next) {
      None
    } else {
      w.last = Some(next.clone());
      Some(next)
    }
  };
  if let Some(next) = report {
    if let Ok(mut state) = app.state::<Desktop>().state.lock() {
      *state = next.clone();
    }
    dlog(format!("{next:?}"));
    let _ = app.emit(EVENT_STATE, next);
  }
}

fn evaluate_soon(app: &AppHandle) {
  let a = app.clone();
  let _ = app.run_on_main_thread(move || evaluate(&a));
}

pub fn init(app: &AppHandle, win: &WebviewWindow) {
  if let Ok(dir) = app.path().app_data_dir() {
    let dir = dir.join("test-logs");
    let _ = std::fs::create_dir_all(&dir);
    let _ = LOG.set(dir.join("desktop-win.log"));
  }
  let main = win.hwnd().map(|h| h.0 as isize).unwrap_or(0);
  dlog(format!("start: window {main}, display {}", rect_str(&primary_rect())));
  *WIN.lock().unwrap() = Some(Win { main, ..Default::default() });
  let app2 = app.clone();
  std::thread::Builder::new()
    .name("desktop-poll".into())
    .spawn(move || {
      loop {
        std::thread::sleep(POLL);
        let (stop, active) = match WIN.lock().unwrap().as_ref() {
          Some(w) => (w.shutdown, w.on_wall || (w.wanted && w.main_closed)),
          None => (true, false),
        };
        if stop {
          break;
        }
        if active {
          evaluate_soon(&app2);
        }
      }
    })
    .ok();
  evaluate_soon(app);
}

pub fn configure(app: &AppHandle, wanted: bool, main_closed: bool, present: bool) {
  if let Some(w) = WIN.lock().unwrap().as_mut() {
    w.wanted = wanted;
    w.main_closed = main_closed;
    w.present = present;
  }
  evaluate_soon(app);
}

/// The window is drawn into the desktop now (its frame must not be remembered as the window's).
pub fn on_wall() -> bool {
  WIN.lock().unwrap().as_ref().is_some_and(|w| w.on_wall)
}

pub fn shutdown() {
  let mut guard = WIN.lock().unwrap();
  if let Some(w) = guard.as_mut() {
    w.shutdown = true;
    if w.on_wall {
      back_home(None, w);
    }
  }
}

// ---- start at login: HKCU\…\Run ------------------------------------------------------------------

const RUN_KEY: windows::core::PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
const RUN_VALUE: windows::core::PCWSTR = w!("Versecut");

/// 1 on, 0 off (the macOS codes of desktop.rs `login_label`).
pub fn login_item_get() -> i32 {
  use windows::Win32::System::Registry::{HKEY_CURRENT_USER, RRF_RT_REG_SZ, RegGetValueW};
  let exe = std::env::current_exe().map(|p| p.display().to_string()).unwrap_or_default();
  let mut buf = [0u16; 1024];
  let mut len = (buf.len() * 2) as u32;
  let found = unsafe {
    RegGetValueW(HKEY_CURRENT_USER, RUN_KEY, RUN_VALUE, RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr() as *mut _), Some(&mut len))
  };
  if found.is_err() {
    return 0;
  }
  let value = String::from_utf16_lossy(&buf[..(len as usize / 2).saturating_sub(1)]);
  // an entry of an old install location does not count as ours
  i32::from(value.trim_matches('"').eq_ignore_ascii_case(&exe) || value.contains(&exe))
}

pub fn login_item_set(on: bool) -> i32 {
  use windows::Win32::System::Registry::{HKEY_CURRENT_USER, REG_SZ, RegDeleteKeyValueW, RegSetKeyValueW};
  unsafe {
    if on {
      let exe = std::env::current_exe().map(|p| p.display().to_string()).unwrap_or_default();
      let value: Vec<u16> = format!("\"{exe}\"").encode_utf16().chain(std::iter::once(0)).collect();
      let r = RegSetKeyValueW(
        HKEY_CURRENT_USER,
        RUN_KEY,
        RUN_VALUE,
        REG_SZ.0,
        Some(value.as_ptr() as *const _),
        (value.len() * 2) as u32,
      );
      if r.is_err() {
        return -1;
      }
    } else {
      let _ = RegDeleteKeyValueW(HKEY_CURRENT_USER, RUN_KEY, RUN_VALUE);
    }
  }
  login_item_get()
}
