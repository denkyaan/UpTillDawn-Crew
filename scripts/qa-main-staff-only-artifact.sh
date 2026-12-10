#!/usr/bin/env bash
# Exact signed app on loopback with only Staff register enabled. Never publish.
set -euo pipefail
[[ "${BOT_SUPABASE_URL:-}" == "http://127.0.0.1:54321" ]] || exit 1
cd "$(dirname "${BASH_SOURCE[0]}")/.."
git_sha="$(git rev-parse HEAD)"
[[ "${QA_EXPECTED_PROPOSAL_SHA:-}" == "$git_sha" ]] || exit 1
export QA_VALIDATED_SHA="$git_sha"
node modern/scripts/build-main-writable-release.mjs
if [[ "${UPT_QA_ORDINARY_CASHIER:-}" == 1 ]]; then
  export QA_OFFICE_STATIC_ROOT="$PWD/modern/dist"
  export UPT_DISPOSABLE_STAFF_OPERATIONAL_UI=1
else
  node modern/scripts/build-main-writable-release.mjs --staff-pilot-dry-run
  node modern/tests/qa-staff-only-pilot-artifact.mjs
  export QA_OFFICE_STATIC_ROOT="$PWD/test-results/main-staff-trial-dry-run/assets"
fi
UPT_CASH_CLOSEOUT_SURFACE=off UPT_SALES_PACKAGED_FIXTURE=1 UPT_SALES_SCOPE_BROWSER_LOCALE=nl \
 node modern/tests/qa-sales-filter-retry-browser.mjs
sandbox_dir="$(mktemp -d)"
trap 'rm -rf -- "$sandbox_dir"' EXIT
npm install --prefix "$sandbox_dir" --no-save --ignore-scripts --no-audit --no-fund @electric-sql/pglite@0.6.1
export UPT_DISPOSABLE_STAFF_SIGNED_UI=1 UPT_DISPOSABLE_STAFF_APP_SMOKE=1 UPT_DISPOSABLE_STAFF_APP_LOCALE=nl
export UPT_DISPOSABLE_STAFF_TOKEN_BROWSER=1 UPT_DISPOSABLE_STAFF_BAR_BROWSER=1 UPT_DISPOSABLE_STAFF_MERCH_BROWSER=1
export UPT_DISPOSABLE_STAFF_APP_ROOT="$QA_OFFICE_STATIC_ROOT"
node scripts/qa-dormant-register-receipts.mjs "$sandbox_dir/node_modules/@electric-sql/pglite/dist/index.js"
