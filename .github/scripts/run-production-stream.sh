#!/usr/bin/env bash
set -euo pipefail
: "${YOUTUBE_STREAM_KEY:?Add the production YOUTUBE_STREAM_KEY GitHub Actions secret}"
: "${SUPABASE_URL:?Missing SUPABASE_URL secret}"
: "${SUPABASE_SERVICE_ROLE_KEY:?Missing SUPABASE_SERVICE_ROLE_KEY secret}"
: "${HANDOFF_RUNNER:?Set HANDOFF_RUNNER}"
echo "::add-mask::${YOUTUBE_STREAM_KEY}"
echo "::add-mask::${SUPABASE_SERVICE_ROLE_KEY}"
export YOUTUBE_PROTOCOL=rtmps
export FFMPEG_PUBLISHER_MODE=github-actions
export STREAM_CONTROL_TOKEN="$(openssl rand -hex 32)"
export PORT=12159 FFMPEG_PATH=/usr/bin/ffmpeg FFPROBE_PATH=/usr/bin/ffprobe
export FFMPEG_NATIVE_PRECOMPOSITION=1
FEED_SECONDS="${HANDOFF_FEED_SECONDS:-19800}"
[[ "$FEED_SECONDS" =~ ^[1-9][0-9]*$ ]] || { echo "::error::Invalid HANDOFF_FEED_SECONDS"; exit 1; }
BASE_URL="http://127.0.0.1:$PORT"
LOG_FILE="$RUNNER_TEMP/dashboard-production-$HANDOFF_RUNNER.log"
echo "[PRODUCTION $HANDOFF_RUNNER] Starting production dashboard; repository music is preserved."
node server.js >"$LOG_FILE" 2>&1 &
SERVER_PID=$!
cleanup(){ set +e; if kill -0 "$SERVER_PID" 2>/dev/null; then curl --fail --silent --show-error --max-time 45 --user "actions:$STREAM_CONTROL_TOKEN" -X POST "$BASE_URL/api/stream/stop" >/dev/null 2>&1; kill -TERM "$SERVER_PID" 2>/dev/null; for _ in $(seq 1 20); do kill -0 "$SERVER_PID" 2>/dev/null || break; sleep 1; done; kill -KILL "$SERVER_PID" 2>/dev/null; wait "$SERVER_PID" 2>/dev/null; fi; }
trap cleanup EXIT
ready=0
for _ in $(seq 1 60); do kill -0 "$SERVER_PID" 2>/dev/null || { echo "::error::Dashboard server exited."; tail -n 80 "$LOG_FILE"; exit 1; }; if curl --fail --silent --max-time 5 "$BASE_URL/healthz" >/dev/null 2>&1; then ready=1; break; fi; sleep 2; done
[[ "$ready" == 1 ]] || { echo "::error::Dashboard did not become healthy."; exit 1; }
data_ready=0
for _ in $(seq 1 45); do diagnostics="$(curl --fail --silent --max-time 10 "$BASE_URL/api/diagnostics" || true)"; if [[ -n "$diagnostics" ]] && jq -e '.lucan.updated != null and .mine.updated != null' >/dev/null <<<"$diagnostics"; then data_ready=1; break; fi; sleep 2; done
[[ "$data_ready" == 1 ]] || { echo "::error::Channel data did not initialize."; exit 1; }
echo "[PRODUCTION $HANDOFF_RUNNER] Channel data ready; checking the verified cancelled-run lease before stream startup."
RECOVERY_RESPONSE_FILE="$RUNNER_TEMP/dashboard-production-$HANDOFF_RUNNER-lease-recovery.json"
set +e
recovery_http_status="$(curl --silent --show-error --max-time 20 --request POST "$SUPABASE_URL/rest/v1/rpc/recover_stream_lease" --header "apikey: $SUPABASE_SERVICE_ROLE_KEY" --header "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" --header "Content-Type: application/json" --data '{"p_expected_owner_id":"production:3551:bf6d09fd-a63b-4fb0-86f6-a8134c719eab","p_expected_generation":28}' -o "$RECOVERY_RESPONSE_FILE" -w '%{http_code}')"
recovery_curl_status=$?
set -e
recovery_response="$(cat "$RECOVERY_RESPONSE_FILE" 2>/dev/null || true)"
if (( recovery_curl_status != 0 )) || [[ ! "$recovery_http_status" =~ ^2[0-9][0-9]$ ]] || ! jq -e '.recovered == true' >/dev/null 2>&1 <<<"$recovery_response"; then
  echo "::error::Verified stale-lease recovery did not complete; curl_exit=$recovery_curl_status http_status=${recovery_http_status:-000}."
  if [[ -n "$recovery_response" ]]; then jq -c . <<<"$recovery_response" 2>/dev/null || head -c 2000 "$RECOVERY_RESPONSE_FILE"; else echo "[PRODUCTION $HANDOFF_RUNNER] Recovery RPC returned an empty response."; fi
  echo
  echo "::error::Apply supabase/migrations/20261212030000_recover_cancelled_production_lease_generation_28.sql in Supabase SQL Editor, then retry. No active or different owner was cleared."
  exit 1
