#!/usr/bin/env bash
set -euo pipefail

# The Android 36 emulator enforces a 6 GiB userdata image and checks for
# 1.2x that amount of free host disk (~7.37 GB). Reclaim build-only files
# after assembleQa, while preserving the exact APK consumed by android-device.mjs.
QA_APK="android/app/build/outputs/apk/qa/app-qa.apk"
if [[ ! -s "$QA_APK" ]]; then
  echo "::error::QA APK missing before AVD startup: $QA_APK"
  exit 1
fi

TMP_APK_DIR="${RUNNER_TEMP:-/tmp}/nvu-qa-apk"
rm -rf "$TMP_APK_DIR"
mkdir -p "$TMP_APK_DIR"
cp "$QA_APK" "$TMP_APK_DIR/app-qa.apk"

echo "Disk usage before AVD cleanup:"
df -h /
du -sh "$HOME/.gradle" android/.gradle android/build android/app/build 2>/dev/null || true

# Gradle's project outputs are rebuilt by android-release.sh after QA.
# Keep global Gradle dependency caches for the final signed release build.
rm -rf android/.gradle android/build android/app/build dist android/app/src/main/assets/public
mkdir -p "$(dirname "$QA_APK")"
cp "$TMP_APK_DIR/app-qa.apk" "$QA_APK"
rm -rf "$TMP_APK_DIR"

# These preinstalled runner payloads are unrelated to this Node/Java/Android
# project and are not used by the QA suite or the signed APK build.
for unused in \
  /usr/local/share/boost \
  /usr/share/swift \
  /usr/share/dotnet \
  /opt/hostedtoolcache/CodeQL \
  /usr/local/share/powershell; do
  if [[ -e "$unused" ]]; then
    echo "Removing unused runner payload: $unused"
    sudo rm -rf "$unused"
  fi
done

mkdir -p "${ANDROID_AVD_HOME:-$HOME/.android/avd}"
echo "Disk usage after AVD cleanup:"
df -h /
AVAILABLE_MB="$(df -Pm "${ANDROID_AVD_HOME:-$HOME/.android/avd}" | awk 'NR==2 {print $4}')"
echo "Free space for Android AVD: ${AVAILABLE_MB} MB"

# Android Emulator API 36 needs 7,372.8 MB free to create userdata.img.
# Require 8 GB to retain a safety margin and fail early with a clear reason.
if [[ "$AVAILABLE_MB" -lt 8000 ]]; then
  echo "::error::Insufficient disk space for Android AVD: ${AVAILABLE_MB} MB free; at least 8,000 MB required."
  exit 1
fi

test -s "$QA_APK"
echo "AVD_DISK_PREFLIGHT_PASS"
