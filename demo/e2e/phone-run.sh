#!/usr/bin/env bash
# CI helper: start the demo stack, then install the built app on a virtual phone and play it (phone-loop.yaml).
set -euo pipefail
cd "$(dirname "$0")/../.."
OUT="$PWD/phone-results"; TMP="${RUNNER_TEMP:-/tmp}"; mkdir -p "$OUT"
export MAESTRO_CLI_NO_ANALYTICS=1 MAESTRO_DRIVER_STARTUP_TIMEOUT=360000 PATH="$TMP/maestro/bin:$PATH"

case "$1" in
  prepare)
    (cd demo && npm ci --no-audit --no-fund)
    (cd contracts && npm ci --no-audit --no-fund) & a=$!
    (cd backend && npm ci --no-audit --no-fund && npx prisma generate) & b=$!
    curl -fsSL -o "$TMP/maestro.zip" https://github.com/mobile-dev-inc/maestro/releases/download/cli-2.14.0/maestro.zip
    echo "8ec4d45b57d8fe1cabac5063fba93fe8badd1b0768a01918be2c192b28b96500  $TMP/maestro.zip" | shasum -a 256 -c -
    unzip -q "$TMP/maestro.zip" -d "$TMP"
    wait $a; wait $b
    (cd demo && nohup node start.mjs --no-web > "$OUT/demo.log" 2>&1 &)
    for _ in $(seq 90); do curl -fsS http://localhost:3000/demo/config >/dev/null 2>&1 && exit 0; sleep 2; done
    tail -100 "$OUT/demo.log"; exit 1 ;;
  android)
    adb shell settings put global hide_error_dialogs 1 # a slow system app must not cover the screen; ours is checked below
    adb logcat -G 8M; adb install -r app/*.apk
    code=0; (cd "$OUT" && maestro test ../demo/e2e/phone-loop.yaml --debug-output "$OUT/debug") || code=$?
    # With a dead emulator adb waits for ever.
    timeout 60 adb exec-out screencap -p > "$OUT/last-screen.png" || true
    timeout 60 adb logcat -d -b crash,main,system > "$OUT/device.log" || true
    if grep -E "ANR in com.example.aurumdemo|FATAL EXCEPTION|Process: com.example.aurumdemo" "$OUT/device.log" | grep aurumdemo; then echo "The app crashed or stalled"; code=1; fi
    exit $code ;;
  ios)
    ditto -x -k app/aurum-demo-ios-simulator.zip "$TMP/app"
    UDID=$(xcrun simctl list devices available -j | python3 -c 'import json,sys; print(next(d["udid"] for v in json.load(sys.stdin)["devices"].values() for d in v if d["name"].startswith("iPhone 16")))')
    xcrun simctl boot "$UDID"; xcrun simctl bootstatus "$UDID" -b
    xcrun simctl install "$UDID" "$TMP"/app/*.app
    code=0; (cd "$OUT" && maestro --device "$UDID" test ../demo/e2e/phone-loop.yaml --debug-output "$OUT/debug") || code=$?
    xcrun simctl io "$UDID" screenshot "$OUT/last-screen.png" || true
    xcrun simctl spawn "$UDID" log show --last 15m --style compact --predicate 'process CONTAINS "Aurum"' 2>/dev/null | tail -3000 > "$OUT/device.log" || true
    cp ~/Library/Logs/DiagnosticReports/*.ips "$OUT/" 2>/dev/null || true
    exit $code ;;
esac
