#!/usr/bin/env bash
# This overlaps only anonymous, pre-rendered login captures and one signed
# browser lane. Deep SSR, 30 sessions, and writes still run separately.
set -euo pipefail
: "${GITHUB_OUTPUT:?GITHUB_OUTPUT is required}"
login_pid=
roles_pid=
terminate() {
  trap - TERM INT
  if [[ -n "$login_pid" ]]; then kill -TERM "$login_pid" 2>/dev/null || :; fi
  if [[ -n "$roles_pid" ]]; then kill -TERM "$roles_pid" 2>/dev/null || :; fi
  if [[ -n "$login_pid" ]]; then wait "$login_pid" 2>/dev/null || :; fi
  if [[ -n "$roles_pid" ]]; then wait "$roles_pid" 2>/dev/null || :; fi
  exit 130
}
trap terminate TERM INT
timeout --kill-after=5s 9m npm --prefix modern run login:visual-parity &
login_pid=$!
timeout --kill-after=5s 12m npm --prefix modern run browser:qa &
roles_pid=$!
login_exit=0
roles_exit=0
if wait "$login_pid"; then login_pid=; else login_exit=$?; login_pid=; fi
if wait "$roles_pid"; then roles_pid=; else roles_exit=$?; roles_pid=; fi
printf 'roles_exit=%s\n' "$roles_exit" >> "$GITHUB_OUTPUT"
printf 'MAIN_QA_BROWSER_PAIR login_exit=%s roles_exit=%s\n' "$login_exit" "$roles_exit"
# Workflow preserves both original stage outcomes. A nonzero role status is
# recorded as a separately failing step even when anonymous snapshots pass.
exit "$login_exit"
