#!/bin/bash
# Signed + notarized universal macOS build: release/Versecut-<version>-mac.dmg
#
# Needs, once per machine:
#   1. a "Developer ID Application" certificate in the keychain
#      (Xcode > Settings > Accounts > Manage Certificates > +)
#   2. notarization credentials stored in the keychain:
#      xcrun notarytool store-credentials versecut --apple-id <id> --team-id <team>
#      (asks for an app-specific password from account.apple.com)
set -euo pipefail
cd "$(dirname "$0")/.."

PROFILE="${NOTARY_PROFILE:-versecut}"
IDENTITY="${APPLE_SIGNING_IDENTITY:-$(security find-identity -v -p codesigning |
  sed -n 's/.*"\(Developer ID Application: [^"]*\)".*/\1/p' | head -1)}"
[ -n "$IDENTITY" ] || { echo "No 'Developer ID Application' certificate in the keychain." >&2; exit 1; }
xcrun notarytool history --keychain-profile "$PROFILE" >/dev/null 2>&1 ||
  { echo "No notarytool keychain profile '$PROFILE' (or it no longer works)." >&2; exit 1; }

VERSION=$(node -p "require('./src-tauri/tauri.conf.json').version")
TARGET=universal-apple-darwin
APP="src-tauri/target/$TARGET/release/bundle/macos/Versecut.app"
DMG="release/Versecut-$VERSION-mac.dmg"
FRAMEWORK=vendor/mediaremote-adapter/build/MediaRemoteAdapter.framework
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT

# the framework ships as a resource, which Tauri does not sign: sign it first, the app seal covers it
codesign --force --options runtime --timestamp --sign "$IDENTITY" "$FRAMEWORK"

pnpm tauri build --target "$TARGET" --bundles app \
  --config "{\"bundle\":{\"macOS\":{\"signingIdentity\":\"$IDENTITY\"}}}"
codesign --verify --deep --strict "$APP"

notarize() { # <file to submit>
  local out
  out=$(xcrun notarytool submit "$1" --keychain-profile "$PROFILE" --wait 2>&1) || true
  echo "$out"
  grep -q "status: Accepted" <<<"$out" ||
    { echo "Not accepted. Details: xcrun notarytool log <id> --keychain-profile $PROFILE" >&2; exit 1; }
}

# the app first, so the copy dragged out of the image carries its own ticket
ditto -c -k --keepParent "$APP" "$STAGE/app.zip"
notarize "$STAGE/app.zip"
xcrun stapler staple "$APP"

mkdir -p "$STAGE/dmg" release
ditto "$APP" "$STAGE/dmg/Versecut.app"
ln -s /Applications "$STAGE/dmg/Applications"
hdiutil create -volname Versecut -srcfolder "$STAGE/dmg" -ov -format UDZO "$DMG"
codesign --timestamp --sign "$IDENTITY" "$DMG"
notarize "$DMG"
xcrun stapler staple "$DMG"

spctl --assess --type execute --verbose "$APP"
spctl --assess --type open --context context:primary-signature --verbose "$DMG"
echo "Ready: $DMG"
