//! Desktop wallpaper mode and the app's life in the menu bar.
//!
//! One webview, two places: while the main window can be seen it shows the picture; while it
//! cannot (closed to the menu bar, minimized, hidden, another Space, fully covered) and the
//! wallpaper is switched on, the same webview is moved into a borderless window at the desktop
//! level (native/desktop.m). There is never a second renderer.
//!
//! Persisted in `<app data>/shell.json`:
//!   wallpaper  the desktop wallpaper is switched on
//!   run_mode   open     only while the app is open: closing the main window quits (as before)
//!              always   the app stays in the menu bar when its window is closed and the
//!                       wallpaper keeps running ("run now")
//!              stopped  nothing is drawn on the desktop; the app stays in the menu bar idle
//!   calm       calm mode is forced while the picture is on the desktop (default on)
//!   startHidden "wallpaper only": the app starts without its window, in the menu bar (with the
//!              wallpaper on and the run mode `always`); the window opens only from the menu
//!   idle       what the desktop shows while no song plays: animate (one of our scenes keeps
//!              moving), still (its still frame), off (the system's own wallpaper, as before)
//!   idlePack   the pack whose scene / look / colours are shown then ("auto" = chosen by the page)
//!
//! To the page: `shell-settings` (the settings) and `desktop-state` (where the picture is, how
//! much of the wallpaper is covered, lock / sleep). From the page: `shell_set`, `desktop_present`.
//!
//! Test / login-item aid: `SARKI_START=background` starts without showing or activating
//! anything (the app begins in the menu bar); `SARKI_SHELL="wallpaper,always,calm=off"`
//! overrides the settings for this launch without reading or writing the file.
use crate::{menu, tray};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

const FILE: &str = "shell.json";
pub const EVENT_SETTINGS: &str = "shell-settings";
pub const EVENT_STATE: &str = "desktop-state";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum RunMode {
  #[default]
  Open,
  Always,
  Stopped,
}

impl RunMode {
  pub fn id(self) -> &'static str {
    match self {
      RunMode::Open => "open",
      RunMode::Always => "always",
      RunMode::Stopped => "stopped",
    }
  }
  pub fn parse(s: &str) -> Option<Self> {
    match s {
      "open" => Some(RunMode::Open),
      "always" => Some(RunMode::Always),
      "stopped" => Some(RunMode::Stopped),
      _ => None,
    }
  }
}

fn yes() -> bool {
  true
}

/// What the wallpaper shows while no song plays.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum IdleMode {
  #[default]
  Animate,
  Still,
  Off,
}

impl IdleMode {
  pub fn id(self) -> &'static str {
    match self {
      IdleMode::Animate => "animate",
      IdleMode::Still => "still",
      IdleMode::Off => "off",
    }
  }
  pub fn parse(s: &str) -> Option<Self> {
    match s {
      "animate" => Some(IdleMode::Animate),
      "still" => Some(IdleMode::Still),
      "off" => Some(IdleMode::Off),
      _ => None,
    }
  }
}

