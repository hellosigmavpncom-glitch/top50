#!/usr/bin/env bash
set -Eeuo pipefail
export STREAM_CONTROL_TOKEN="$(openssl rand -hex 32)"
export PORT=12159
export FFMPEG_PATH=/usr/bin/ffmpeg
export FFPROBE_PATH=/usr/bin/ffprobe
export FFMPEG_NATIVE_PRECOMPOSITION=1
export HANDOFF_TEST_USE_LAVFI_AUDIO=1
BASE_URL="http://127.0.0.1:$PORT"
LOG_FILE="${RUNNER_TEMP:-/tmp}/ffmpeg-filter-stage-diagnostic.log"
RESULT_FILE="$PWD/artifacts/ffmpeg-filter-stage-diagnostic.json"
mkdir -p music artifacts
find music -maxdepth 1 -type f -iname '*.mp3' -delete
ffmpeg -hide_banner -loglevel error -f lavfi -i "anullsrc=channel_layout=stereo:sample_rate=44100" -t 8 -c:a libmp3lame -b:a 128k -y "music/00 - Filter Diagnostic Silence.mp3"
echo "[FILTER DIAGNOSTIC] Starting the actual dashboard server; no YouTube stream will be started."
node server.js >"$LOG_FILE" 2>&1 &
SERVER_PID=$!
cleanup() {
  set +e
  if [[ -n "${LOG_TAIL_PID:-}" ]]; then kill "$LOG_TAIL_PID" 2>/dev/null || true; fi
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
    tail -n 160 "$LOG_FILE" || true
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
  tail -n 160 "$LOG_FILE" || true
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
  tail -n 160 "$LOG_FILE" || true
  exit 1
fi
echo "[FILTER DIAGNOSTIC] Running isolated production filter-stage measurements (10-second full-graph capture)."
echo "[FILTER DIAGNOSTIC] The diagnostic uses FFmpeg bench markers in separate processes; live-stream startup and YouTube publishing are not invoked."
echo "[FILTER DIAGNOSTIC] Live server diagnostics will be streamed below; each FFmpeg probe will emit a start line and a 5-second heartbeat."
tail -n 0 -F "$LOG_FILE" &
LOG_TAIL_PID=$!
http_code="$(curl --silent --show-error --max-time 1200 --user "actions:$STREAM_CONTROL_TOKEN" -o "$RESULT_FILE" -w '%{http_code}' "$BASE_URL/api/stream/raw-flv-test?detail=1&seconds=10" || true)"
if [[ "$http_code" != "200" ]]; then
  echo "::error::Filter-stage diagnostic returned HTTP $http_code."
  if [[ -s "$RESULT_FILE" ]]; then jq -c . "$RESULT_FILE" || cat "$RESULT_FILE"; fi
  tail -n 200 "$LOG_FILE" || true
  exit 1
fi
if ! jq -e '.ok == true and .result.passed == true and .result.rtmps == "DISABLED" and ([.result.stageTiming.staticWhiteOverlayOnly.status,.result.stageTiming.animatedForegroundOnly.status,.result.stageTiming.foregroundWithoutFastLayers.status,.result.stageTiming.ribbonsOnly.status,.result.stageTiming.staticDashboardOverlayOnly.status,.result.stageTiming.ribbonsPlusRemainingForeground.status,.result.stageTiming.ribbonsPlusStaticOverlay.status,.result.stageTiming.ribbonsStaticPlusRemainingForeground.status,.result.stageTiming.ribbonsStaticPlusFullForeground.status,.result.stageTiming.mainSubscriberPanelOnly.status,.result.stageTiming.gainChartOnly.status,.result.stageTiming.combinedFullGraph.status,.result.stageTiming.combinedPrecompositedFullGraph.status] | all(. == "measured"))' "$RESULT_FILE" >/dev/null; then
  echo "::error::The detailed production filter-stage diagnostic did not pass."
  jq -c . "$RESULT_FILE" || cat "$RESULT_FILE"
  tail -n 200 "$LOG_FILE" || true
  exit 1
fi
jq -c '.result | {name,passed,renderer,liveSessionRendererMode,frames,captureFPS,wallSeconds,totalMeasurementWallSeconds,filterGraph,stageTiming}' "$RESULT_FILE"
echo "[FILTER DIAGNOSTIC] Passed. Full machine-readable results saved to $RESULT_FILE."
