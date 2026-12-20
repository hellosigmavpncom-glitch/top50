#!/usr/bin/env bash
set -euo pipefail
source .github/scripts/production-process-control.sh
command -v setsid >/dev/null
command -v ffmpeg >/dev/null
setsid bash -c 'ffmpeg -hide_banner -loglevel error -re -f lavfi -i anullsrc=r=44100:cl=stereo -f null - & wait' &
pgid=$!
trap 'kill -KILL -- "-$pgid" 2>/dev/null || true; wait "$pgid" 2>/dev/null || true' EXIT
ffmpeg_seen=0
for _ in $(seq 1 50); do
  if ps -eo pgid=,comm=,stat= | awk -v pgid="$pgid" '$1==pgid && $2=="ffmpeg" && $3 !~ /^Z/ { found=1 } END { exit !found }'; then ffmpeg_seen=1; break; fi
  process_group_alive "$pgid" || break
  sleep 0.1
done
[[ "$ffmpeg_seen" == 1 ]] || { echo "Test FFmpeg child failed to start."; exit 1; }
stop_process_group "$pgid" 3 || { echo "FFmpeg process group did not terminate."; exit 1; }
if ps -eo pgid=,comm=,stat= | awk -v pgid="$pgid" '$1==pgid && $2=="ffmpeg" && $3 !~ /^Z/ { found=1 } END { exit !found }'; then echo "An FFmpeg child survived process-group shutdown."; exit 1; fi
! process_group_alive "$pgid" || { echo "A child process survived process-group shutdown."; exit 1; }
node .github/scripts/production-resilience.js cleanup true false | grep -qx true
node .github/scripts/production-resilience.js cleanup true true | grep -qx false
signal_marker="$(mktemp)"
trap 'rm -f "$signal_marker"' EXIT
setsid bash -c 'source "$1"; trap '\''printf "%s" "${SHUTDOWN_SIGNAL:-unset}" > "$2"'\'' EXIT; SHUTDOWN_SIGNAL=""; install_shutdown_signal_traps; sleep 30' _ "$PWD/.github/scripts/production-process-control.sh" "$signal_marker" &
signal_pid=$!
sleep 0.2
kill -TERM -- "-$signal_pid"
signal_status=0
set +e
wait "$signal_pid"
signal_status=$?
set -e
[[ "$signal_status" == 143 ]] || { echo "SIGTERM did not produce the expected shutdown status (got $signal_status)."; exit 1; }
[[ -s "$signal_marker" ]] || { echo "SIGTERM bypassed the EXIT cleanup handler."; exit 1; }
[[ "$(cat "$signal_marker")" == "TERM" ]] || { echo "SIGTERM was not recorded by the shutdown handler."; exit 1; }
! process_group_alive "$signal_pid" || { echo "A process survived the SIGTERM test group."; exit 1; }
echo "Process-control test passed: FFmpeg child terminated and surviving child prevents stopped confirmation."
