#!/usr/bin/env bash
set -euo pipefail
bash scripts/qa/avd-ready.sh
case "$NVU_ANDROID_MODE" in
  dev)
    node scripts/qa/run.mjs release-dev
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