fn auto() -> String {
  "auto".into()
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellSettings {
  #[serde(default)]
  pub wallpaper: bool,
  #[serde(default)]
  pub run_mode: RunMode,
  #[serde(default = "yes")]
  pub calm: bool,
  #[serde(default)]
  pub start_hidden: bool,
  #[serde(default)]
  pub idle: IdleMode,
  #[serde(default = "auto")]
  pub idle_pack: String,
}

impl Default for ShellSettings {
  fn default() -> Self {
    Self { wallpaper: false, run_mode: RunMode::Open, calm: true, start_hidden: false, idle: IdleMode::Animate, idle_pack: auto() }
  }
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellPatch {
  pub wallpaper: Option<bool>,
  pub run_mode: Option<String>,
  pub calm: Option<bool>,
  /// true: "wallpaper only" (also switches the wallpaper on and the run mode to `always`)
  pub start_hidden: Option<bool>,
  pub idle: Option<String>,
  pub idle_pack: Option<String>,
}

/// Where the picture is and what the desktop looks like (payload of `desktop-state`).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopState {
  /// "window" | "wallpaper" | "none"
  pub surface: &'static str,
  /// the wallpaper window is on screen
  pub shown: bool,
  /// share of the wallpaper's display covered by normal windows, 0..1
  pub coverage: f32,
  /// one window covers the whole display (a fullscreen app)
  pub fullscreen: bool,
  pub locked: bool,
  pub asleep: bool,
  pub main_visible: bool,
}

impl Default for DesktopState {
  fn default() -> Self {
    Self { surface: "window", shown: false, coverage: 0.0, fullscreen: false, locked: false, asleep: false, main_visible: true }
  }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellStatus {
  pub settings: ShellSettings,
  pub state: DesktopState,
  /// the main window is closed and the app lives in the menu bar
  pub main_closed: bool,
  /// start at login: on | off | approval | unsupported
  pub login_item: &'static str,
}

/// The wallpaper may run: switched on, and the run mode allows it for this window state. Pure.
pub fn wallpaper_wanted(s: &ShellSettings, main_closed: bool) -> bool {
  s.wallpaper
    && match s.run_mode {
      RunMode::Always => true,
      RunMode::Open => !main_closed,
      RunMode::Stopped => false,
    }
}

/// Closing the main window keeps the app alive in the menu bar (instead of quitting). Pure.
pub fn stays_in_menu_bar(s: &ShellSettings) -> bool {
  s.run_mode != RunMode::Open
}

/// The app starts without its window, as its menu-bar item ("wallpaper only"). Pure.
pub fn starts_hidden(s: &ShellSettings) -> bool {
  s.start_hidden && s.wallpaper && s.run_mode == RunMode::Always
}

/// Apply a patch. Pure. "Wallpaper only" on brings the wallpaper and the `always` run mode with
/// it; switching the wallpaper off or the run mode away from `always` ends it.
pub fn apply_patch(s: &mut ShellSettings, patch: &ShellPatch) {
  if let Some(v) = patch.wallpaper {
    s.wallpaper = v;
    // Windows: the picture goes to the desktop only when the window is closed to the tray, so
    // the wallpaper needs the app to stay there (desktop_win.rs)
    if cfg!(windows) && v && s.run_mode == RunMode::Open && patch.run_mode.is_none() {
      s.run_mode = RunMode::Always;
    }
  }
  if let Some(mode) = patch.run_mode.as_deref().and_then(RunMode::parse) {
    s.run_mode = mode;
  }
  if let Some(v) = patch.calm {
    s.calm = v;
  }
  if let Some(v) = patch.idle.as_deref().and_then(IdleMode::parse) {
    s.idle = v;
  }
  if let Some(v) = patch.idle_pack.as_deref().filter(|v| !v.is_empty() && v.len() <= 64) {
    s.idle_pack = v.to_string();
  }
  if let Some(v) = patch.start_hidden {
    s.start_hidden = v;
    if v {
      s.wallpaper = true;
      s.run_mode = RunMode::Always;
    }
  } else if s.start_hidden && (!s.wallpaper || s.run_mode != RunMode::Always) {
    s.start_hidden = false;
  }
}

/// `<app data>/shell.json` without an AppHandle (read before the app is built, to know whether
/// it starts hidden). Same folder as tauri's `app_data_dir` on macOS.
fn early_path() -> Option<PathBuf> {
  #[cfg(windows)]
  return Some(PathBuf::from(std::env::var_os("APPDATA")?).join(IDENTIFIER).join(FILE));
  #[cfg(not(windows))]
  {
    let home = std::env::var_os("HOME")?;
    Some(PathBuf::from(home).join("Library/Application Support").join(IDENTIFIER).join(FILE))
  }
}

const IDENTIFIER: &str = "com.emir.sarkigorsel";

fn read_saved(path: Option<PathBuf>) -> Option<ShellSettings> {
  path.and_then(|p| std::fs::read_to_string(p).ok()).and_then(|t| serde_json::from_str::<ShellSettings>(&t).ok())
}

/// `SARKI_SHELL` → settings for this launch. Pure.
pub fn parse_override(spec: &str) -> ShellSettings {
  let mut s = ShellSettings::default();
  for part in spec.split(',').map(str::trim) {
    match part {
      "wallpaper" => s.wallpaper = true,
      "calm=off" => s.calm = false,
      "calm=on" => s.calm = true,
      "hidden" => s.start_hidden = true,
      "idle=still" => s.idle = IdleMode::Still,
      "idle=off" => s.idle = IdleMode::Off,
      other => {
        if let Some(mode) = RunMode::parse(other) {
          s.run_mode = mode;
        }
      }
    }
  }
  s
}

pub struct Desktop {
  settings: Mutex<ShellSettings>,
  state: Mutex<DesktopState>,
  main_closed: AtomicBool,
  present: AtomicBool,
  /// settings came from `SARKI_SHELL`: never written
  volatile: bool,
  /// `SARKI_START=background`
  pub background_start: bool,
}

impl Default for Desktop {
  fn default() -> Self {
    let spec = std::env::var("SARKI_SHELL").ok();
    let settings = match spec.as_deref() {
      Some(spec) => parse_override(spec),
      None => read_saved(early_path()).unwrap_or_default(),
    };
    // "wallpaper only" starts exactly like the test aid: no window, no activation
    let background_start = std::env::var("SARKI_START").as_deref() == Ok("background") || starts_hidden(&settings);
    Self {
      settings: Mutex::new(settings),
      state: Mutex::new(DesktopState::default()),
      main_closed: AtomicBool::new(background_start),
      present: AtomicBool::new(false),
      volatile: spec.is_some(),
      background_start,
    }
  }
}

impl Desktop {
  pub fn settings(&self) -> ShellSettings {
    self.settings.lock().map(|s| s.clone()).unwrap_or_default()
  }
  pub fn main_closed(&self) -> bool {
    self.main_closed.load(Ordering::SeqCst)
  }
}

fn path(app: &AppHandle) -> Option<PathBuf> {
  app.path().app_data_dir().ok().map(|d| d.join(FILE))
}

fn save(app: &AppHandle, s: &ShellSettings) {
  let Some(path) = path(app) else { return };
  if let Some(dir) = path.parent() {
    let _ = std::fs::create_dir_all(dir);
  }
  let tmp = path.with_extension("json.tmp");
  if let Ok(text) = serde_json::to_string_pretty(s)
    && std::fs::write(&tmp, text).is_ok()
  {
    let _ = std::fs::rename(&tmp, &path);
  }
}

static APP: OnceLock<AppHandle> = OnceLock::new();

/// Windows: the main window re-parented behind the desktop icons (desktop_win.rs).
#[cfg(windows)]
#[path = "desktop_win.rs"]
mod win;

/// The main window is drawn into the desktop now (Windows); its frame is not the window's.
pub fn window_on_wallpaper() -> bool {
  #[cfg(windows)]
  return win::on_wall();
  #[cfg(not(windows))]
  false
}

#[cfg(target_os = "macos")]
mod native {
  use std::ffi::c_void;

  #[repr(C)]
  pub struct State {
    pub surface: i32,
    pub shown: i32,
    pub coverage: f32,
    pub fullscreen: i32,
    pub locked: i32,
    pub asleep: i32,
    pub main_visible: i32,
  }

  unsafe extern "C" {
    pub fn sg_desktop_init(ns_window: *mut c_void, webview: *mut c_void, callback: extern "C" fn(*const State));
    pub fn sg_desktop_configure(wanted: i32, main_closed: i32, present: i32);
    pub fn sg_desktop_shutdown();
    pub fn sg_system_lang_tr() -> i32;
    pub fn sg_login_item_get() -> i32;
    pub fn sg_login_item_set(on: i32) -> i32;
  }
}

#[cfg(target_os = "macos")]
extern "C" fn on_native_state(s: *const native::State) {
  // SAFETY: desktop.m passes a pointer to a live struct for the duration of the call
  let Some(s) = (unsafe { s.as_ref() }) else { return };
  let Some(app) = APP.get() else { return };
  let next = DesktopState {
    surface: match s.surface {
      1 => "wallpaper",
      2 => "none",
      _ => "window",
    },
    shown: s.shown != 0,
    coverage: s.coverage,
    fullscreen: s.fullscreen != 0,
    locked: s.locked != 0,
    asleep: s.asleep != 0,
    main_visible: s.main_visible != 0,
  };
  if let Ok(mut state) = app.state::<Desktop>().state.lock() {
    *state = next.clone();
  }
  log::info!("desktop: {next:?}");
  let _ = app.emit(EVENT_STATE, next);
}

/// The system's first language is Turkish (menu-bar labels before the page sends its own).
pub fn system_turkish() -> bool {
  #[cfg(target_os = "macos")]
  // SAFETY: reads NSLocale, no arguments
  unsafe {
    native::sg_system_lang_tr() != 0
  }
  #[cfg(windows)]
  // SAFETY: no arguments
  return unsafe { windows::Win32::Globalization::GetUserDefaultUILanguage() } & 0x3ff == 0x1f;
  #[cfg(not(any(target_os = "macos", windows)))]
  false
}

fn configure(app: &AppHandle) {
  let d = app.state::<Desktop>();
  let s = d.settings();
  let closed = d.main_closed();
  #[cfg(target_os = "macos")]
  // SAFETY: plain values; the native side hops to the main thread
  unsafe {
    native::sg_desktop_configure(wallpaper_wanted(&s, closed) as i32, closed as i32, d.present.load(Ordering::SeqCst) as i32);
  }
  #[cfg(windows)]
  win::configure(app, wallpaper_wanted(&s, closed), closed, d.present.load(Ordering::SeqCst));
  #[cfg(not(any(target_os = "macos", windows)))]
  let _ = (s, closed);
}

/// After the main window exists: load the settings, hand the window and its webview to the
/// native side. Called from `setup` (main thread).
pub fn start(app: &AppHandle, win: &WebviewWindow) {
  let _ = APP.set(app.clone());
  let d = app.state::<Desktop>();
  if !d.volatile
    && let Some(saved) = read_saved(path(app))
    && let Ok(mut s) = d.settings.lock()
  {
    *s = saved;
  }
  #[cfg(target_os = "macos")]
  {
    let ns_window = win.ns_window().map(|p| p as usize).unwrap_or(0);
    let app2 = app.clone();
    let _ = win.with_webview(move |webview| {
      let view = webview.inner() as usize;
      if ns_window == 0 || view == 0 {
        return;
      }
      // SAFETY: both pointers are live AppKit objects owned by the window; with_webview runs on
      // the main thread, which is where desktop.m keeps all of its state
      unsafe {
        native::sg_desktop_init(ns_window as *mut std::ffi::c_void, view as *mut std::ffi::c_void, on_native_state);
      }
      // test aid (package 10): `SARKI_KEEP_RUNNING=1` — the page is never suspended although its
      // window is not shown (headless clip renders with SARKI_START=background)
      if std::env::var("SARKI_KEEP_RUNNING").as_deref() == Ok("1") {
        // SAFETY: as above
        unsafe { crate::clip::keep_running(view as *mut std::ffi::c_void, true) };
        log::info!("desktop: page kept running while hidden (SARKI_KEEP_RUNNING)");
      }
      configure(&app2);
    });
  }
  #[cfg(windows)]
  {
    win::init(app, win);
    configure(app);
  }
  #[cfg(not(any(target_os = "macos", windows)))]
  let _ = win;
}

pub fn shutdown() {
  #[cfg(windows)]
  win::shutdown();
  #[cfg(target_os = "macos")]
  // SAFETY: no arguments; hops to the main thread
  unsafe {
    native::sg_desktop_shutdown();
  }
}

/// The user closed the main window. True = it was hidden instead and the app goes on in the
/// menu bar (the caller prevents the close); false = let it close (the app quits).
pub fn main_close_requested(app: &AppHandle, win: &WebviewWindow) -> bool {
  let d = app.state::<Desktop>();
  if !stays_in_menu_bar(&d.settings()) {
    return false;
  }
  hide_main(app, win);
  true
}

/// Windows: minimizing while the wallpaper is on sends the window to the tray like closing it, so
/// the picture moves onto the desktop (the tray icon brings it back with one click).
#[cfg(windows)]
pub fn main_minimized(app: &AppHandle, win: &WebviewWindow) {
  let d = app.state::<Desktop>();
  let s = d.settings();
  if s.wallpaper && stays_in_menu_bar(&s) && !d.main_closed() {
    hide_main(app, win);
  }
}

fn hide_main(app: &AppHandle, win: &WebviewWindow) {
  if win.is_fullscreen().unwrap_or(false) {
    let _ = win.set_fullscreen(false);
  }
  let _ = win.hide();
  app.state::<Desktop>().main_closed.store(true, Ordering::SeqCst);
  // no Dock icon, not in ⌘-Tab: the app is its menu-bar item now
  #[cfg(target_os = "macos")]
  let _ = app.set_activation_policy(tauri::ActivationPolicy::Accessory);
  configure(app);
  emit_settings(app);
}

/// Bring the main window back (menu-bar item, Dock / Finder reopen). Activates the app: only
/// ever called for a user action.
pub fn show_main(app: &AppHandle) {
  let Some(win) = app.get_webview_window(menu::MAIN_WINDOW) else { return };
  #[cfg(target_os = "macos")]
  let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular);
  app.state::<Desktop>().main_closed.store(false, Ordering::SeqCst);
  let _ = win.show();
  let _ = win.unminimize();
  let _ = win.set_focus();
  configure(app);
  emit_settings(app);
}

fn status(app: &AppHandle) -> ShellStatus {
  let d = app.state::<Desktop>();
  ShellStatus { settings: d.settings(), state: d.state.lock().map(|s| s.clone()).unwrap_or_default(), main_closed: d.main_closed(), login_item: login_item() }
}

fn emit_settings(app: &AppHandle) {
  let _ = app.emit(EVENT_SETTINGS, status(app));
}

/// Change settings (page or menu-bar item), persist, re-evaluate, tell everyone.
pub fn update(app: &AppHandle, patch: ShellPatch) {
  let d = app.state::<Desktop>();
  let next = {
    let Ok(mut s) = d.settings.lock() else { return };
    apply_patch(&mut s, &patch);
    s.clone()
  };
  if !d.volatile {
    save(app, &next);
  }
  configure(app);
  emit_settings(app);
  tray::refresh(app);
}

/// Start at login: "on" | "off" | "approval" (System Settings must allow it) | "unsupported".
pub fn login_item() -> &'static str {
  #[cfg(target_os = "macos")]
  // SAFETY: no arguments
  let v = unsafe { native::sg_login_item_get() };
  #[cfg(windows)]
  let v = win::login_item_get();
  #[cfg(not(any(target_os = "macos", windows)))]
  let v = -1;
  login_label(v)
}

