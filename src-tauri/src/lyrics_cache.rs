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

/// Measured word times (keys `words:…`, src/core/align) are kept up to this size; beyond it the
/// songs not played for the longest time go. They are measured again when they play.
const WORDS_MAX_BYTES: u64 = 50 * 1024 * 1024;
const WORDS_PREFIX: &str = "words-";

/// The files to remove so that the rest fits `max`: oldest first.
fn to_prune(mut files: Vec<(PathBuf, u64, std::time::SystemTime)>, max: u64) -> Vec<PathBuf> {
  let mut total: u64 = files.iter().map(|f| f.1).sum();
  files.sort_by_key(|f| f.2);
  let mut out = Vec::new();
  for (path, size, _) in files {
    if total <= max {
      break;
    }
    total -= size;
    out.push(path);
  }
  out
}

fn prune_words(dir: &std::path::Path) {
  let Ok(entries) = fs::read_dir(dir) else { return };
  let files = entries
    .flatten()
    .filter(|e| e.file_name().to_string_lossy().starts_with(WORDS_PREFIX))
    .filter_map(|e| e.metadata().ok().and_then(|m| Some((e.path(), m.len(), m.modified().ok()?))))
    .collect();
  for path in to_prune(files, WORDS_MAX_BYTES) {
    let _ = fs::remove_file(path);
  }
}

#[tauri::command]
pub fn lyrics_cache_get(app: AppHandle, key: String) -> Result<Option<String>, String> {
  let path = cache_dir(&app)?.join(file_name_for_key(&key));
  let Ok(text) = fs::read_to_string(&path) else {
    return Ok(None);
  };
  if key.starts_with("words:") {
    // played now: the last one to be pruned
    let _ = fs::File::options().append(true).open(&path).and_then(|f| f.set_modified(std::time::SystemTime::now()));
  }
  match serde_json::from_str::<Entry>(&text) {
    // The key is stored to rule out hash collisions.
    Ok(entry) if entry.key == key => Ok(Some(entry.value)),
    _ => Ok(None),
  }
}

#[tauri::command]
pub fn lyrics_cache_put(app: AppHandle, key: String, value: String) -> Result<(), String> {
  let dir = cache_dir(&app)?;
  let words = key.starts_with("words:");
  fs::create_dir_all(&dir).map_err(|e| format!("create {}: {e}", dir.display()))?;
  let path = dir.join(file_name_for_key(&key));
  let tmp = path.with_extension("json.tmp");
  let text = serde_json::to_string(&Entry { key, value }).map_err(|e| e.to_string())?;
  fs::write(&tmp, text).map_err(|e| format!("write {}: {e}", tmp.display()))?;
  fs::rename(&tmp, &path).map_err(|e| format!("rename {}: {e}", path.display()))?;
  if words {
    prune_words(&dir);
  }
  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn the_songs_not_played_for_longest_go_first() {
    let at = |s| std::time::SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(s);
    let files = vec![(PathBuf::from("b"), 10, at(20)), (PathBuf::from("a"), 10, at(10)), (PathBuf::from("c"), 10, at(30))];
    assert_eq!(to_prune(files.clone(), 20), vec![PathBuf::from("a")]);
    assert!(to_prune(files, 30).is_empty());
    assert!(file_name_for_key("words:x|y|1").starts_with(WORDS_PREFIX));
  }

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
