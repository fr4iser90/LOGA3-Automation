#!/usr/bin/env bash
# Sign + notarize the macOS package. Only run from CI when Apple secrets exist
# (see docs/CODE-SIGNING.md). Without a Developer ID certificate this step is
# skipped in the workflow and the unsigned zip ships as before.
#
# Required env:
#   MACOS_SIGNING_P12_B64       base64 of the "Developer ID Application" .p12
#   MACOS_SIGNING_PASSWORD      .p12 password
#   APPLE_ID                    Apple ID e-mail
#   APPLE_APP_SPECIFIC_PASSWORD app-specific password (from appleid.apple.com)
#   APPLE_TEAM_ID               10-character team ID
#
# Usage: scripts/macos-sign-notarize.sh dist/loga3-mac-arm64 dist/loga3-mac-arm64.zip
set -euo pipefail

APP_DIR="${1:?usage: macos-sign-notarize.sh <app-dir> <zip-path>}"
ZIP_PATH="${2:?usage: macos-sign-notarize.sh <app-dir> <zip-path>}"

: "${MACOS_SIGNING_P12_B64:?MACOS_SIGNING_P12_B64 missing}"
: "${MACOS_SIGNING_PASSWORD:?MACOS_SIGNING_PASSWORD missing}"
: "${APPLE_ID:?APPLE_ID missing}"
: "${APPLE_APP_SPECIFIC_PASSWORD:?APPLE_APP_SPECIFIC_PASSWORD missing}"
: "${APPLE_TEAM_ID:?APPLE_TEAM_ID missing}"

TMP="${RUNNER_TEMP:-/tmp}"
KEYCHAIN="$TMP/loga3-signing.keychain-db"
P12="$TMP/loga3-signing.p12"

security create-keychain -p "" "$KEYCHAIN"
security unlock-keychain -p "" "$KEYCHAIN"
security list-keychains -d user -s "$KEYCHAIN"
security default-keychain -s "$KEYCHAIN"

printf '%s' "$MACOS_SIGNING_P12_B64" | base64 --decode > "$P12"
security import "$P12" -k "$KEYCHAIN" -P "$MACOS_SIGNING_PASSWORD" -T /usr/bin/codesign -A
rm -f "$P12"

IDENTITY="$(security find-identity -v -p codesigning "$KEYCHAIN" \
    | grep -m1 'Developer ID Application' \
    | sed -E 's/.*"(.*)"/\1/')"
if [ -z "$IDENTITY" ]; then
    echo "No 'Developer ID Application' identity in the certificate." >&2
    exit 1
fi

# Sign every Mach-O in the bundle: node runtime, pkg launcher, Chromium + helpers.
while IFS= read -r -d '' file; do
    if file -b "$file" | grep -q "Mach-O"; then
        codesign --force --timestamp --sign "$IDENTITY" "$file" \
            || echo "warn: could not sign $file" >&2
    fi
done < <(find "$APP_DIR" -type f -print0)

codesign --force --timestamp --sign "$IDENTITY" --deep "$APP_DIR/Loga3" || true

rm -f "$ZIP_PATH"
ditto -c -k --keepParent "$APP_DIR" "$ZIP_PATH"

xcrun notarytool submit "$ZIP_PATH" \
    --apple-id "$APPLE_ID" \
    --password "$APPLE_APP_SPECIFIC_PASSWORD" \
    --team-id "$APPLE_TEAM_ID" \
    --wait

xcrun stapler staple "$ZIP_PATH"

security delete-keychain "$KEYCHAIN" || true
echo "Signed + notarized: $ZIP_PATH"