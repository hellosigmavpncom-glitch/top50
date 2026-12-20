#!/usr/bin/env bash
process_group_alive(){ local pgid="$1"; ps -eo pgid=,stat= | awk -v pgid="$pgid" '$1==pgid && $2 !~ /^Z/ { found=1 } END { exit !found }'; }
install_shutdown_signal_traps(){ trap 'SHUTDOWN_SIGNAL=INT; exit 130' INT; trap 'SHUTDOWN_SIGNAL=TERM; exit 143' TERM; }
stop_process_group(){
  local pgid="$1" grace="${2:-20}" kill_grace="${3:-10}"
  if ! process_group_alive "$pgid"; then return 0; fi
  kill -TERM -- "-$pgid" 2>/dev/null || true
  for _ in $(seq 1 "$grace"); do process_group_alive "$pgid" || return 0; sleep 1; done
  echo "[PROCESS CONTROL] Process group $pgid did not exit after SIGTERM; sending SIGKILL."
  kill -KILL -- "-$pgid" 2>/dev/null || true
  for _ in $(seq 1 "$kill_grace"); do process_group_alive "$pgid" || return 0; sleep 1; done
  echo "::error::Process group $pgid is still present after SIGKILL."
  return 1
}
