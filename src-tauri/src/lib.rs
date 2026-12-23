// Windows builds leave the macOS-only helpers (mediaremote adapter, process-tap targeting) unused
#![cfg_attr(windows, allow(dead_code, unused_imports))]
mod align;
mod audio_tap;
mod clip;
mod desktop;
mod keep_awake;
mod lyrics_cache;
mod menu;
mod now_playing;
mod shell;
mod test_log;
mod tray;
mod window_state;

use tauri::Manager;

/// Debug / benchmark aid: `SARKI_QUERY="demo&bench=quick" <binary>` starts the frontend with that
/// URL query (the packaged app has no address bar). Empty without the variable.
#[tauri::command]
fn launch_query() -> String {
  std::env::var("SARKI_QUERY").unwrap_or_default()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  // before anything else: may replace the process image (audio_tap.rs)
  audio_tap::own_tcc_identity();
  let now_playing_state = now_playing::NowPlayingState::default();
  let tap_state = audio_tap::TapState::default();
  let tap_for_scheme = tap_state.clone();
  let tap_for_exit = tap_state.clone();

  let desktop_state = desktop::Desktop::default();
  let background_start = desktop_state.background_start;

  let builder = tauri::Builder::default();
  // the Mac menu bar; Windows has none (the page handles Ctrl shortcuts, the tray its menu)
  #[cfg(target_os = "macos")]
  let builder = builder.menu(menu::build);
  #[cfg(not(target_os = "macos"))]
  let builder = builder.manage(menu::MenuHandles::empty());

  #[allow(unused_mut)]
  let mut app = builder
    .manage(now_playing_state.clone())
    .manage(desktop_state)
    .manage(tray::Tray::default())
    .manage(tap_state)
    // PCM of the process tap, long-polled by the page's audio worker (audio_tap.rs)
    .register_asynchronous_uri_scheme_protocol(audio_tap::SCHEME, move |_ctx, request, responder| {
      tap_for_scheme.handle_request(request, responder);
    })
    .manage(clip::ClipState::default())
    .manage(keep_awake::KeepAwake::default())
    .manage(window_state::WindowState::default())
    .on_menu_event(menu::on_event)
    .invoke_handler(tauri::generate_handler![
      now_playing::now_playing_snapshot,
      now_playing::now_playing_status,
      lyrics_cache::lyrics_cache_get,
      lyrics_cache::lyrics_cache_put,
      test_log::test_log_append,
      align::align_status,
      align::align_install,
      align::align_remove,
      align::align_emit,
      launch_query,
      keep_awake::keep_awake,
      menu::menu_set_checked,
      audio_tap::audio_tap_start,
      audio_tap::audio_tap_stop,
      audio_tap::audio_tap_status,
      audio_tap::audio_tap_open_settings,
      audio_tap::audio_blackhole_present,
      desktop::shell_get,
      desktop::shell_set,
      desktop::desktop_present,
      desktop::login_item_set,
      tray::tray_update,
      clip::clip_default_dir,
      clip::clip_keep,
      clip::clip_audio_info,
      clip::clip_begin,
      clip::clip_video,
      clip::clip_cancel,
      clip::clip_finish,
      clip::clip_reveal,
      clip::clip_hold,
      clip::clip_clock,
      now_playing::now_playing_control,
    ])
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      // the window is created here rather than from tauri.conf.json (`create: false`): see shell.rs
      let win = shell::create_main_window(app)?;
      // menu-bar item, then the desktop wallpaper surface (moves this window's webview, desktop.rs)
      tray::create(app.handle())?;
      desktop::start(app.handle(), &win);
      // a background start was launched as "prohibited" so nothing could take the focus; from
      // here on the app is its menu-bar item (no Dock icon) until the main window is opened
      #[cfg(target_os = "macos")]
      if app.state::<desktop::Desktop>().background_start {
        let _ = app.handle().set_activation_policy(tauri::ActivationPolicy::Accessory);
      }
      let state = app.state::<now_playing::NowPlayingState>().inner().clone();
      now_playing::start(app.handle().clone(), state);
      let tap = app.state::<audio_tap::TapState>().inner().clone();
      audio_tap::start(app.handle().clone(), tap);
      Ok(())
    })
    .build(tauri::generate_context!())
    .expect("error while building tauri application");

  // `SARKI_START=background`: tao activates the app when it has launched; an app whose policy
  // is "prohibited" cannot be activated, so nothing the user is doing loses the focus
  #[cfg(target_os = "macos")]
  if background_start {
    app.set_activation_policy(tauri::ActivationPolicy::Prohibited);
  }
  #[cfg(not(target_os = "macos"))]
  let _ = background_start;

  app.run(move |app, event| match event {
    tauri::RunEvent::Exit => {
      // Don't leave the perl process behind.
      now_playing_state.shutdown();
      tap_for_exit.shutdown();
      desktop::shutdown();
      let _ = app.state::<keep_awake::KeepAwake>().set(false);
      app.state::<window_state::WindowState>().flush(app);
    }
    // the app was opened again (Finder, Dock, Spotlight) while it lives in the menu bar
    #[cfg(target_os = "macos")]
    tauri::RunEvent::Reopen { has_visible_windows, .. } => {
      if !has_visible_windows || app.state::<desktop::Desktop>().main_closed() {
        desktop::show_main(app);
      }
    }
    _ => {}
  });
}
