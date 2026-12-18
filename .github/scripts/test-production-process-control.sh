#!/usr/bin/env bash
set -euo pipefail
source .github/scripts/production-process-control.sh
command -v setsid >/dev/null
setsid bash -c 'sleep 120 & wait' &
pgid=$!
trap 'kill -KILL -- "-$pgid" 2>/dev/null || true; wait "$pgid" 2>/dev/null || true' EXIT
for _ in $(seq 1 20); do process_group_alive "$pgid" && break; sleep 0.1; done
process_group_alive "$pgid" || { echo "Test process group failed to start."; exit 1; }
if ! stop_process_group "$pgid" 2; then echo "Process group did not terminate."; exit 1; fi
! process_group_alive "$pgid" || { echo "A child process survived process-group shutdown."; exit 1; }
node .github/scripts/production-resilience.js cleanup true false | grep -qx true
node .github/scripts/production-resilience.js cleanup true true | grep -qx false
echo "Process-control test passed: child process terminated and surviving child prevents stopped confirmation."
