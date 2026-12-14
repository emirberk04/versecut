//! The menu-bar item (status item): the current song, pack selection, the desktop wallpaper
//! switch, the run mode, and the way back to the main window when it is closed.
//!
//! The page owns the style store and the interface language, so it sends the item's model
//! (`tray_update`: song line, pack list, the chosen pack, every label in the interface language)
//! whenever one of them changes; the wallpaper / run-mode state comes from desktop.rs. Until the
//! first model arrives the labels below are used (English, Turkish on a Turkish system).
//!
//! Items that concern the page are sent to it as the event `app-tray` with a string payload:
//! `pack:<id>` (choose that pack for every song) and `settings` (open Settings). The idle pack
//! (`idlepack:<id>`), what the desktop does without a song, "wallpaper only" and start at login
//! are shell settings and handled here.
use crate::desktop::{self, IdleMode, RunMode, ShellPatch};
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::Mutex;
use tauri::image::Image;
use tauri::menu::{CheckMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{TrayIcon, TrayIconBuilder};
use tauri::{AppHandle, Emitter, Manager, Wry};

pub const EVENT: &str = "app-tray";
const PREFIX: &str = "tray:";
/// longest song line shown (characters)
const SONG_MAX: usize = 64;

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayPack {
  pub id: String,
  pub label: String,
  /// "auto" | "family" | a theme | "custom": a separator is drawn between flat groups
  #[serde(default)]
  pub group: String,
  /// not empty: the group is a submenu with this title (themed packs; the flat list would be long)
  #[serde(default)]
  pub group_label: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrayModel {
  /// "Title — Artist"; None = nothing is playing
  #[serde(default)]
  pub song: Option<String>,
  #[serde(default)]
  pub packs: Vec<TrayPack>,
  #[serde(default)]
  pub active_pack: String,
  /// label key → text in the interface language (keys: see `DEFAULTS`)
  #[serde(default)]
  pub labels: HashMap<String, String>,
}

/// (key, English, Turkish)
const DEFAULTS: [(&str, &str, &str); 19] = [
  ("nothing", "Nothing Playing", "Çalan bir şey yok"),
  ("pack", "Pack", "Paket"),
  ("wallpaper", "Desktop Wallpaper", "Masaüstü Arka Planı"),
  ("runMode", "Run", "Çalışma"),
  ("runOpen", "Only While the App Is Open", "Yalnız uygulama açıkken"),
  ("runAlways", "Run Now (Stays in the Menu Bar)", "Şimdi çalış (menü çubuğunda kalır)"),
  ("runStopped", "Stop Completely", "Tamamen durdur"),
  ("calm", "Calm on the Desktop", "Masaüstünde sakin mod"),
  ("wallpaperOnly", "Wallpaper Only (No Window)", "Yalnız arka plan (pencere yok)"),
  ("login", "Start at Login", "Girişte başlat"),
  ("idle", "When Nothing Plays", "Şarkı çalmıyorken"),
  ("idleAnimate", "Keep Moving", "Hareket etsin"),
  ("idleStill", "Pause", "Dursun"),
  ("idleOff", "Show My Wallpaper", "Kendi duvar kâğıdım"),
  ("idlePack", "Background", "Arka plan"),
  ("idleAuto", "Automatic", "Otomatik"),
  ("open", "Open Main Window", "Ana Pencereyi Aç"),
  ("settings", "Settings…", "Ayarlar…"),
  ("quit", "Quit", "Çık"),
];

#[derive(Default)]
pub struct Tray {
  icon: Mutex<Option<TrayIcon<Wry>>>,
  model: Mutex<TrayModel>,
}

fn label(model: &TrayModel, key: &str, turkish: bool) -> String {
  if let Some(text) = model.labels.get(key).filter(|t| !t.is_empty()) {
    return text.clone();
  }
  DEFAULTS.iter().find(|d| d.0 == key).map(|d| if turkish { d.2 } else { d.1 }).unwrap_or(key).to_string()
}

/// The song line: trimmed to `SONG_MAX` characters. Pure.
pub fn song_line(song: Option<&str>, nothing: &str) -> String {
  let Some(song) = song.map(str::trim).filter(|s| !s.is_empty()) else { return nothing.to_string() };
  if song.chars().count() <= SONG_MAX {
    return song.to_string();
  }
  let cut: String = song.chars().take(SONG_MAX - 1).collect();
  format!("{}…", cut.trim_end())
}

/// Three level bars, drawn here so the item needs no image file or decoder. A template image:
/// only alpha matters, macOS tints it for the light / dark menu bar.
fn icon() -> Image<'static> {
  const N: usize = 36; // 18 pt @2x
  const BAR: usize = 6;
  const GAP: usize = 4;
  let heights = [14usize, 26, 19];
  let x0 = (N - (heights.len() * BAR + (heights.len() - 1) * GAP)) / 2;
  let base = N - 5;
  let mut px = vec![0u8; N * N * 4];
  for (i, h) in heights.iter().enumerate() {
    let left = x0 + i * (BAR + GAP);
    for y in (base - h)..base {
      for x in left..left + BAR {
        // rounded ends (radius = half the bar)
        let r = BAR as f32 / 2.0;
        let cx = left as f32 + r;
        let (fx, fy) = (x as f32 + 0.5, y as f32 + 0.5);
        let top = (base - h) as f32 + r;
        let bottom = base as f32 - r;
        let dy = if fy < top { top - fy } else if fy > bottom { fy - bottom } else { 0.0 };
        let d = ((fx - cx).powi(2) + dy.powi(2)).sqrt();
        let a = (r - d + 0.5).clamp(0.0, 1.0);
        px[(y * N + x) * 4 + 3] = (a * 255.0) as u8;
      }
    }
  }
  Image::new_owned(px, N as u32, N as u32)
}

fn build_menu(app: &AppHandle, model: &TrayModel) -> tauri::Result<Menu<Wry>> {
  let turkish = desktop::system_turkish();
  let l = |key: &str| label(model, key, turkish);
  let id = |s: &str| format!("{PREFIX}{s}");
  let d = app.state::<desktop::Desktop>();
  let settings = d.settings();
  let sep = || PredefinedMenuItem::separator(app);

  let song = MenuItem::with_id(app, id("song"), song_line(model.song.as_deref(), &l("nothing")), false, None::<&str>)?;

  // packs: check items in a submenu; themed groups are submenus of their own
  let mut pack_items: Vec<Box<dyn IsMenuItem<Wry>>> = Vec::new();
  let mut last_themed: Option<bool> = None;
  let mut i = 0;
  while i < model.packs.len() {
    let group = &model.packs[i].group;
    let end = i + model.packs[i..].iter().take_while(|p| &p.group == group).count();
    let run = &model.packs[i..end];
    let mut items: Vec<CheckMenuItem<Wry>> = Vec::new();
    for p in run {
      items.push(CheckMenuItem::with_id(app, id(&format!("pack:{}", p.id)), &p.label, true, p.id == model.active_pack, None::<&str>)?);
    }
    let themed = !run[0].group_label.is_empty();
    if last_themed.is_some_and(|t| !(t && themed)) {
      pack_items.push(Box::new(sep()?));
    }
    last_themed = Some(themed);
    if themed {
      // a submenu cannot carry a check mark: its title says when the pack in use is inside
      let on = run.iter().any(|p| p.id == model.active_pack);
      let title = if on { format!("{}  ✓", run[0].group_label) } else { run[0].group_label.clone() };
      let refs: Vec<&dyn IsMenuItem<Wry>> = items.iter().map(|b| b as &dyn IsMenuItem<Wry>).collect();
      pack_items.push(Box::new(Submenu::with_items(app, title, true, &refs)?));
    } else {
      for it in items {
        pack_items.push(Box::new(it));
      }
    }
    i = end;
  }
  let pack_refs: Vec<&dyn IsMenuItem<Wry>> = pack_items.iter().map(|b| b.as_ref()).collect();
  let packs = Submenu::with_items(app, l("pack"), !model.packs.is_empty(), &pack_refs)?;

  let wallpaper = CheckMenuItem::with_id(app, id("wallpaper"), l("wallpaper"), true, settings.wallpaper, None::<&str>)?;
  let run_item = |mode: RunMode, key: &str| {
    CheckMenuItem::with_id(app, id(&format!("run:{}", mode.id())), l(key), true, settings.run_mode == mode, None::<&str>)
  };
  let run = Submenu::with_items(
    app,
    l("runMode"),
    true,
    &[&run_item(RunMode::Open, "runOpen")?, &run_item(RunMode::Always, "runAlways")?, &run_item(RunMode::Stopped, "runStopped")?],
  )?;
  let calm = CheckMenuItem::with_id(app, id("calm"), l("calm"), settings.wallpaper, settings.calm, None::<&str>)?;
  let only = CheckMenuItem::with_id(app, id("only"), l("wallpaperOnly"), true, desktop::starts_hidden(&settings), None::<&str>)?;
  let login_state = desktop::login_item();
  let login = CheckMenuItem::with_id(app, id("login"), l("login"), login_state != "unsupported", login_state == "on" || login_state == "approval", None::<&str>)?;

  // when nothing plays: keep moving / pause / the system's wallpaper, then which background
  let idle_item = |mode: IdleMode, key: &str| {
    CheckMenuItem::with_id(app, id(&format!("idle:{}", mode.id())), l(key), true, settings.idle == mode, None::<&str>)
  };
  let mut idle_packs: Vec<Box<dyn IsMenuItem<Wry>>> = Vec::new();
  idle_packs.push(Box::new(CheckMenuItem::with_id(app, id("idlepack:auto"), l("idleAuto"), true, settings.idle_pack == "auto", None::<&str>)?));
  // only packs with one fixed look (themed groups); families / Auto / own packs have no single picture
  let mut j = 0;
  let themed: Vec<&TrayPack> = model.packs.iter().filter(|p| !p.group_label.is_empty()).collect();
  while j < themed.len() {
    let group = &themed[j].group;
    let end = j + themed[j..].iter().take_while(|p| &p.group == group).count();
    let mut items: Vec<CheckMenuItem<Wry>> = Vec::new();
    for p in &themed[j..end] {
      items.push(CheckMenuItem::with_id(app, id(&format!("idlepack:{}", p.id)), &p.label, true, p.id == settings.idle_pack, None::<&str>)?);
    }
    let on = themed[j..end].iter().any(|p| p.id == settings.idle_pack);
    let title = if on { format!("{}  ✓", themed[j].group_label) } else { themed[j].group_label.clone() };
    let refs: Vec<&dyn IsMenuItem<Wry>> = items.iter().map(|b| b as &dyn IsMenuItem<Wry>).collect();
    idle_packs.push(Box::new(Submenu::with_items(app, title, true, &refs)?));
    j = end;
  }
  let idle_pack_refs: Vec<&dyn IsMenuItem<Wry>> = idle_packs.iter().map(|b| b.as_ref()).collect();
  let idle_on = settings.wallpaper && settings.idle != IdleMode::Off;
  let idle_pack = Submenu::with_items(app, l("idlePack"), idle_on, &idle_pack_refs)?;
  let idle = Submenu::with_items(
    app,
    l("idle"),
    settings.wallpaper,
    &[
      &idle_item(IdleMode::Animate, "idleAnimate")?,
      &idle_item(IdleMode::Still, "idleStill")?,
      &idle_item(IdleMode::Off, "idleOff")?,
      &sep()?,
      &idle_pack,
    ],
  )?;

  Menu::with_items(
    app,
    &[
      &song,
      &sep()?,
      &packs,
      &sep()?,
      &wallpaper,
      &only,
      &idle,
      &run,
      &calm,
      &login,
      &sep()?,
      &MenuItem::with_id(app, id("open"), l("open"), true, None::<&str>)?,
      &MenuItem::with_id(app, id("settings"), l("settings"), true, None::<&str>)?,
      &sep()?,
      &MenuItem::with_id(app, id("quit"), l("quit"), true, None::<&str>)?,
    ],
  )
}

/// Create the menu-bar item (setup).
pub fn create(app: &AppHandle) -> tauri::Result<()> {
  let model = TrayModel::default();
  let menu = build_menu(app, &model)?;
  let icon = TrayIconBuilder::with_id("main")
    .icon_templated(icon())
    .tooltip(&app.package_info().name)
    .menu(&menu)
    // Windows: a click on the tray icon opens the window (the menu is on the right button)
    .show_menu_on_left_click(!cfg!(windows))
    .on_tray_icon_event(|tray, event| {
      if cfg!(windows)
        && let tauri::tray::TrayIconEvent::Click {
          button: tauri::tray::MouseButton::Left,
          button_state: tauri::tray::MouseButtonState::Up,
          ..
        } = event
      {
        desktop::show_main(tray.app_handle());
      }
    })
    .build(app)?;
  if let Ok(mut slot) = app.state::<Tray>().icon.lock() {
    *slot = Some(icon);
  }
  Ok(())
}

/// Rebuild the menu from the last model and the current settings.
pub fn refresh(app: &AppHandle) {
  let Some(tray) = app.try_state::<Tray>() else { return };
  let model = tray.model.lock().map(|m| m.clone()).unwrap_or_default();
  let Ok(menu) = build_menu(app, &model) else { return };
  if let Ok(slot) = tray.icon.lock()
    && let Some(icon) = slot.as_ref()
  {
    let _ = icon.set_menu(Some(menu));
  }
}

/// A menu event whose id starts with `tray:` (called from menu::on_event). True = handled.
pub fn on_event(app: &AppHandle, id: &str) -> bool {
  let Some(action) = id.strip_prefix(PREFIX) else { return false };
  let settings = app.state::<desktop::Desktop>().settings();
  match action {
    "open" => desktop::show_main(app),
    "settings" => {
      desktop::show_main(app);
      let _ = app.emit(EVENT, "settings");
    }
    "quit" => app.exit(0),
    "wallpaper" => desktop::update(app, ShellPatch { wallpaper: Some(!settings.wallpaper), ..Default::default() }),
    "calm" => desktop::update(app, ShellPatch { calm: Some(!settings.calm), ..Default::default() }),
    "only" => {
      let on = !desktop::starts_hidden(&settings);
      desktop::update(app, ShellPatch { start_hidden: Some(on), ..Default::default() });
      if on {
        desktop::hide_main_now(app);
      }
    }
    "login" => {
      let on = !matches!(desktop::login_item(), "on" | "approval");
      desktop::set_login_item(app, on);
    }
    _ => {
      if let Some(mode) = action.strip_prefix("run:") {
        desktop::update(app, ShellPatch { run_mode: Some(mode.to_string()), ..Default::default() });
      } else if let Some(mode) = action.strip_prefix("idle:") {
        desktop::update(app, ShellPatch { idle: Some(mode.to_string()), ..Default::default() });
      } else if let Some(pack) = action.strip_prefix("idlepack:") {
        desktop::update(app, ShellPatch { idle_pack: Some(pack.to_string()), ..Default::default() });
      } else if action.starts_with("pack:") {
        let _ = app.emit(EVENT, action);
        // the native check mark toggled itself; the page answers with a new model
        refresh(app);
      }
    }
  }
  true
}

/// The page's model of the item (song, packs, labels).
#[tauri::command]
pub fn tray_update(app: AppHandle, model: TrayModel) {
  log::info!("tray: model with {} packs, active '{}', song {}, {} labels", model.packs.len(), model.active_pack, model.song.is_some(), model.labels.len());
  if let Some(tray) = app.try_state::<Tray>()
    && let Ok(mut m) = tray.model.lock()
  {
    *m = model;
  }
  refresh(&app);
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn song_line_falls_back_and_trims() {
    assert_eq!(song_line(None, "Nothing"), "Nothing");
    assert_eq!(song_line(Some("  "), "Nothing"), "Nothing");
    assert_eq!(song_line(Some("Title — Artist"), "Nothing"), "Title — Artist");
    let long = "x".repeat(200);
    let got = song_line(Some(&long), "Nothing");
    assert_eq!(got.chars().count(), SONG_MAX);
    assert!(got.ends_with('…'));
  }

  #[test]
  fn labels_prefer_the_page_then_the_system_language() {
    let mut m = TrayModel::default();
    assert_eq!(label(&m, "quit", false), "Quit");
    assert_eq!(label(&m, "quit", true), "Çık");
    m.labels.insert("quit".into(), "Beenden".into());
    assert_eq!(label(&m, "quit", true), "Beenden");
    assert_eq!(label(&m, "unknown-key", false), "unknown-key");
  }

  #[test]
  fn the_icon_is_a_template_of_the_right_size() {
    let i = icon();
    assert_eq!((i.width(), i.height()), (36, 36));
    assert!(i.rgba().chunks(4).any(|p| p[3] == 255));
    assert!(i.rgba().chunks(4).all(|p| p[0] == 0 && p[1] == 0 && p[2] == 0));
  }
}
