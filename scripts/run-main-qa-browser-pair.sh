#!/usr/bin/env bash
# Anonymous captures and two signed browser lanes overlap. Signed original
# document navigations share a paced permit. 30 sessions and writes follow.
set -euo pipefail
: "${GITHUB_OUTPUT:?GITHUB_OUTPUT is required}"
umask 077
export MAIN_QA_LEGACY_PACE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/upt-main-qa.XXXXXXXX")"
trap 'rm -rf -- "$MAIN_QA_LEGACY_PACE_DIR"' EXIT
login_pid=
roles_pid=
deep_pid=
terminate() {
  trap - TERM INT
  if [[ -n "$login_pid" ]]; then kill -TERM "$login_pid" 2>/dev/null || :; fi
  if [[ -n "$roles_pid" ]]; then kill -TERM "$roles_pid" 2>/dev/null || :; fi
  if [[ -n "$deep_pid" ]]; then kill -TERM "$deep_pid" 2>/dev/null || :; fi
  if [[ -n "$login_pid" ]]; then wait "$login_pid" 2>/dev/null || :; fi
  if [[ -n "$roles_pid" ]]; then wait "$roles_pid" 2>/dev/null || :; fi
  if [[ -n "$deep_pid" ]]; then wait "$deep_pid" 2>/dev/null || :; fi
  exit 130
}
trap terminate TERM INT
timeout --kill-after=5s 9m npm --prefix modern run login:visual-parity &
login_pid=$!
timeout --kill-after=5s 12m npm --prefix modern run browser:qa &
roles_pid=$!
timeout --kill-after=5s 10m npm --prefix modern run browser:deep-qa &
deep_pid=$!
login_exit=0
roles_exit=0
deep_exit=0
if wait "$login_pid"; then login_pid=; else login_exit=$?; login_pid=; fi
if wait "$roles_pid"; then roles_pid=; else roles_exit=$?; roles_pid=; fi
if wait "$deep_pid"; then deep_pid=; else deep_exit=$?; deep_pid=; fi
printf 'roles_exit=%s\ndeep_exit=%s\n' "$roles_exit" "$deep_exit" >> "$GITHUB_OUTPUT"
printf 'MAIN_QA_BROWSER_LANES login_exit=%s roles_exit=%s deep_exit=%s\n' "$login_exit" "$roles_exit" "$deep_exit"
# Workflow preserves all three independent outcomes, including absent results.
exit "$login_exit"
