#!/bin/bash
# Builds vendor/mediaremote-adapter/build/MediaRemoteAdapter.framework with plain clang
# (no cmake needed). Mirrors the upstream CMakeLists.txt: universal dylib, ARC,
# default visibility, ad-hoc signed.
#
# Vendored source: https://github.com/ungive/mediaremote-adapter
# Pinned to tag v0.9.1 (commit ca788dc4375c50433e64c7891a8002eda2018a3d), BSD-3-Clause.
# The framework is produced as a "shallow" bundle (no Versions/ symlinks) so that Tauri's
# resource copier, which follows symlinks, reproduces it byte-for-byte. The perl script
# only needs <Name>.framework/<Name> to exist.
set -euo pipefail

TAG="v0.9.1"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SRC="$ROOT/vendor/mediaremote-adapter"
OUT="$SRC/build/MediaRemoteAdapter.framework"

if [ ! -f "$SRC/bin/mediaremote-adapter.pl" ]; then
  echo "vendoring mediaremote-adapter $TAG" >&2
  mkdir -p "$ROOT/vendor"
  git clone --depth 1 --branch "$TAG" https://github.com/ungive/mediaremote-adapter "$SRC"
  rm -rf "$SRC/.git"
fi

SOURCES=(
  src/adapter/env.m src/adapter/get.m src/adapter/globals.m src/adapter/keys.m
  src/adapter/now_playing.m src/adapter/repeat.m src/adapter/seek.m src/adapter/send.m
  src/adapter/shuffle.m src/adapter/speed.m src/adapter/stream.m src/adapter/commands.m
  src/adapter/test.m src/private/MediaRemote.m src/utility/Debounce.m src/utility/helpers.m
)

rm -rf "$OUT"
mkdir -p "$OUT/Resources"
cd "$SRC"
/usr/bin/clang -dynamiclib -arch arm64 -arch x86_64 -mmacosx-version-min=11.0 \
  -fobjc-arc -fvisibility=default -O2 \
  -Iinclude -Isrc \
  -framework Foundation -framework AppKit -framework UniformTypeIdentifiers \
  -install_name "@rpath/MediaRemoteAdapter.framework/MediaRemoteAdapter" \
  -o "$OUT/MediaRemoteAdapter" "${SOURCES[@]}"

cat > "$OUT/Resources/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key><string>MediaRemoteAdapter</string>
  <key>CFBundleIdentifier</key><string>com.vandenbe.MediaRemoteAdapter</string>
  <key>CFBundleName</key><string>MediaRemoteAdapter</string>
  <key>CFBundlePackageType</key><string>FMWK</string>
  <key>CFBundleShortVersionString</key><string>${TAG#v}</string>
  <key>CFBundleVersion</key><string>${TAG#v}</string>
</dict>
</plist>
PLIST
cp "$SRC/LICENSE" "$OUT/Resources/LICENSE"

/usr/bin/codesign --force --sign - "$OUT/MediaRemoteAdapter"
echo "built $OUT" >&2
