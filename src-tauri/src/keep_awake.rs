//! Keeps the display awake while the visualizer is fullscreen (it is watched for hours without
//! any input). Uses the system's own `/usr/bin/caffeinate -d -i -w <pid>`: the assertion ends
//! when the child is killed (fullscreen left) or when this process exits (`-w`), so nothing can
//! be left behind. Windows: `SetThreadExecutionState` held by a small thread of our own (the
//! request belongs to the thread that made it and ends with it or with the process).
#[cfg(not(windows))]
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;

#[cfg(not(windows))]
#[derive(Default)]
pub struct KeepAwake(Mutex<Option<Child>>);

#[cfg(windows)]
#[derive(Default)]
pub struct KeepAwake(Mutex<Option<std::sync::mpsc::Sender<()>>>);

#[cfg(windows)]
impl KeepAwake {
  pub fn set(&self, on: bool) -> Result<bool, String> {
    use windows::Win32::System::Power::{ES_CONTINUOUS, ES_DISPLAY_REQUIRED, ES_SYSTEM_REQUIRED, SetThreadExecutionState};
    let mut guard = self.0.lock().map_err(|e| e.to_string())?;
    match (on, guard.is_some()) {
      (true, false) => {
        let (tx, rx) = std::sync::mpsc::channel::<()>();
        std::thread::Builder::new()
          .name("keep-awake".into())
          .spawn(move || {
            unsafe { SetThreadExecutionState(ES_CONTINUOUS | ES_DISPLAY_REQUIRED | ES_SYSTEM_REQUIRED) };
            // until told to stop (or the sender is dropped)
            let _ = rx.recv();
            unsafe { SetThreadExecutionState(ES_CONTINUOUS) };
          })
          .map_err(|e| format!("keep awake: {e}"))?;
        *guard = Some(tx);
      }
      (false, true) => {
        if let Some(tx) = guard.take() {
          let _ = tx.send(());
        }
      }
      _ => {}
    }
    Ok(guard.is_some())
  }
}

#[cfg(not(windows))]
impl KeepAwake {
  pub fn set(&self, on: bool) -> Result<bool, String> {
    let mut guard = self.0.lock().map_err(|e| e.to_string())?;
    // a child that died on its own (killed from outside) is forgotten
    if let Some(child) = guard.as_mut()
      && matches!(child.try_wait(), Ok(Some(_)))
    {
      *guard = None;
    }
    match (on, guard.is_some()) {
      (true, false) => {
        let child = Command::new("/usr/bin/caffeinate")
          .args(["-d", "-i", "-w", &std::process::id().to_string()])
          .stdin(Stdio::null())
          .stdout(Stdio::null())
          .stderr(Stdio::null())
          .spawn()
          .map_err(|e| format!("failed to spawn caffeinate: {e}"))?;
        *guard = Some(child);
      }
      (false, true) => {
        if let Some(mut child) = guard.take() {
          let _ = child.kill();
          let _ = child.wait();
        }
      }
      _ => {}
    }
    Ok(guard.is_some())
  }
}

/// `on` = hold the display awake; returns whether it is held now.
#[tauri::command]
pub fn keep_awake(state: tauri::State<'_, KeepAwake>, on: bool) -> Result<bool, String> {
  state.set(on)
}
