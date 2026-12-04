import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=f=>readFileSync(f,'utf8')

test('main publication stays separate from comprehensive browser, database and signed action acceptance',()=>{
 const deploy=read('.github/workflows/deploy-main.yml')
 const heavy=read('.github/workflows/fast-change-validation.yml').split('  phase-two-three-local-acceptance:')[1].split('  release-production:')[0]
 assert.match(deploy,/published-main-smoke\.mjs/)
 assert.match(heavy,/qa-local-release-browser\.mjs/)
 assert.match(heavy,/qa-local-native-auth-parity\.mjs/)
 assert.match(heavy,/qa-local-all-action-matrix\.mjs/)
 assert.match(heavy,/qa-local-native-phase-two\.mjs/)
 assert.match(heavy,/qa-local-release-rehearsal\.mjs/)
 assert.match(heavy,/main-parity-bundle-report\.mjs/)
 assert.match(heavy,/supabase@2\.117\.0 stop --no-backup/)
 assert.doesNotMatch(deploy,/qa-local-native-phase-two|qa-local-all-action-matrix|deploy-cloudflare\.yml\/dispatches/)
})

test('canonical publisher retains exact SHA, active prior version and rollback without any production target',()=>{
 const deploy=read('.github/workflows/deploy-main.yml')
 const publisher=read('modern/scripts/publish-main-writable-release.mjs')
 assert.match(deploy,/ref: \$\{\{ env\.QA_VALIDATED_SHA \}\}/)
 const fn=publisher.match(/function requireCurrentMain\(\)\{[\s\S]*?\n \}/)?.[0]
 assert.match(fn,/checkout===sha&&upstream===sha/)
 assert.match(publisher,/requireCurrentMain\(\)[\s\S]*?\bcontrol\('\/deployments'/)
 assert.match(publisher,/ROLLBACK_VERSION_UNCONFIRMED/)
 assert.match(publisher,/ACTIVE_VERSION_UNCONFIRMED/)
 assert.match(publisher,/workers\/scripts\/uptilldawn-main/)
 assert.doesNotMatch(publisher,/workers\/scripts\/uptilldawn-production/)
})
