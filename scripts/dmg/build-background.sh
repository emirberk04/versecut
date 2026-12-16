#!/bin/bash
# background.html → background.tiff (1x + 2x). Run after changing the design.
#   CHROME=<chrome or chrome-headless-shell binary> scripts/dmg/build-background.sh
set -euo pipefail
cd "$(dirname "$0")"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
for s in 1 2; do
  "$CHROME" --headless --disable-gpu --hide-scrollbars --allow-file-access-from-files --window-size=660,440 \
    --force-device-scale-factor=$s --virtual-time-budget=2000 --screenshot="$TMP/bg$s.png" "file://$PWD/background.html" 2>/dev/null
  sips -s dpiWidth $((72 * s)) -s dpiHeight $((72 * s)) "$TMP/bg$s.png" >/dev/null
done
[ -n "${PNG:-}" ] && cp "$TMP/bg2.png" "$PNG"
tiffutil -cathidpicheck "$TMP/bg1.png" "$TMP/bg2.png" -out background.tiff