fn login_label(v: i32) -> &'static str {
  match v {
    1 => "on",
    0 => "off",
    2 => "approval",
    _ => "unsupported",
  }
}

pub fn set_login_item(app: &AppHandle, on: bool) -> &'static str {
  #[cfg(target_os = "macos")]
  // SAFETY: plain value
  let v = unsafe { native::sg_login_item_set(on as i32) };
  #[cfg(windows)]
  let v = win::login_item_set(on);
  #[cfg(not(any(target_os = "macos", windows)))]
  let v = { let _ = on; -1 };
  log::info!("desktop: start at login {on} → {}", login_label(v));
  emit_settings(app);
  tray::refresh(app);
  login_label(v)
}

#[tauri::command]
pub fn login_item_set(app: AppHandle, on: bool) -> &'static str {
  set_login_item(&app, on)
}

/// "Wallpaper only" switched on from the menu bar: the window goes now (from Settings it stays
/// until it is closed — taking it away under the user's pointer would be abrupt).
pub fn hide_main_now(app: &AppHandle) {
  if let Some(win) = app.get_webview_window(menu::MAIN_WINDOW)
    && !app.state::<Desktop>().main_closed()
  {
    hide_main(app, &win);
  }
}

#[tauri::command]
pub fn shell_get(app: AppHandle) -> ShellStatus {
  status(&app)
}

