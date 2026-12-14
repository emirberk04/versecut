//! Tiny disk cache for lyrics responses: `<app cache dir>/lyrics/<sanitized>-<hash>.json`.

use std::fs;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

#[derive(Serialize, Deserialize)]
struct Entry {
  key: String,
  value: String,
}

/// FNV-1a 64 bit; stable across runs and platforms (unlike `DefaultHasher`).
fn fnv1a64(data: &[u8]) -> u64 {
  let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
  for byte in data {
    hash ^= u64::from(*byte);
    hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
  }
  hash
}

pub fn file_name_for_key(key: &str) -> String {
  let mut readable: String = key
    .chars()
    .map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_lowercase() } else { '-' })
    .collect();
  while readable.contains("--") {
    readable = readable.replace("--", "-");
  }
  let readable: String = readable.trim_matches('-').chars().take(48).collect();
  format!("{readable}-{:016x}.json", fnv1a64(key.as_bytes()))
}

fn cache_dir(app: &AppHandle) -> Result<PathBuf, String> {
  let dir = app
    .path()
    .app_cache_dir()
    .map_err(|e| format!("no app cache dir: {e}"))?
    .join("lyrics");
  Ok(dir)
}

#[tauri::command]
pub fn lyrics_cache_get(app: AppHandle, key: String) -> Result<Option<String>, String> {
  let path = cache_dir(&app)?.join(file_name_for_key(&key));
  let Ok(text) = fs::read_to_string(&path) else {
    return Ok(None);
  };
  match serde_json::from_str::<Entry>(&text) {
    // The key is stored to rule out hash collisions.
    Ok(entry) if entry.key == key => Ok(Some(entry.value)),
    _ => Ok(None),
  }
}

#[tauri::command]
pub fn lyrics_cache_put(app: AppHandle, key: String, value: String) -> Result<(), String> {
  let dir = cache_dir(&app)?;
  fs::create_dir_all(&dir).map_err(|e| format!("create {}: {e}", dir.display()))?;
  let path = dir.join(file_name_for_key(&key));
  let tmp = path.with_extension("json.tmp");
  let text = serde_json::to_string(&Entry { key, value }).map_err(|e| e.to_string())?;
  fs::write(&tmp, text).map_err(|e| format!("write {}: {e}", tmp.display()))?;
  fs::rename(&tmp, &path).map_err(|e| format!("rename {}: {e}", path.display()))?;
  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn file_names_are_safe_and_distinct() {
    let a = file_name_for_key("Tame Impala|Not My World|Deadbeat|254");
    let b = file_name_for_key("Tame Impala|Not My World|Deadbeat|255");
    assert_ne!(a, b);
    assert!(a.starts_with("tame-impala-not-my-world-deadbeat-254-"));
    assert!(a.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.'));
    let weird = file_name_for_key("../../etc/passwd\u{0}ğş");
    assert!(!weird.contains('/') && !weird.contains(".."));
  }
}
