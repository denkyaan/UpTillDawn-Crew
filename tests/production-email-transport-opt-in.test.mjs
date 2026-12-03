import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const deploy=readFileSync('.github/workflows/deploy-cloudflare.yml','utf8')
const ci=readFileSync('.github/workflows/ci.yml','utf8')

test('a standard production release cannot send a test email',()=>{
  assert.match(deploy,/verify_email_transport_live:\s*\n\s*description:[^\n]+\n\s*type: boolean\n\s*default: false\n\s*required: false/)
  const email=deploy.slice(deploy.indexOf('      - name: Verify login-alert email transport'),deploy.indexOf('      - name: Configure Geoapify runtime secret'))
  assert.match(email,/if: \$\{\{ inputs\.verify_email_transport_live == true \}\}/)
  assert.ok(deploy.split('https://api.resend.com/emails').length===2)
  assert.match(email,/https:\/\/api\.resend\.com\/emails/)
  assert.doesNotMatch(ci,/inputs\[verify_email_transport_live\]/)
  assert.doesNotMatch(email,/cat resend-response\.json/)
})
test('real production configuration and exact-SHA gates are still enforced',()=>{
  assert.match(deploy,/name: Validate required production secrets/)
  assert.match(deploy,/for name in [^\n]*RESEND_API_KEY/)
  assert.match(deploy,/name: Verify production administration schema before release/)
  assert.match(deploy,/name: Require successful full CI for exact release commit/)
  assert.match(deploy,/name: Prevent production rollback to an older validated commit/)
  assert.match(ci,/inputs\[release_sha\]=\$\{VALIDATED_SHA\}/)
})
