#!/bin/bash
# Roda um script de verificação real dentro dos emuladores (sem proxy: o emulador de Functions fala com o Firestore em loopback).
# Uso: scripts/e2e/run.sh scripts/e2e/explore.mjs [timeout_s]
set -uo pipefail
cd "$(dirname "$0")/../.."
SCRIPT="${1:?script}"; LIMIT="${2:-420}"
env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy NO_PROXY=127.0.0.1,localhost no_proxy=127.0.0.1,localhost \
  timeout "$LIMIT" node --import ./scripts/guard-loopback-network.mjs ./node_modules/firebase-tools/lib/bin/firebase.js emulators:exec \
  --config firebase.e2e.json --only auth,firestore,storage,functions --project demo-nvu-v36-4-staging \
  "node --import ./scripts/guard-loopback-network.mjs $SCRIPT"