#[tauri::command]
pub fn shell_set(app: AppHandle, patch: ShellPatch) -> ShellStatus {
  update(&app, patch);
  status(&app)
}

/// The page has something to show on the desktop (a song is playing, or stopped a moment ago).
#[tauri::command]
pub fn desktop_present(app: AppHandle, present: bool) {
  let d = app.state::<Desktop>();
  if d.present.swap(present, Ordering::SeqCst) != present {
    configure(&app);
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn s(wallpaper: bool, run_mode: RunMode) -> ShellSettings {
    ShellSettings { wallpaper, run_mode, ..Default::default() }
  }

  #[test]
  fn wallpaper_follows_the_run_mode() {
    assert!(wallpaper_wanted(&s(true, RunMode::Open), false));
    assert!(!wallpaper_wanted(&s(true, RunMode::Open), true));
    assert!(wallpaper_wanted(&s(true, RunMode::Always), true));
    assert!(!wallpaper_wanted(&s(true, RunMode::Stopped), false));
    assert!(!wallpaper_wanted(&s(false, RunMode::Always), true));
  }

  #[test]
  fn only_the_open_mode_quits_with_the_window() {
    assert!(!stays_in_menu_bar(&s(true, RunMode::Open)));
    assert!(stays_in_menu_bar(&s(false, RunMode::Always)));
    assert!(stays_in_menu_bar(&s(true, RunMode::Stopped)));
  }

  #[test]
  fn settings_survive_missing_fields() {
    let got: ShellSettings = serde_json::from_str("{}").unwrap();
    assert_eq!(got, ShellSettings::default());
    assert!(got.calm && !got.wallpaper);
    let got: ShellSettings = serde_json::from_str(r#"{"wallpaper":true,"runMode":"always","calm":false}"#).unwrap();
    assert_eq!(got, ShellSettings { wallpaper: true, run_mode: RunMode::Always, calm: false, ..Default::default() });
    assert_eq!(got.idle, IdleMode::Animate);
    assert_eq!(got.idle_pack, "auto");
  }

  #[test]
  fn wallpaper_only_brings_its_conditions() {
    let mut st = ShellSettings::default();
    apply_patch(&mut st, &ShellPatch { start_hidden: Some(true), ..Default::default() });
    assert!(starts_hidden(&st) && st.wallpaper && st.run_mode == RunMode::Always);
    // the wallpaper switched off ends it
    apply_patch(&mut st, &ShellPatch { wallpaper: Some(false), ..Default::default() });
    assert!(!st.start_hidden && !starts_hidden(&st));
    let mut st = ShellSettings::default();
    apply_patch(&mut st, &ShellPatch { start_hidden: Some(true), ..Default::default() });
    apply_patch(&mut st, &ShellPatch { run_mode: Some("open".into()), ..Default::default() });
    assert!(!st.start_hidden);
  }

  #[test]
  fn idle_settings() {
    let mut st = ShellSettings::default();
    apply_patch(&mut st, &ShellPatch { idle: Some("still".into()), idle_pack: Some("neon-noir".into()), ..Default::default() });
    assert_eq!((st.idle, st.idle_pack.as_str()), (IdleMode::Still, "neon-noir"));
    apply_patch(&mut st, &ShellPatch { idle: Some("bogus".into()), idle_pack: Some(String::new()), ..Default::default() });
    assert_eq!((st.idle, st.idle_pack.as_str()), (IdleMode::Still, "neon-noir"));
  }

  #[test]
  fn launch_override() {
    assert_eq!(parse_override("wallpaper,always"), ShellSettings { wallpaper: true, run_mode: RunMode::Always, ..Default::default() });
    assert_eq!(parse_override("stopped, calm=off"), ShellSettings { run_mode: RunMode::Stopped, calm: false, ..Default::default() });
    assert!(starts_hidden(&parse_override("wallpaper,always,hidden")));
  }
}
