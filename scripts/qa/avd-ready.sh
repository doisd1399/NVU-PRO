#!/usr/bin/env bash
set -euo pipefail
# The emulator can report boot completion before PackageManager or UI automation is ready.
timeout 60 adb wait-for-device
adb shell wm size 720x1280
adb shell wm density 320
adb shell cmd connectivity airplane-mode enable
adb shell svc wifi disable
adb shell svc data disable
adb shell input keyevent 82
probe=/sdcard/nvu-qa-preflight.xml
deadline=$((SECONDS + 120))
while (( SECONDS < deadline )); do
  if [[ "$(timeout 5 adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]] &&
     timeout 8 adb shell pm path android | grep -q '^package:' &&
     timeout 8 adb shell cmd package list packages >/dev/null &&
     timeout 5 adb shell rm -f "$probe" &&
     timeout 15 adb shell uiautomator dump "$probe" &&
     timeout 5 adb shell test -s "$probe"; then
    echo "Android pronto após ${SECONDS}s"
    exit 0
  fi
  sleep 2
done
echo "O emulador não confirmou os serviços Android e a interface" >&2
exit 1
