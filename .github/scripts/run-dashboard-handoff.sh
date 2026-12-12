#!/usr/bin/env bash
set -euo pipefail
: "${YOUTUBE_HANDOFF_TEST_STREAM_KEY:?Missing YOUTUBE_HANDOFF_TEST_STREAM_KEY repository secret}"
: "${HANDOFF_RUNNER:?Set HANDOFF_RUNNER to A or B}"
echo "::add-mask::${YOUTUBE_HANDOFF_TEST_STREAM_KEY}"
export YOUTUBE_STREAM_KEY="$YOUTUBE_HANDOFF_TEST_STREAM_KEY"
export YOUTUBE_PROTOCOL=rtmps
export STREAM_CONTROL_TOKEN="$(openssl rand -hex 32)"
export PORT=12159
export FFMPEG_PATH=/usr/bin/ffmpeg
export FFPROBE_PATH=/usr/bin/ffprobe
export FFMPEG_NATIVE_PRECOMPOSITION=1
export HANDOFF_TEST_USE_LAVFI_AUDIO=1
FEED_SECONDS="${HANDOFF_FEED_SECONDS:-1800}"
if [[ ! "$FEED_SECONDS" =~ ^[1-9][0-9]*$ ]]; then echo "::error::HANDOFF_FEED_SECONDS must be a positive integer."; exit 1; fi
BASE_URL="http://127.0.0.1:$PORT"
LOG_FILE="$RUNNER_TEMP/dashboard-handoff-$HANDOFF_RUNNER.log"
capture_ffmpeg_diagnostics() {
  local ffmpeg_pid
  ffmpeg_pid="$(grep "NATIVE_STREAM_STARTED" "$LOG_FILE" | tail -n 1 | sed -n 's/.*"pid":\([0-9][0-9]*\).*/\1/p')"
  if [[ -n "$ffmpeg_pid" ]]; then
    echo "[HANDOFF $HANDOFF_RUNNER] FFmpeg process diagnostics for PID $ffmpeg_pid:"
    ps -o pid,ppid,stat,pcpu,pmem,etime,wchan:32,comm -p "$ffmpeg_pid" || true
    ps -L -o pid,tid,stat,pcpu,wchan:24,comm -p "$ffmpeg_pid" || true
    if [[ -r "/proc/$ffmpeg_pid/status" ]]; then grep -E "^(State|Threads|VmRSS|voluntary_ctxt_switches|nonvoluntary_ctxt_switches):" "/proc/$ffmpeg_pid/status" || true; fi
    if [[ -r "/proc/$ffmpeg_pid/wchan" ]]; then printf "wchan="; cat "/proc/$ffmpeg_pid/wchan"; fi
  else
    echo "[HANDOFF $HANDOFF_RUNNER] Could not find the FFmpeg PID in NATIVE_STREAM_STARTED logs."
  fi
  echo "[HANDOFF $HANDOFF_RUNNER] Recent failure markers:"
  grep -E "\[(NATIVE_STREAM_STARTED|FFMPEG_VIDEO_FRAMES_STALLED|NATIVE_FRAME_METRICS|FFMPEG-ODOMETER-FIELD-STAGE-BENCHMARK)\]" "$LOG_FILE" | tail -n 12 || true
}
mkdir -p music
find music -maxdepth 1 -type f -iname '*.mp3' -delete
ffmpeg -hide_banner -loglevel error -f lavfi -i "anullsrc=channel_layout=stereo:sample_rate=44100" -t 8 -c:a libmp3lame -b:a 128k -y "music/00 - Handoff Test Silence.mp3"
echo "[HANDOFF $HANDOFF_RUNNER] Starting the repository's actual Node.js + FFmpeg dashboard application."
node server.js >"$LOG_FILE" 2>&1 &
SERVER_PID=$!
cleanup() {
  set +e
  if [[ -n "${SERVER_PID:-}" ]] && kill -0 "$SERVER_PID" 2>/dev/null; then
    curl --fail --silent --show-error --max-time 20 --user "actions:$STREAM_CONTROL_TOKEN" -X POST "$BASE_URL/api/stream/stop" >/dev/null 2>&1
    kill -TERM "$SERVER_PID" 2>/dev/null
    for _ in $(seq 1 15); do
      kill -0 "$SERVER_PID" 2>/dev/null || break
      sleep 1
    done
    kill -KILL "$SERVER_PID" 2>/dev/null
    wait "$SERVER_PID" 2>/dev/null
  fi
}
trap cleanup EXIT
ready=0
for _ in $(seq 1 60); do
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    echo "::error::Dashboard server exited during startup."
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
  exit 1
