#!/usr/bin/env bash
# Read repository metadata only. Never infer the deployed base from a stale local tag.
set -euo pipefail

candidate="${1:-}"
dispatch_main="${2:-}"
fail() { printf '::error::Production release blocked: %s\n' "$*" >&2; exit 1; }

[[ "$candidate" =~ ^[0-9a-f]{40}$ && "$dispatch_main" =~ ^[0-9a-f]{40}$ ]] ||
  fail 'expected exact candidate and dispatch Main SHAs'
[[ "$(git rev-parse HEAD)" == "$candidate" ]] || fail 'checkout does not match candidate'
[[ "$(git rev-parse --is-shallow-repository)" == false ]] || fail 'full commit history is required'

release_ref='refs/tags/production-current'
git fetch --no-tags --force origin "$release_ref:$release_ref" ||
  fail 'could not read current production tag from origin'
deployed="$(git rev-parse --verify "$release_ref^{commit}")" || fail 'current production tag does not resolve to a commit'

git merge-base --is-ancestor "$candidate" "$dispatch_main" ||
  fail 'candidate is not part of Main at dispatch'
git merge-base --is-ancestor "$deployed" "$candidate" ||
  fail 'candidate would roll back or diverge from deployed production'
printf 'Verified ancestry: deployed=%s candidate=%s dispatch_main=%s\n' "$deployed" "$candidate" "$dispatch_main"
