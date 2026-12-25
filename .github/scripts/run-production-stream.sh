#!/usr/bin/env bash
set -euo pipefail
: "${YOUTUBE_STREAM_KEY:?Add the production YOUTUBE_STREAM_KEY GitHub Actions secret}"
: "${HANDOFF_RUNNER:?Set HANDOFF_RUNNER}"
: "${PRODUCTION_VARIABLES_TOKEN:?Add the PRODUCTION_VARIABLES_TOKEN GitHub Actions secret}"
echo "::add-mask::${YOUTUBE_STREAM_KEY}"
export YOUTUBE_PROTOCOL=rtmps FFMPEG_PUBLISHER_MODE=github-actions
export STREAM_CONTROL_TOKEN="$(openssl rand -hex 32)"
export PORT=12159 FFMPEG_PATH=/usr/bin/ffmpeg FFPROBE_PATH=/usr/bin/ffprobe FFMPEG_NATIVE_PRECOMPOSITION=1
FEED_SECONDS="${HANDOFF_FEED_SECONDS:-19800}"
[[ "$FEED_SECONDS" =~ ^[1-9][0-9]*$ ]] || { echo "::error::Invalid HANDOFF_FEED_SECONDS"; exit 1; }
command -v setsid >/dev/null || { echo "::error::setsid is required for process-group ownership."; exit 1; }
source .github/scripts/production-process-control.sh
BASE_URL="http://127.0.0.1:$PORT"
LOG_FILE="$RUNNER_TEMP/dashboard-production-$HANDOFF_RUNNER.log"
LOG_TAIL_PID=""
HEARTBEAT_ENDPOINT="repos/${GITHUB_REPOSITORY}/actions/variables/PRODUCTION_HEARTBEAT"
HEARTBEAT_COLLECTION="repos/${GITHUB_REPOSITORY}/actions/variables"
write_heartbeat(){
  local frames="${1:-0}" active="${2:-false}" phase="${3:-publishing}" payload
  payload="$(jq -cn --arg run_id "$GITHUB_RUN_ID" --argjson updated_at "$(date +%s)" --argjson frames "$frames" --arg active "$active" --arg phase "$phase" '{run_id:$run_id,updated_at:$updated_at,frames:$frames,active:($active=="true"),phase:$phase}')"
  for attempt in 1 2 3; do
    if GH_TOKEN="$PRODUCTION_VARIABLES_TOKEN" gh api --method PATCH "$HEARTBEAT_ENDPOINT" -f value="$payload" >/dev/null 2>&1; then return 0; fi
    if GH_TOKEN="$PRODUCTION_VARIABLES_TOKEN" gh api --method POST "$HEARTBEAT_COLLECTION" -f name=PRODUCTION_HEARTBEAT -f value="$payload" >/dev/null 2>&1; then return 0; fi
    echo "[PRODUCTION $HANDOFF_RUNNER] Heartbeat write attempt $attempt/3 failed."
    [[ "$attempt" == "3" ]] || sleep 3
  done
  echo "::error::Could not publish the production heartbeat; stopping rather than leaving an unmonitored publisher."
  return 1
}
echo "[PRODUCTION $HANDOFF_RUNNER] Publishing startup heartbeat before launching the dashboard."
write_heartbeat 0 true starting
SERVER_PID=""
SHUTDOWN_SIGNAL=""
previous_frames=0
cleanup(){
  local original_status=$? cleanup_failed=0 shutdown_signal="$SHUTDOWN_SIGNAL"
  trap - EXIT INT TERM
  set +e
  if (( original_status != 0 )) && [[ -z "$shutdown_signal" ]] && grep -Eiq 'Broken pipe|IO error|Connection reset|Connection timed out|Error submitting a packet|Error muxing a packet' "$LOG_FILE" 2>/dev/null; then
    echo "::error::RTMPS transport failure detected in the publisher log; cleanup will finish before the recovery watchdog starts a replacement."
  fi
  if [[ -n "$SERVER_PID" ]] && process_group_alive "$SERVER_PID"; then
    if [[ -n "$shutdown_signal" ]]; then
      echo "[PRODUCTION $HANDOFF_RUNNER] Cancellation signal $shutdown_signal received; terminating the publisher process group immediately."
      if ! stop_process_group "$SERVER_PID" 2 2; then cleanup_failed=1; fi
    else
      echo "[PRODUCTION $HANDOFF_RUNNER] Requesting graceful stream stop."
      curl --fail --silent --show-error --max-time 60 --user "actions:$STREAM_CONTROL_TOKEN" -X POST "$BASE_URL/api/stream/stop" >/dev/null 2>&1
      stop_http_status=$?
      if (( stop_http_status != 0 )); then echo "[PRODUCTION $HANDOFF_RUNNER] Graceful stop endpoint did not confirm; process-group shutdown will enforce termination."; fi
      if ! stop_process_group "$SERVER_PID" 20 10; then cleanup_failed=1; fi
    fi
  fi
  group_alive=false
  if [[ -n "$SERVER_PID" ]]; then process_group_alive "$SERVER_PID" && group_alive=true; fi
  if [[ -n "$SERVER_PID" && "$group_alive" == false ]]; then
    wait "$SERVER_PID" 2>/dev/null
    server_wait_status=$?
    if (( server_wait_status > 128 )); then echo "[PRODUCTION $HANDOFF_RUNNER] Dashboard exited after signal (status $server_wait_status)."; fi
  fi
  server_exited=true
  if [[ -n "$SERVER_PID" ]] && kill -0 "$SERVER_PID" 2>/dev/null; then server_exited=false; fi
  confirmed="$(node .github/scripts/production-resilience.js cleanup "$server_exited" "$group_alive" 2>/dev/null)"
  if [[ "$confirmed" != "true" ]]; then
    echo "::error::Cleanup could not confirm that the dashboard and every child process, including FFmpeg, exited."
    cleanup_failed=1
  fi
  if (( cleanup_failed == 0 )); then
    if [[ -n "$shutdown_signal" ]]; then
      echo "[PRODUCTION $HANDOFF_RUNNER] Publisher process group is gone; preserving the cancellation outcome for the watchdog."
    elif ! write_heartbeat "${previous_frames:-0}" false stopped; then
      cleanup_failed=1
    fi
  fi
  if (( cleanup_failed != 0 )); then
    echo "::error::Publisher cleanup was not fully confirmed; leaving the heartbeat active for watchdog investigation."
    write_heartbeat "${previous_frames:-0}" true cleanup-failed >/dev/null 2>&1 || true
    tail -n 100 "$LOG_FILE" || true
    if [[ -n "$LOG_TAIL_PID" ]]; then kill "$LOG_TAIL_PID" 2>/dev/null || true; wait "$LOG_TAIL_PID" 2>/dev/null || true; LOG_TAIL_PID=""; fi
    exit 1
  fi
  if [[ -n "$LOG_TAIL_PID" ]]; then kill "$LOG_TAIL_PID" 2>/dev/null || true; wait "$LOG_TAIL_PID" 2>/dev/null || true; LOG_TAIL_PID=""; fi
  echo "[PRODUCTION $HANDOFF_RUNNER] Process group is gone; shutdown verification completed."
  exit "$original_status"
}
trap cleanup EXIT
install_shutdown_signal_traps
echo "[PRODUCTION $HANDOFF_RUNNER] Starting dashboard in an owned process group."
: > "$LOG_FILE"
# Stream server output directly into this existing GitHub Actions job log.
tail -n +1 -F "$LOG_FILE" &
LOG_TAIL_PID=$!
setsid node server.js >"$LOG_FILE" 2>&1 &
SERVER_PID=$!
ready=0
for _ in $(seq 1 60); do
  process_group_alive "$SERVER_PID" || { echo "::error::Dashboard server exited."; tail -n 80 "$LOG_FILE"; exit 1; }
  if curl --fail --silent --max-time 5 "$BASE_URL/healthz" >/dev/null 2>&1; then ready=1; break; fi
  sleep 2
