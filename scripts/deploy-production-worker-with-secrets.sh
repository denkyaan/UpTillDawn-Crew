#!/usr/bin/env bash
set +x
set -euo pipefail
umask 077

# OpenNext passes this path through to Wrangler. Use a fixed, shell-safe
# directory and keep secret values out of the command line and process output.
bundle="$(mktemp /tmp/upt-production-secrets.XXXXXXXX.json)"
trap 'rm -f -- "$bundle"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
node - "$bundle" <<'NODE'
const { writeFileSync } = require('node:fs');
const env = process.env;
const payload = Object.create(null);
for (const name of ['GEOAPIFY_API_KEY', 'RESEND_API_KEY']) {
  if (!env[name]?.trim()) {
    console.error(`Missing required Production runtime secret: ${name}`);
    process.exit(1);
  }
  payload[name] = env[name];
}
payload.SECURITY_ALERT_EMAIL = env.SECURITY_ALERT_EMAIL || 'steegmans.kyani@icloud.com';
for (const name of ['SECURITY_FROM_EMAIL', 'SELF_HEALING_GITHUB_TOKEN', 'TRANSLATION_API_URL', 'TRANSLATION_API_KEY']) {
  if (env[name]) payload[name] = env[name];
}
writeFileSync(process.argv[2], JSON.stringify(payload), { mode: 0o600 });
NODE
unset GEOAPIFY_API_KEY RESEND_API_KEY SECURITY_FROM_EMAIL SECURITY_ALERT_EMAIL \
  SELF_HEALING_GITHUB_TOKEN TRANSLATION_API_URL TRANSLATION_API_KEY
npm run deploy:cloudflare -- --secrets-file "$bundle"
