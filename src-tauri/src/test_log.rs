//! Song test log (the "10-song test", CLAUDE.md §6): the frontend appends one JSON object per
//! line to `<app data dir>/test-logs/<file>.jsonl`. Debug aid only; no reading back.
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;

use tauri::{AppHandle, Manager};

fn log_dir(app: &AppHandle) -> Result<PathBuf, String> {
  Ok(app
    .path()
    .app_data_dir()
    .map_err(|e| format!("no app data dir: {e}"))?
    .join("test-logs"))
}

/** keep file names to a safe charset; the frontend sends "<date>_<artist>-<title>" */
fn safe_name(name: &str) -> String {
  let s: String = name
    .chars()
    .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '-' })
    .take(96)
    .collect();
  if s.is_empty() { "log".into() } else { s }
}

#[tauri::command]
pub fn test_log_append(app: AppHandle, file: String, lines: Vec<String>) -> Result<String, String> {
  let dir = log_dir(&app)?;
  fs::create_dir_all(&dir).map_err(|e| format!("create {}: {e}", dir.display()))?;
  let path = dir.join(format!("{}.jsonl", safe_name(&file)));
  let mut f = OpenOptions::new()
    .create(true)
    .append(true)
    .open(&path)
    .map_err(|e| format!("open {}: {e}", path.display()))?;
  for l in lines {
    writeln!(f, "{}", l.replace('\n', " ")).map_err(|e| e.to_string())?;
  }
  Ok(path.display().to_string())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn names_are_sanitised() {
    assert_eq!(safe_name("2026-12-08_Lorde/Royals?"), "2026-12-08_Lorde-Royals-");
    assert_eq!(safe_name(""), "log");
  }
}
