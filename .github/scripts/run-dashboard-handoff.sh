#!/usr/bin/env bash
set -euo pipefail
: "${YOUTUBE_HANDOFF_TEST_STREAM_KEY:?Missing YOUTUBE_HANDOFF_TEST_STREAM_KEY repository secret}"
: "${HANDOFF_RUNNER:?Set HANDOFF_RUNNER to A or B}"
echo "::add-mask::${YOUTUBE_HANDOFF_TEST_STREAM_KEY}"
export YOUTUBE_STREAM_KEY="$YOUTUBE_HANDOFF_TEST_STREAM_KEY"
export YOUTUBE_PROTOCOL=rtmps
export FFMPEG_PUBLISHER_MODE=github-actions
export STREAM_CONTROL_TOKEN="$(openssl rand -hex 32)"
export PORT=12159
export FFMPEG_PATH=/usr/bin/ffmpeg
export FFPROBE_PATH=/usr/bin/ffprobe
export FFMPEG_NATIVE_PRECOMPOSITION=1
unset HANDOFF_TEST_USE_LAVFI_AUDIO || true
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
if [[ ! -d music ]]; then echo "::error::Repository music/ directory is missing."; exit 1; fi
mapfile -d '' MUSIC_FILES < <(find music -maxdepth 1 -type f -iname '*.mp3' -print0 | sort -z)
if (( ${#MUSIC_FILES[@]} == 0 )); then echo "::error::No repository MP3 music tracks were found; refusing to stream silence."; exit 1; fi
echo "[HANDOFF $HANDOFF_RUNNER] Validating ${#MUSIC_FILES[@]} repository music tracks before starting the stream."
for track in "${MUSIC_FILES[@]}"; do
  codec="$(ffprobe -v error -select_streams a:0 -show_entries stream=codec_name -of default=noprint_wrappers=1:nokey=1 "$track")"
  duration="$(ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "$track")"
  if [[ -z "$codec" ]] || ! awk -v d="$duration" 'BEGIN { exit !(d+0 > 0) }'; then
    echo "::error::Music preflight failed for $track (codec=$codec duration=$duration)."
    exit 1
  fi
  echo "[HANDOFF $HANDOFF_RUNNER] MUSIC_TRACK_OK file=$(basename "$track") codec=$codec duration_seconds=$duration"
done
echo "[HANDOFF $HANDOFF_RUNNER] Music preflight passed; original repository MP3 files are preserved."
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
START_RESPONSE_FILE="$RUNNER_TEMP/dashboard-handoff-$HANDOFF_RUNNER-start-response.json"
if http_status="$(curl --silent --show-error --max-time 240 --user "actions:$STREAM_CONTROL_TOKEN" --output "$START_RESPONSE_FILE" --write-out '%{http_code}' -X POST "$BASE_URL/api/stream/start")"; then
  curl_exit=0
else
  curl_exit=$?
fi
start_response="$(cat "$START_RESPONSE_FILE" 2>/dev/null || true)"
echo "[HANDOFF $HANDOFF_RUNNER] Stream-start HTTP status: ${http_status:-unavailable}; curl exit: $curl_exit"
if [[ -n "$start_response" ]]; then
  echo "[HANDOFF $HANDOFF_RUNNER] Stream-start response body:"
  printf '%s\n' "$start_response"
else
  echo "[HANDOFF $HANDOFF_RUNNER] Stream-start response body was empty."
fi
if (( curl_exit != 0 )) || [[ ! "${http_status:-}" =~ ^2[0-9][0-9]$ ]]; then
  echo "::error::Dashboard stream-start request failed (HTTP ${http_status:-unavailable}, curl exit $curl_exit). Server log follows."
  if [[ -s "$LOG_FILE" ]]; then
    echo "[HANDOFF $HANDOFF_RUNNER] Last 200 lines of $LOG_FILE:"
    tail -n 200 "$LOG_FILE"
  else
    echo "::error::Dashboard server log is missing or empty: $LOG_FILE"
  fi
  exit 1
fi
if ! jq -e '.ok == true and .stream.active == true' >/dev/null <<<"$start_response"; then
  echo "::error::Dashboard returned HTTP success but did not confirm an active stream. Server log follows."
  printf '%s\n' "$start_response"
  if [[ -s "$LOG_FILE" ]]; then tail -n 200 "$LOG_FILE"; else echo "::error::Dashboard server log is missing or empty: $LOG_FILE"; fi
  exit 1
fi
echo "$start_response" | jq -c '{ok,stream:(.stream|{active,starting,currentStage,resolution,targetFPS,encoder,error})}'
if ! grep -F '"stage":"music-playlist-loaded"' "$LOG_FILE" >/dev/null; then
  echo "::error::The server did not confirm loading the repository music playlist."
  tail -n 100 "$LOG_FILE"
  exit 1
fi
if ! grep -F '"audio":"NCS MP3 playlist' "$LOG_FILE" >/dev/null; then
  echo "::error::The live FFmpeg process did not confirm the NCS MP3 playlist audio input."
  tail -n 100 "$LOG_FILE"
  exit 1
fi
echo "[HANDOFF $HANDOFF_RUNNER] Verified that FFmpeg started with the repository NCS MP3 playlist, not a silence source."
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
