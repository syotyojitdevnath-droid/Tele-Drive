#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")/.." && pwd)"
PROPERTIES="$ROOT_DIR/src-tauri/gen/android/gradle/wrapper/gradle-wrapper.properties"
WRAPPER_JAR="$ROOT_DIR/src-tauri/gen/android/gradle/wrapper/gradle-wrapper.jar"
EXPECTED_VERSION="8.14.3"
WRAPPER_URL="https://raw.githubusercontent.com/gradle/gradle/v\${EXPECTED_VERSION}/gradle/wrapper/gradle-wrapper.jar"
EXPECTED_SHA256="c83b3e2f57abeecb6fd1dcb89aa69b0e025c4311ba0dbf3737a12a231b16a77c"

test -f "$PROPERTIES"
RAW_URL="$(sed -n 's/^distributionUrl=//p' "$PROPERTIES" | head -n 1)"
DISTRIBUTION_URL="$(printf '%s' "$RAW_URL" | tr -d '\\')"
[[ "$DISTRIBUTION_URL" == "https://services.gradle.org/distributions/gradle-\${EXPECTED_VERSION}-bin.zip" ]] || {
  echo "::error::Unexpected Gradle distribution URL: $RAW_URL"
  exit 1
}

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | awk '{print $1}'
  else shasum -a 256 "$1" | awk '{print $1}'; fi
}

if [[ -f "$WRAPPER_JAR" ]]; then
  CURRENT_SHA256="$(sha256_of "$WRAPPER_JAR")"
  if [[ "$CURRENT_SHA256" == "$EXPECTED_SHA256" ]]; then
    echo "Gradle \${EXPECTED_VERSION} Wrapper JAR checksum verified."
    exit 0
  fi
  echo "Replacing the non-matching Wrapper JAR with the pinned Gradle source-tag binary."
fi

mkdir -p "$(dirname "$WRAPPER_JAR")"
TMP_JAR="$(mktemp "\${TMPDIR:-/tmp}/teledrive-gradle-wrapper.XXXXXX.jar")"
trap 'rm -f "$TMP_JAR"' EXIT
curl --fail --location --show-error --retry 3 --retry-all-errors --retry-delay 2 \
  --connect-timeout 30 --max-time 180 \
  --output "$TMP_JAR" "$WRAPPER_URL"
DOWNLOADED_SHA256="$(sha256_of "$TMP_JAR")"
[[ "$DOWNLOADED_SHA256" == "$EXPECTED_SHA256" ]] || {
  echo "::error::Gradle Wrapper JAR checksum mismatch."
  echo "Expected: $EXPECTED_SHA256"
  echo "Actual: $DOWNLOADED_SHA256"
  exit 1
}
install -m 0644 "$TMP_JAR" "$WRAPPER_JAR"
echo "Downloaded and verified Gradle \${EXPECTED_VERSION} Wrapper JAR."
