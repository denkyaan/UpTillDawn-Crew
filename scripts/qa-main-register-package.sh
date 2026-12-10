#!/usr/bin/env bash
# No deployment or hosted databases. Standard dry-run and disposable browser
# bundles are separate; the signed test driver forces all backend calls into fixtures.
set -euo pipefail

if [[ "${BOT_SUPABASE_URL:-}" != "http://127.0.0.1:54321" ]]; then
  echo 'Register rehearsal requires the disposable loopback database target.' >&2
  exit 1
fi
cd "$(dirname "${BASH_SOURCE[0]}")/.."
git_sha="$(git rev-parse HEAD)"
if [[ "${QA_EXPECTED_PROPOSAL_SHA:-}" != "$git_sha" ]]; then
  echo 'Register rehearsal requires its exact checked-out proposal SHA.' >&2
  exit 1
fi
sandbox_dir="$(mktemp -d)"
trap 'rm -rf -- "$sandbox_dir"' EXIT
npm install --prefix "$sandbox_dir" --no-save --ignore-scripts --no-audit --no-fund @electric-sql/pglite@0.6.1 workerd@1.20261201.1
export MINIFLARE_WORKERD_PATH="$sandbox_dir/node_modules/@cloudflare/workerd-linux-64/bin/workerd"
test -x "$MINIFLARE_WORKERD_PATH"
fixture_db="$sandbox_dir/node_modules/@electric-sql/pglite/dist/index.js"

QA_VALIDATED_SHA="$git_sha" node modern/scripts/build-main-writable-release.mjs
# GitHub's default GITHUB_SHA is the PR merge ref. Bind the report to the
# proposal commit actually checked out above, keeping run ID and attempt.
UPT_DISPOSABLE_STAFF_SIGNED_HTTP=packed GITHUB_SHA="$git_sha" node scripts/qa-dormant-register-receipts.mjs "$fixture_db"
# Exercise the candidate Admin count controls without introducing a live route.
node tests/own-shift-closeout-browser.mjs
QA_VALIDATED_SHA="$git_sha" node modern/scripts/build-main-writable-release.mjs --disposable-register
export UPT_DISPOSABLE_STAFF_SIGNED_UI=1 UPT_DISPOSABLE_STAFF_PACKED_BROWSER=1 UPT_DISPOSABLE_STAFF_APP_SMOKE=1
export UPT_DISPOSABLE_STAFF_TOKEN_BROWSER=1 UPT_DISPOSABLE_STAFF_BAR_BROWSER=1 UPT_DISPOSABLE_STAFF_MERCH_BROWSER=1
export UPT_DISPOSABLE_CASH_CLOSEOUT_BROWSER=1
export UPT_DISPOSABLE_STAFF_APP_ROOT="$PWD/test-results/main-disposable-register/assets"
UPT_CASH_CLOSEOUT_SURFACE=on UPT_SALES_SCOPE_BROWSER_LOCALE=nl UPT_UI_FIXTURE_DB_ORIGIN="$BOT_SUPABASE_URL" \
 QA_OFFICE_STATIC_ROOT="$UPT_DISPOSABLE_STAFF_APP_ROOT" node modern/tests/qa-sales-filter-retry-browser.mjs
node scripts/qa-dormant-register-receipts.mjs "$fixture_db"
