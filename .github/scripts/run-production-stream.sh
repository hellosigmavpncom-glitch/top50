#!/usr/bin/env bash
set -euo pipefail
: "${YOUTUBE_STREAM_KEY:?Add the production YOUTUBE_STREAM_KEY GitHub Actions secret}"
: "${HANDOFF_RUNNER:?Set HANDOFF_RUNNER}"
echo "::add-mask::${YOUTUBE_STREAM_KEY}"
export YOUTUBE_PROTOCOL=rtmps
export FFMPEG_PUBLISHER_MODE=github-actions
export STREAM_CONTROL_TOKEN="$(openssl rand -hex 32)"
export PORT=12159 FFMPEG_PATH=/usr/bin/ffmpeg FFPROBE_PATH=/usr/bin/ffprobe
export FFMPEG_NATIVE_PRECOMPOSITION=1
FEED_SECONDS="${HANDOFF_FEED_SECONDS:-19800}"
[[ "$FEED_SECONDS" =~ ^[1-9][0-9]*$ ]] || { echo "::error::Invalid HANDOFF_FEED_SECONDS"; exit 1; }
BASE_URL="http://127.0.0.1:$PORT"
LOG_FILE="$RUNNER_TEMP/dashboard-production-$HANDOFF_RUNNER.log"
HEARTBEAT_ENDPOINT="repos/${GITHUB_REPOSITORY}/actions/variables/PRODUCTION_HEARTBEAT"
HEARTBEAT_COLLECTION="repos/${GITHUB_REPOSITORY}/actions/variables"
write_heartbeat(){
  local frames="${1:-0}" active="${2:-false}" phase="${3:-publishing}" payload
  payload="$(jq -cn --arg run_id "$GITHUB_RUN_ID" --argjson updated_at "$(date +%s)" --argjson frames "$frames" --arg active "$active" --arg phase "$phase" '{run_id:$run_id,updated_at:$updated_at,frames:$frames,active:($active=="true"),phase:$phase}')"
  for attempt in 1 2 3; do
    if gh api --method PATCH "$HEARTBEAT_ENDPOINT" -f value="$payload" >/dev/null 2>&1; then return 0; fi
    if gh api --method POST "$HEARTBEAT_COLLECTION" -f name=PRODUCTION_HEARTBEAT -f value="$payload" >/dev/null 2>&1; then return 0; fi
    echo "[PRODUCTION $HANDOFF_RUNNER] Heartbeat write attempt $attempt/3 failed."
    [[ "$attempt" == "3" ]] || sleep 3
  done
  echo "::error::Could not publish the production heartbeat; stopping this runner rather than leaving an unmonitored publisher."
  return 1
}
echo "[PRODUCTION $HANDOFF_RUNNER] Publishing startup heartbeat before launching the dashboard."
write_heartbeat 0 true starting
 echo "[PRODUCTION $HANDOFF_RUNNER] Starting production dashboard; repository music is preserved."
node server.js >"$LOG_FILE" 2>&1 &
SERVER_PID=$!
cleanup(){ set +e; if kill -0 "$SERVER_PID" 2>/dev/null; then curl --fail --silent --show-error --max-time 45 --user "actions:$STREAM_CONTROL_TOKEN" -X POST "$BASE_URL/api/stream/stop" >/dev/null 2>&1; fi; write_heartbeat "${previous_frames:-0}" false stopped >/dev/null 2>&1 || true; if kill -0 "$SERVER_PID" 2>/dev/null; then kill -TERM "$SERVER_PID" 2>/dev/null; for _ in $(seq 1 20); do kill -0 "$SERVER_PID" 2>/dev/null || break; sleep 1; done; kill -KILL "$SERVER_PID" 2>/dev/null; wait "$SERVER_PID" 2>/dev/null; fi; }
trap cleanup EXIT
ready=0
for _ in $(seq 1 60); do kill -0 "$SERVER_PID" 2>/dev/null || { echo "::error::Dashboard server exited."; tail -n 80 "$LOG_FILE"; exit 1; }; if curl --fail --silent --max-time 5 "$BASE_URL/healthz" >/dev/null 2>&1; then ready=1; break; fi; sleep 2; done
[[ "$ready" == 1 ]] || { echo "::error::Dashboard did not become healthy."; exit 1; }
write_heartbeat 0 true initializing
data_ready=0
for _ in $(seq 1 45); do diagnostics="$(curl --fail --silent --max-time 10 "$BASE_URL/api/diagnostics" || true)"; if [[ -n "$diagnostics" ]] && jq -e '.lucan.updated != null and .mine.updated != null' >/dev/null <<<"$diagnostics"; then data_ready=1; break; fi; sleep 2; done
[[ "$data_ready" == 1 ]] || { echo "::error::Channel data did not initialize."; exit 1; }
write_heartbeat 0 true connecting
echo "[PRODUCTION $HANDOFF_RUNNER] Channel data ready; GitHub Actions concurrency is the sole publisher coordinator; starting the stream."
echo "[PRODUCTION $HANDOFF_RUNNER] Starting the existing YouTube live event; repository music is preserved."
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
    if jq -e . >/dev/null 2>&1 <<<"$start_response"; then
      jq -c '{ok,error,stream:(.stream|if type == "object" then {active,starting,currentStage,resolution,targetFPS,encoder,error} else . end)}' <<<"$start_response" 2>/dev/null || head -c 2000 "$START_RESPONSE_FILE"
      echo
    else
      head -c 2000 "$START_RESPONSE_FILE"
      echo
    fi
  else
    echo "[PRODUCTION $HANDOFF_RUNNER] Start API returned an empty response body."
  fi
  echo "[PRODUCTION $HANDOFF_RUNNER] Dashboard ownership/start diagnostics:"
  if ! grep -E '\[STREAM START\]|\[STREAM CONTROL\]' "$LOG_FILE"; then
    echo "[PRODUCTION $HANDOFF_RUNNER] No ownership/start log entries were written by the dashboard server."
  fi
  echo "[PRODUCTION $HANDOFF_RUNNER] Last 80 dashboard server log lines:"
  tail -n 80 "$LOG_FILE" || true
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
  previous_frames="$frames"
  write_heartbeat "$frames" true publishing
  echo "[PRODUCTION $HANDOFF_RUNNER] Healthy at ${elapsed}s; frames=$frames; heartbeat=updated; poll_interval=${POLL_SECONDS}s."
done
echo "[PRODUCTION $HANDOFF_RUNNER] Feed duration reached; stopping FFmpeg cleanly."
stop_response="$(curl --fail --silent --show-error --max-time 60 --user "actions:$STREAM_CONTROL_TOKEN" -X POST "$BASE_URL/api/stream/stop")"
echo "$stop_response" | jq -c '{ok,stream:(.stream|{active,starting,currentStage,frames,error})}'
jq -e '.ok == true and .stream.active == false' >/dev/null <<<"$stop_response"
echo "[PRODUCTION $HANDOFF_RUNNER] FFmpeg stop confirmed; GitHub Actions owns rotation coordination."
