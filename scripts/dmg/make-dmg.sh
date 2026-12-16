#!/bin/bash
# make-dmg.sh <Versecut.app> <out.dmg> <volume name>: the installer image with its window layout
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
APP="$1"; OUT="$2"; NAME="$3"
TMP=$(mktemp -d); DEV=""
cleanup() { [ -n "$DEV" ] && hdiutil detach "$DEV" -force >/dev/null 2>&1; rm -rf "$TMP"; }
trap cleanup EXIT

clang -fobjc-arc -framework Foundation "$HERE/layout.m" -o "$TMP/layout"
mkdir -p "$TMP/src/.background"
ditto "$APP" "$TMP/src/Versecut.app"
ln -s /Applications "$TMP/src/Applications"
cp "$HERE/background.tiff" "$TMP/src/.background/"
hdiutil create -volname "$NAME" -srcfolder "$TMP/src" -fs HFS+ -format UDRW -ov "$TMP/rw.dmg" >/dev/null
INFO=$(hdiutil attach -nobrowse -noautoopen "$TMP/rw.dmg")
DEV=$(echo "$INFO" | awk 'NR==1 {print $1}')
VOL=$(echo "$INFO" | grep -o '/Volumes/.*' | tail -1)
[ "$VOL" = "/Volumes/$NAME" ] || { echo "'$NAME' is already mounted: eject it first" >&2; exit 1; }
"$TMP/layout" "$VOL"
rm -rf "$VOL/.fseventsd" "$VOL/.Trashes"
sync
hdiutil detach "$DEV" >/dev/null; DEV=""
hdiutil convert "$TMP/rw.dmg" -format UDZO -imagekey zlib-level=9 -ov -o "$OUT" >/dev/null
echo "$OUT"
