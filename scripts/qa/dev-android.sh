#!/usr/bin/env bash
set -euo pipefail
adb wait-for-device
adb shell wm size 720x1280
adb shell wm density 320
adb shell cmd connectivity airplane-mode enable
adb shell svc wifi disable
adb shell svc data disable
adb shell input keyevent 82
for attempt in {1..60}; do
  if [[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]] && adb shell pm path android | grep -q '^package:'; then
    break
  fi
  sleep 2
done
test "$(adb shell getprop sys.boot_completed | tr -d '\r')" = 1
adb shell pm path android | grep -q '^package:'
case "$NVU_ANDROID_MODE" in
  dev)
    node scripts/qa/run.mjs release-dev
    npm run qa:gate
    ;;
  check)
    node scripts/qa/run.mjs dev-check
    if node scripts/qa/gate.mjs > "$RUNNER_TEMP/check-gate.log" 2>&1; then
      echo 'A validação sem assinatura não pode liberar APK' >&2
      exit 1
    fi
    grep -q QA_RELEASE_NOT_APPROVED "$RUNNER_TEMP/check-gate.log"
    ;;
  *) exit 2 ;;
esac