done
[[ "$ready" == 1 ]] || { echo "::error::Dashboard did not become healthy."; exit 1; }
write_heartbeat 0 true initializing
data_ready=0
for _ in $(seq 1 45); do
  diagnostics="$(curl --fail --silent --max-time 10 "$BASE_URL/api/diagnostics" || true)"
  if [[ -n "$diagnostics" ]] && jq -e '.lucan.updated != null and .mine.updated != null' >/dev/null <<<"$diagnostics"; then data_ready=1; break; fi
  sleep 2
done
[[ "$data_ready" == 1 ]] || { echo "::error::Channel data did not initialize."; exit 1; }
write_heartbeat 0 true connecting
echo "[PRODUCTION $HANDOFF_RUNNER] Channel data ready; GitHub Actions concurrency remains the sole publisher coordinator."
START_RESPONSE_FILE="$RUNNER_TEMP/dashboard-production-$HANDOFF_RUNNER-start-response.json"
set +e
start_http_status="$(curl --silent --show-error --max-time 240 --user "actions:$STREAM_CONTROL_TOKEN" -X POST "$BASE_URL/api/stream/start" -o "$START_RESPONSE_FILE" -w '%{http_code}')"
start_curl_status=$?
set -e
start_response="$(cat "$START_RESPONSE_FILE" 2>/dev/null || true)"
if (( start_curl_status != 0 )) || [[ ! "$start_http_status" =~ ^2[0-9][0-9]$ ]]; then
  echo "::error::Production stream start failed; curl_exit=$start_curl_status http_status=${start_http_status:-000}."
  if [[ -n "$start_response" ]]; then
    echo "[PRODUCTION $HANDOFF_RUNNER] Start API response:"
    if jq -e . >/dev/null 2>&1 <<<"$start_response"; then jq -c '{ok,error,stream:(.stream|if type == "object" then {active,starting,currentStage,resolution,targetFPS,encoder,error} else . end)}' <<<"$start_response" 2>/dev/null || head -c 2000 "$START_RESPONSE_FILE"; echo; else head -c 2000 "$START_RESPONSE_FILE"; echo; fi
  else echo "[PRODUCTION $HANDOFF_RUNNER] Start API returned an empty response body."; fi
  echo "[PRODUCTION $HANDOFF_RUNNER] Last 100 dashboard server log lines:"; tail -n 100 "$LOG_FILE" || true
  exit 1
