#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROPERTIES="$ROOT_DIR/src-tauri/gen/android/gradle/wrapper/gradle-wrapper.properties"
WRAPPER_JAR="$ROOT_DIR/src-tauri/gen/android/gradle/wrapper/gradle-wrapper.jar"
EXPECTED_VERSION="8.14.3"
EXPECTED_SHA256="7d3a4ac4de1c32b59bc6a4eb8ecb8e612ccd0cf1ae1e99f66902da64df296172"
test -f "$PROPERTIES"
test -f "$WRAPPER_JAR"
DISTRIBUTION_URL="$(sed -n 's/^distributionUrl=//p' "$PROPERTIES" | head -n 1 | sed 's/\\:/:/g')"
[[ "$DISTRIBUTION_URL" == "https://services.gradle.org/distributions/gradle-${EXPECTED_VERSION}-bin.zip" ]] || { echo "::error::Unexpected Gradle URL: $DISTRIBUTION_URL"; exit 1; }
sha256_of() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | awk '{print $1}'; else shasum -a 256 "$1" | awk '{print $1}'; fi; }
if [[ "$(sha256_of "$WRAPPER_JAR")" == "$EXPECTED_SHA256" ]]; then echo "Official Gradle Wrapper JAR verified."; exit 0; fi
TMP_JAR="$(mktemp "${TMPDIR:-/tmp}/teledrive-gradle-wrapper.XXXXXX.jar")"
trap 'rm -f "$TMP_JAR"' EXIT
curl --fail --location --show-error --retry 3 --retry-all-errors --retry-delay 2 --connect-timeout 30 --max-time 180 --output "$TMP_JAR" "https://services.gradle.org/distributions/gradle-${EXPECTED_VERSION}-wrapper.jar"
ACTUAL="$(sha256_of "$TMP_JAR")"
[[ "$ACTUAL" == "$EXPECTED_SHA256" ]] || { echo "::error::Wrapper checksum mismatch: $ACTUAL"; exit 1; }
install -m 0644 "$TMP_JAR" "$WRAPPER_JAR"
echo "Verified Gradle ${EXPECTED_VERSION} Wrapper JAR."
