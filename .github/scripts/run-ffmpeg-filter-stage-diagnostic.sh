#!/usr/bin/env bash
set -Eeuo pipefail
export STREAM_CONTROL_TOKEN="$(openssl rand -hex 32)"
export PORT=12159
export FFMPEG_PATH=/usr/bin/ffmpeg
export FFPROBE_PATH=/usr/bin/ffprobe
export FFMPEG_NATIVE_PRECOMPOSITION=1
export HANDOFF_TEST_USE_LAVFI_AUDIO=1
export FFMPEG_NATIVE_DISABLE_SESSION_POLLING=1
BASE_URL="http://127.0.0.1:$PORT"
LOG_FILE="${RUNNER_TEMP:-/tmp}/ffmpeg-filter-stage-diagnostic.log"
RESULT_FILE="$PWD/artifacts/ffmpeg-filter-stage-diagnostic.json"
mkdir -p artifacts
print_failure_summary() {
  echo "[FILTER DIAGNOSTIC] Relevant failure lines (truncated):"
  grep -E '\[RAWFLVTEST\]|\[FFMPEG_RENDERER_COMMAND_FAILED\]|\[FFMPEG_STARTUP_DIAGNOSTICS\]|ReferenceError:|SyntaxError:|Error:|::error::' "$LOG_FILE" 2>/dev/null | tail -n 12 | cut -c1-700 || true
}
print_result_summary() {
  if [[ -s "$RESULT_FILE" ]]; then
    jq -c '.result | {name,completed,passed,visualComparisonStatus,visualComparisonReason,independentReference:{method:.independentReference.method,file:.independentReference.file,bytes:.independentReference.bytes},pixelValidation:{directReference:{pass:.pixelComparisons.directReference.pass,meanAbsoluteChannelError:.pixelComparisons.directReference.meanAbsoluteChannelError,pixelsOver8:.pixelComparisons.directReference.pixelsOver8,pixelCount:.pixelComparisons.directReference.pixelCount},directClipping:{pass:.pixelComparisons.directClipping.pass,comparedFrames:.pixelComparisons.directClipping.comparedFrames,fieldCount:.pixelComparisons.directClipping.fieldCount},scopedMaskedClipping:{pass:.pixelComparisons.scopedMaskedClipping.pass,comparedFrames:.pixelComparisons.scopedMaskedClipping.comparedFrames,fieldCount:.pixelComparisons.scopedMaskedClipping.fieldCount}},comparison,runs:[.runs[]|{variant,status,frames,wallSeconds,ffmpegPercentOfOneCore:(.cpuQuota.ffmpegPercentOfOneCore//.cpuAtFailure.ffmpegCpuPercent),errorPresent:(.error!=null)}]}' "$RESULT_FILE" 2>/dev/null || echo "[FILTER DIAGNOSTIC] Result JSON is unavailable or invalid."
  fi
}
echo "[FILTER DIAGNOSTIC] Checking JavaScript and shell syntax before server startup."
node --check ffmpeg-native/renderer.js
node --check ffmpeg-native/diagnostics.js
node --check stream.js
bash -n "$0"
echo "[FILTER DIAGNOSTIC] Syntax checks passed."
echo "[FILTER DIAGNOSTIC] Starting the actual dashboard server; no YouTube stream will be started."
node server.js >"$LOG_FILE" 2>&1 &
SERVER_PID=$!
cleanup() {
  set +e
  if [[ -n "${SERVER_PID:-}" ]] && kill -0 "$SERVER_PID" 2>/dev/null; then
    kill -TERM "$SERVER_PID" 2>/dev/null
    for _ in $(seq 1 15); do kill -0 "$SERVER_PID" 2>/dev/null || break; sleep 1; done
    kill -KILL "$SERVER_PID" 2>/dev/null
    wait "$SERVER_PID" 2>/dev/null
  fi
}
trap cleanup EXIT
ready=0
for _ in $(seq 1 60); do
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    echo "::error::Dashboard server exited during startup."
    print_failure_summary
    exit 1
  fi
  if curl --fail --silent --show-error --max-time 5 "$BASE_URL/healthz" >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 2
done
if [[ "$ready" -ne 1 ]]; then
  echo "::error::Dashboard server did not become healthy."
  print_failure_summary
  exit 1
fi
data_ready=0
for _ in $(seq 1 30); do
  diagnostics="$(curl --fail --silent --show-error --max-time 10 "$BASE_URL/api/diagnostics" || true)"
  if [[ -n "$diagnostics" ]] && jq -e '.lucan.updated != null and .mine.updated != null' >/dev/null <<<"$diagnostics"; then
    data_ready=1
    echo "[FILTER DIAGNOSTIC] Both dashboard data snapshots are ready."
    echo "$diagnostics" | jq -c '{lucan:(.lucan|{updated,sourceErrors}),mine:(.mine|{updated,sourceErrors})}'
    break
  fi
  sleep 2
done
if [[ "$data_ready" -ne 1 ]]; then
  echo "::error::Dashboard data sources did not complete their first refresh."
  print_failure_summary
  exit 1
fi
echo "[FILTER DIAGNOSTIC] Generating an independent digit-atlas reference; comparing direct drawtext and 30-field clipping during rolling transitions."
echo "[FILTER DIAGNOSTIC] Diagnostic-only FFmpeg A/B; no YouTube publishing or production graph changes."
echo "[FILTER DIAGNOSTIC] Printing CPU, frame, decoded-pixel, and visual-validation results."
http_code="$(curl --silent --show-error --max-time 300 --user "actions:$STREAM_CONTROL_TOKEN" -o "$RESULT_FILE" -w '%{http_code}' "$BASE_URL/api/stream/raw-flv-test?odometerMaskedCompositionExperiment=1" || true)"
if [[ "$http_code" != "200" ]]; then
  echo "::error::Filter-stage diagnostic returned HTTP $http_code."
  print_result_summary
  print_failure_summary
  exit 1
fi
if ! jq -e '.ok == true and .result.name == "ffmpeg-native-odometer-scoped-clipping-comparison" and .result.completed == true and (.result.runs|length)==4' "$RESULT_FILE" >/dev/null; then
  echo "::error::The detailed production filter-stage diagnostic did not pass."
  print_result_summary
  print_failure_summary
  exit 1
fi
print_result_summary
echo "[FILTER DIAGNOSTIC] Experiment completed. Review both CPU results and output validation before any production change."
