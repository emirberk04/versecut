use std::path::Path;
use std::process::Command;

fn main() {
  // The mediaremote-adapter framework is a bundled resource; build it on demand so that
  // `cargo build` / `tauri dev` work from a fresh checkout (needs only Xcode CLT clang).
  let framework =
    Path::new("../vendor/mediaremote-adapter/build/MediaRemoteAdapter.framework/MediaRemoteAdapter");
  println!("cargo:rerun-if-changed=scripts/build-mediaremote-adapter.sh");
  println!("cargo:rerun-if-changed={}", framework.display());
  if cfg!(target_os = "macos") && !framework.exists() {
    let status = Command::new("/bin/bash")
      .arg("scripts/build-mediaremote-adapter.sh")
      .status()
      .expect("failed to run scripts/build-mediaremote-adapter.sh");
    assert!(status.success(), "building MediaRemoteAdapter.framework failed");
  }

  // Core Audio process tap helper (native/audio_tap.m → audio_tap.rs). Symbols newer than the
  // deployment target are weak-linked, so the app still starts on macOS 12–14.1.
  println!("cargo:rerun-if-changed=native/audio_tap.m");
  // Desktop wallpaper window + window coverage (native/desktop.m → desktop.rs).
  println!("cargo:rerun-if-changed=native/desktop.m");
  // Clip export: AVFoundation .mp4 writer (native/clip_writer.m → clip.rs).
  println!("cargo:rerun-if-changed=native/clip_writer.m");
  // Word aligner: runs the lyrics model with Core ML (native/aligner.m → align.rs).
  println!("cargo:rerun-if-changed=native/aligner.m");
  if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
    cc::Build::new()
      .file("native/audio_tap.m")
      .flag("-fobjc-arc")
      .compile("sg_audio_tap");
    cc::Build::new()
      .file("native/desktop.m")
      .flag("-fobjc-arc")
      .compile("sg_desktop");
    cc::Build::new()
      .file("native/clip_writer.m")
      .flag("-fobjc-arc")
      .compile("sg_clip_writer");
    cc::Build::new()
      .file("native/aligner.m")
      .flag("-fobjc-arc")
      .compile("sg_aligner");
    println!("cargo:rustc-link-lib=framework=CoreML");
    println!("cargo:rustc-link-lib=framework=AVFoundation");
    println!("cargo:rustc-link-lib=framework=CoreMedia");
    println!("cargo:rustc-link-lib=framework=CoreAudio");
    println!("cargo:rustc-link-lib=framework=Foundation");
    println!("cargo:rustc-link-lib=framework=AppKit");
    println!("cargo:rustc-link-lib=framework=CoreGraphics");
    println!("cargo:rustc-link-lib=framework=QuartzCore");
    // start at login (SMAppService, macOS 13+; weak so older systems still start)
    println!("cargo:rustc-link-arg=-Wl,-weak_framework,ServiceManagement");
  }

  tauri_build::build()
}