fi
if jq -e '.already_clear == true' >/dev/null 2>&1 <<<"$recovery_response"; then
  echo "[HANDOFF OWNERSHIP] RECOVERY_NOT_NEEDED verified stale owner is already clear."
else
  echo "[HANDOFF OWNERSHIP] RECOVERED verified cancelled owner production:3551:bf6d09fd-a63b-4fb0-86f6-a8134c719eab generation=28."
fi
rm -f "$RECOVERY_RESPONSE_FILE"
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
  if ! grep -E '\[HANDOFF OWNERSHIP\]|\[STREAM START\]|\[STREAM CONTROL\]' "$LOG_FILE"; then
    echo "[PRODUCTION $HANDOFF_RUNNER] No ownership/start log entries were written by the dashboard server."
  fi
  echo "[PRODUCTION $HANDOFF_RUNNER] Last 80 dashboard server log lines:"
  tail -n 80 "$LOG_FILE" || true
  exit 1
fi
rm -f "$START_RESPONSE_FILE"
echo "$start_response" | jq -c '{ok,stream:(.stream|{active,starting,currentStage,resolution,targetFPS,encoder,error})}'
jq -e '.ok == true and .stream.active == true' >/dev/null <<<"$start_response"
grep -F "[HANDOFF OWNERSHIP] ACQUIRED" "$LOG_FILE"
previous_frames=0
elapsed=0
while (( elapsed < FEED_SECONDS )); do
  interval=300; remaining=$((FEED_SECONDS-elapsed)); (( remaining < interval )) && interval=$remaining
  sleep "$interval"; elapsed=$((elapsed+interval))
  status="$(curl --fail --silent --show-error --max-time 20 --user "actions:$STREAM_CONTROL_TOKEN" "$BASE_URL/api/stream/status")"
  active="$(jq -r '.stream.active' <<<"$status")"; frames="$(jq -r '.stream.frames // 0' <<<"$status")"
  [[ "$active" == true ]] || { echo "::error::Production FFmpeg stopped unexpectedly."; tail -n 100 "$LOG_FILE"; exit 1; }
  (( frames > previous_frames )) || { echo "::error::Production FFmpeg frame counter stalled."; tail -n 100 "$LOG_FILE"; exit 1; }
  previous_frames="$frames"
  echo "[PRODUCTION $HANDOFF_RUNNER] Healthy at ${elapsed}s; frames=$frames."
done
echo "[PRODUCTION $HANDOFF_RUNNER] Feed duration reached; stopping FFmpeg cleanly."
stop_response="$(curl --fail --silent --show-error --max-time 60 --user "actions:$STREAM_CONTROL_TOKEN" -X POST "$BASE_URL/api/stream/stop")"
echo "$stop_response" | jq -c '{ok,stream:(.stream|{active,starting,currentStage,frames,error})}'
jq -e '.ok == true and .stream.active == false' >/dev/null <<<"$stop_response"
grep -F "[HANDOFF OWNERSHIP] RELEASED" "$LOG_FILE"