fi
rm -f "$START_RESPONSE_FILE"
echo "$start_response" | jq -c '{ok,stream:(.stream|{active,starting,currentStage,resolution,targetFPS,encoder,error})}'
jq -e '.ok == true and .stream.active == true' >/dev/null <<<"$start_response"
previous_frames=0
write_heartbeat 0 true publishing
elapsed=0
POLL_SECONDS="${HANDOFF_POLL_SECONDS:-30}"
[[ "$POLL_SECONDS" =~ ^[1-9][0-9]*$ ]] || { echo "::error::Invalid HANDOFF_POLL_SECONDS"; exit 1; }
YOUTUBE_MONITOR_CONFIGURED=0
if [[ -n "${YOUTUBE_CLIENT_ID:-}" && -n "${YOUTUBE_CLIENT_SECRET:-}" && -n "${YOUTUBE_REFRESH_TOKEN:-}" ]]; then
  [[ -n "${YOUTUBE_BROADCAST_ID:-}" ]] || { echo "::error::YouTube OAuth is configured but YOUTUBE_BROADCAST_ID repository variable is missing."; exit 1; }
  YOUTUBE_MONITOR_CONFIGURED=1
  echo "[PRODUCTION $HANDOFF_RUNNER] Authenticated YouTube ingest monitoring enabled for broadcast $YOUTUBE_BROADCAST_ID."
else
  echo "[PRODUCTION $HANDOFF_RUNNER] YouTube API OAuth secrets are not configured; only local publisher health can be verified."
fi
while (( elapsed < FEED_SECONDS )); do
  interval="$POLL_SECONDS"; remaining=$((FEED_SECONDS-elapsed)); (( remaining < interval )) && interval=$remaining
  sleep "$interval"; elapsed=$((elapsed+interval))
  status=""; status_ok=0
  for attempt in 1 2 3; do
    if status="$(curl --fail --silent --show-error --max-time 15 --user "actions:$STREAM_CONTROL_TOKEN" "$BASE_URL/api/stream/status" 2>>"$LOG_FILE")" && jq -e '.stream.active != null' >/dev/null 2>&1 <<<"$status"; then status_ok=1; break; fi
    echo "[PRODUCTION $HANDOFF_RUNNER] Status check attempt $attempt/3 failed at ${elapsed}s; retrying."
    sleep 3
  done
  if (( status_ok == 0 )); then echo "::error::Stream status endpoint failed three consecutive checks at ${elapsed}s."; tail -n 120 "$LOG_FILE"; exit 1; fi
  active="$(jq -r '.stream.active' <<<"$status")"; frames="$(jq -r '.stream.frames // 0' <<<"$status")"
  [[ "$active" == true ]] || { echo "::error::Production FFmpeg stopped unexpectedly at ${elapsed}s; frames=$frames."; tail -n 120 "$LOG_FILE"; exit 1; }
  if (( frames <= previous_frames )); then echo "::error::Production FFmpeg frame counter stalled at ${elapsed}s; previous=$previous_frames current=$frames."; tail -n 120 "$LOG_FILE"; exit 1; fi
  jq -e '.music.playing == true' >/dev/null <<<"$status" || { echo "::error::Production music playback state is not active at ${elapsed}s."; tail -n 120 "$LOG_FILE"; exit 1; }
  if (( YOUTUBE_MONITOR_CONFIGURED == 1 )); then STREAM_ELAPSED_SECONDS="$elapsed" node .github/scripts/check-youtube-live.js || { echo "::error::YouTube Live API reports unhealthy or ended ingest."; tail -n 120 "$LOG_FILE"; exit 1; }; fi
  previous_frames="$frames"
  write_heartbeat "$frames" true publishing
  echo "[PRODUCTION $HANDOFF_RUNNER] Healthy at ${elapsed}s; frames=$frames; audio=active; heartbeat=updated; poll_interval=${POLL_SECONDS}s."
done
echo "[PRODUCTION $HANDOFF_RUNNER] Feed duration reached; requesting graceful FFmpeg shutdown."
stop_response="$(curl --fail --silent --show-error --max-time 60 --user "actions:$STREAM_CONTROL_TOKEN" -X POST "$BASE_URL/api/stream/stop")"
echo "$stop_response" | jq -c '{ok,stream:(.stream|{active,starting,currentStage,frames,error})}'
jq -e '.ok == true and .stream.active == false' >/dev/null <<<"$stop_response"
echo "[PRODUCTION $HANDOFF_RUNNER] FFmpeg stop endpoint confirmed; process-group exit will be verified by cleanup."
