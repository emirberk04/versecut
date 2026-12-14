//! The macOS menu bar. Custom items do nothing natively: they emit the Tauri event `app-menu`
//! with the item's id as a plain string payload and the web UI acts on it. Every accelerator
//! carries a modifier, so the webview's bare keys (d, p, k, i, f, Space, arrows) never reach
//! the menu.
use std::collections::HashMap;
use tauri::menu::{CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, Wry};

pub const EVENT: &str = "app-menu";
pub const MAIN_WINDOW: &str = "main";

/// Ids of the custom items = payloads of the `app-menu` event. Full Screen is not among them: it
/// is the system's own item (see `build`).
const IDS: [&str; 12] = [
  "export", "packs", "settings", "calm", "favorite", "offset-earlier", "offset-later", "offset-reset", "debug", "onboarding",
  "credits", "about",
];

/// Handles to the items whose state the web UI sets after the menu is built.
pub struct MenuHandles {
  checks: HashMap<&'static str, CheckMenuItem<Wry>>,
}

impl MenuHandles {
  /// No menu bar (Windows): check items are simply absent.
  #[allow(dead_code)]
  pub fn empty() -> Self {
    Self { checks: HashMap::new() }
  }
}

pub fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
  let name = app.package_info().name.clone();
  let item = |id: &str, text: &str, accel: Option<&str>| MenuItem::with_id(app, id, text, true, accel);
  let sep = || PredefinedMenuItem::separator(app);

  let app_menu = Submenu::with_items(
    app,
    &name,
    true,
    &[
      &item("about", &format!("About {name}"), None)?,
      &sep()?,
      &item("settings", "Settings…", Some("Cmd+,"))?,
      &sep()?,
      &PredefinedMenuItem::services(app, None)?,
      &sep()?,
      &PredefinedMenuItem::hide(app, None)?,
      &PredefinedMenuItem::hide_others(app, None)?,
      &PredefinedMenuItem::show_all(app, None)?,
      &sep()?,
      &PredefinedMenuItem::quit(app, None)?,
    ],
  )?;

  // the standard Edit menu is what makes ⌘C / ⌘V / ⌘A work in the webview's text fields
  let edit = Submenu::with_items(
    app,
    "Edit",
    true,
    &[
      &PredefinedMenuItem::undo(app, None)?,
      &PredefinedMenuItem::redo(app, None)?,
      &sep()?,
      &PredefinedMenuItem::cut(app, None)?,
      &PredefinedMenuItem::copy(app, None)?,
      &PredefinedMenuItem::paste(app, None)?,
      &PredefinedMenuItem::select_all(app, None)?,
    ],
  )?;

  let calm = CheckMenuItem::with_id(app, "calm", "Calm Mode", true, false, None::<&str>)?;
  // The system's own item (⌃⌘F, titled Enter / Exit Full Screen by AppKit): it toggles the same
  // native fullscreen as the green button and the page's `f` key (window.setFullscreen). A custom
  // item here would sit next to a second one that AppKit adds to any menu called "View".
  let fullscreen = PredefinedMenuItem::fullscreen(app, None)?;
  let view = Submenu::with_items(
    app,
    "View",
    true,
    &[
      &item("packs", "Packs…", Some("Cmd+K"))?,
      &item("export", "Export Clip…", Some("Cmd+E"))?,
      &calm,
      &sep()?,
      &fullscreen,
      &sep()?,
      &item("debug", "Developer Panel", None)?,
    ],
  )?;

  let lyrics = Submenu::with_items(
    app,
    "Lyrics",
    true,
    &[
      &item("offset-earlier", "Earlier", Some("Alt+Left"))?,
      &item("offset-later", "Later", Some("Alt+Right"))?,
      &item("offset-reset", "Reset Offset", Some("Alt+0"))?,
      &sep()?,
      &item("favorite", "Favorite This Song", Some("Cmd+L"))?,
    ],
  )?;

  let window = Submenu::with_items(
    app,
    "Window",
    true,
    &[
      &PredefinedMenuItem::minimize(app, None)?,
      &PredefinedMenuItem::maximize(app, None)?,
      &sep()?,
      &PredefinedMenuItem::close_window(app, None)?,
      &sep()?,
      &PredefinedMenuItem::bring_all_to_front(app, None)?,
    ],
  )?;

  let help = Submenu::with_items(
    app,
    "Help",
    true,
    &[&item("onboarding", "Show Setup Guide", None)?, &item("credits", "Credits", None)?],
  )?;

  app.manage(MenuHandles { checks: HashMap::from([("calm", calm)]) });
  Menu::with_items(app, &[&app_menu, &edit, &view, &lyrics, &window, &help])
}

pub fn on_event(app: &AppHandle, event: MenuEvent) {
  let id = event.id().as_ref();
  // the menu-bar item's menu arrives here too (tray.rs)
  if crate::tray::on_event(app, id) {
    return;
  }
  if !IDS.contains(&id) {
    return;
  }
  let _ = app.emit(EVENT, id);
  if id == "about" {
    show_about_panel(app);
  }
}

/// The standard About panel (name, version and icon from the bundle).
fn show_about_panel(app: &AppHandle) {
  #[cfg(target_os = "macos")]
  {
    let _ = app.run_on_main_thread(|| {
      use objc2::runtime::AnyObject;
      use objc2::{class, msg_send};
      // SAFETY: plain AppKit calls on the main thread; NSApp exists while the app runs.
      unsafe {
        let ns_app: *mut AnyObject = msg_send![class!(NSApplication), sharedApplication];
        let _: () = msg_send![ns_app, orderFrontStandardAboutPanel: std::ptr::null::<AnyObject>()];
      }
    });
  }
  #[cfg(not(target_os = "macos"))]
  let _ = app;
}

/// Lets the web UI keep a check item in step with its own state (`id`: "calm").
#[tauri::command]
pub fn menu_set_checked(handles: tauri::State<'_, MenuHandles>, id: String, checked: bool) -> Result<(), String> {
  let Some(item) = handles.checks.get(id.as_str()) else {
    // no menu bar on this platform
    return if handles.checks.is_empty() { Ok(()) } else { Err(format!("no check item with id '{id}'")) };
  };
  item.set_checked(checked).map_err(|e| e.to_string())
}