fi
data_ready=0
for _ in $(seq 1 30); do
  diagnostics="$(curl --fail --silent --show-error --max-time 10 "$BASE_URL/api/diagnostics" || true)"
  if [[ -n "$diagnostics" ]] && jq -e '.lucan.updated != null and .mine.updated != null' >/dev/null <<<"$diagnostics"; then
    data_ready=1
    echo "[HANDOFF $HANDOFF_RUNNER] Both channel refresh cycles have completed."
    echo "$diagnostics" | jq -c '{lucan:(.lucan|{updated,sourceErrors}),mine:(.mine|{updated,sourceErrors})}'
    break
  fi
  sleep 2
done
if [[ "$data_ready" -ne 1 ]]; then
  echo "::error::The dashboard data sources did not complete their first refresh."
  exit 1
fi
echo "[HANDOFF $HANDOFF_RUNNER] Benchmark steps are excluded from live-stream startup."
echo "[HANDOFF $HANDOFF_RUNNER] Starting the real FFmpeg dashboard on the private YouTube test event."
start_response="$(curl --fail --silent --show-error --max-time 240 --user "actions:$STREAM_CONTROL_TOKEN" -X POST "$BASE_URL/api/stream/start")"
echo "$start_response" | jq -c '{ok,stream:(.stream|{active,starting,currentStage,resolution,targetFPS,encoder,error})}'
jq -e '.ok == true and .stream.active == true' >/dev/null <<<"$start_response"
if ! grep -F "[HANDOFF OWNERSHIP] ACQUIRED" "$LOG_FILE"; then echo "::error::The server did not emit an explicit ACQUIRED ownership event."; exit 1; fi
previous_frames=0
previous_lucan_updated="$(jq -r '.lucan.updated' <<<"$diagnostics")"
previous_mine_updated="$(jq -r '.mine.updated' <<<"$diagnostics")"
elapsed=0
check=0
while (( elapsed < FEED_SECONDS )); do
  interval=15
  remaining=$((FEED_SECONDS-elapsed))
  if (( remaining < interval )); then interval=$remaining; fi
  sleep "$interval"
  elapsed=$((elapsed+interval))
  check=$((check+1))
  status="$(curl --fail --silent --show-error --max-time 15 --user "actions:$STREAM_CONTROL_TOKEN" "$BASE_URL/api/stream/status")"
  echo "$status" | jq -c '{stream:(.stream|{active,starting,frames,fps,currentStage,error,processCpu:(.metrics.processCpu|{samples,quotaCores,ffmpegAverage:.ffmpeg.average,containerAverage:.container.average,latest:(.latest|{mode,ffmpegCpuPercent,containerCpuPercent,ffmpegThreadCount,ffmpegThreadCpuPercent})})})}'
  active="$(jq -r '.stream.active' <<<"$status")"
  frames="$(jq -r '.stream.frames // 0' <<<"$status")"
  if [[ "$active" != "true" ]]; then
    capture_ffmpeg_diagnostics
    echo "::error::The actual FFmpeg dashboard stopped before the handoff feed completed."
    exit 1
  fi
  if (( frames <= previous_frames )); then
    echo "::warning::The FFmpeg frame counter did not advance between checks (previous=$previous_frames current=$frames); capturing the live process before exiting."
    capture_ffmpeg_diagnostics
    echo "::error::The FFmpeg frame counter did not advance."
    exit 1
  fi
  previous_frames="$frames"
  data_status="$(curl --fail --silent --show-error --max-time 10 "$BASE_URL/api/diagnostics")"
  lucan_updated="$(jq -r '.lucan.updated // 0' <<<"$data_status")"
  mine_updated="$(jq -r '.mine.updated // 0' <<<"$data_status")"
  if (( lucan_updated <= previous_lucan_updated || mine_updated <= previous_mine_updated )); then
    echo "::error::The 5-second channel data refresh did not advance during the live feed."
    echo "$data_status" | jq -c '{lucan:(.lucan|{updated,sourceErrors}),mine:(.mine|{updated,sourceErrors})}'
    capture_ffmpeg_diagnostics
    exit 1
  fi
  previous_lucan_updated="$lucan_updated"
  previous_mine_updated="$mine_updated"
  echo "[HANDOFF $HANDOFF_RUNNER] Live data refresh verified for both channels at ${elapsed}s."
done
echo "[HANDOFF $HANDOFF_RUNNER] Actual dashboard feed ran continuously for ${FEED_SECONDS}s; stopping encoder cleanly at the configured test limit."
stop_response="$(curl --fail --silent --show-error --max-time 45 --user "actions:$STREAM_CONTROL_TOKEN" -X POST "$BASE_URL/api/stream/stop")"
echo "$stop_response" | jq -c '{ok,stream:(.stream|{active,starting,currentStage,frames,error})}'
jq -e '.ok == true and .stream.active == false' >/dev/null <<<"$stop_response"
if ! grep -F "[HANDOFF OWNERSHIP] RELEASED" "$LOG_FILE"; then echo "::error::The server did not emit an explicit RELEASED ownership event."; exit 1; fi
