import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const workflow=readFileSync('.github/workflows/deploy-main.yml','utf8')
const sections=workflow.split(/^  (?=[a-z][a-z0-9-]+:\s*$)/m)
const qa=sections.find(v=>v.startsWith('qa-modern-main-qa:\n'))
const candidate=sections.find(v=>v.startsWith('deploy-modern-main-qa:\n'))
const trigger=sections.find(v=>v.startsWith('validate-trigger:\n'))
test('ordinary Main deploys publish candidate and smoke without replaying all full browser cases',()=>{
 assert.ok(candidate)
 const scripts=JSON.parse(readFileSync('modern/package.json','utf8')).scripts
 assert.match(scripts.check,/^tsc --noEmit -p tsconfig\.json$/)
 assert.equal(scripts.build, scripts.check + ' && vite build')
 assert.ok(!candidate.includes('npm --prefix modern run check'))
 assert.ok(candidate.includes('npm --prefix modern run rpc:contract'))
 assert.ok(candidate.includes('npm --prefix modern run api:test'))
 assert.ok(candidate.includes('npm --prefix modern run build'))
 assert.ok(candidate.includes('npm --prefix modern run budget'))
 assert.ok(candidate.includes('node modern/scripts/main-qa-live-smoke.mjs'))
 assert.ok(qa)
 assert.ok(qa.includes("needs.validate-trigger.outputs.modern_qa_eligible == 'true'"))
 assert.ok(qa.includes("needs.deploy-modern-main-qa.result == 'success'"))
 assert.ok(trigger.includes("[modern-main-full-qa]"))
 assert.ok(trigger.includes("echo 'modern_qa_eligible=false'"))
 assert.ok(trigger.includes("echo 'modern_qa_eligible=true'"))
 assert.ok(trigger.includes('modern_qa_eligible:'))
 assert.ok(trigger.includes('qa_eligible:'))
})
test('full 56/44 parity remains a strict opt-in release gate; production is untouched',()=>{
 assert.ok(qa)
 for(const script of [
  'bash scripts/run-main-qa-browser-pair.sh',
  'npm --prefix modern run sessions:qa'
 ])assert.ok(qa.includes(script),script)
 assert.ok(qa.includes('E2E_MAIN_QA_PASSWORD:'))
 assert.ok(qa.includes("VITE_MIGRATION_ALLOW_WRITES: 'false'"))
 assert.ok(candidate.includes('Main URL cutover stays BLOCKED'))
 assert.ok(trigger.includes('SOURCE_EVENT'))
 assert.ok(!qa.includes('continue-on-error: true'))
 // Five live checks plus read-only rollback capture all require the same transport guard.
 assert.equal((qa.match(/steps\.qa_transport\.outcome == 'success'/g)||[]).length,6)
 assert.match(qa,/id: rollback_target[\s\S]*?run: node scripts\/main-rollback-target\.mjs/)
 assert.match(qa,/name: main-rollback-target/)
 assert.ok(qa.includes('node modern/scripts/qa-live-verdict.mjs'))
 assert.ok(qa.includes('QA_ROLES_OUTCOME:'))
 assert.match(qa,/QA_ROLES_EXIT:.*steps\.qa_login\.outputs\.roles_exit/)
 const pair=readFileSync('scripts/run-main-qa-browser-pair.sh','utf8')
 assert.match(pair,/npm --prefix modern run login:visual-parity &/)
 assert.match(pair,/npm --prefix modern run browser:qa &/)
 assert.match(pair,/npm --prefix modern run browser:deep-qa &/)
 assert.match(qa,/QA_DEEP_EXIT:.*steps\.qa_login\.outputs\.deep_exit/)
 assert.ok(qa.includes('QA_SESSIONS_OUTCOME:'))
 assert.ok(qa.includes('QA_DEEP_OUTCOME:'))
 assert.ok(!qa.includes('|| true'))
 assert.ok(!workflow.includes('deploy-cloudflare.yml/dispatches'))
})

test('identical root validation is reused only for the exact successful Main push',()=>{
 const deploy=sections.find(v=>v.startsWith('deploy:\n'))
 const fast=readFileSync('.github/workflows/fast-change-validation.yml','utf8')
 for(const command of ['npm test','npm run typecheck']){
  assert.ok(fast.includes(command))
  assert.ok(!deploy.includes('run: '+command))
 }
 assert.ok(trigger.includes('"${SOURCE_EVENT}" == push'))
 assert.ok(trigger.includes('"${SOURCE_RESULT}" == success'))
 assert.ok(trigger.includes('"${SOURCE_BRANCH}" == main'))
 assert.ok(trigger.includes('"${SOURCE_SHA}" == "${current_sha}"'))
 assert.ok(deploy.includes('Checkout exact validated commit'))
 assert.ok(deploy.includes('Smoke test main app'))
})

test('inactive version upload runs only on exact successful tagged Main push and cannot choose traffic',()=>{
 assert.match(trigger,/commit_subject.*\[main-native-inactive-upload\]/)
 assert.match(trigger,/SOURCE_EVENT.*== push.*SOURCE_RESULT.*== success.*SOURCE_BRANCH.*== main/)
 assert.match(trigger,/SOURCE_SHA.*==.*current_sha/)
 assert.match(candidate,/Smoke test actual public[\s\S]*?name: Upload an inactive exact standalone Main version[\s\S]*?if: needs\.validate-trigger\.outputs\.modern_inactive_upload_eligible == 'true'/)
 assert.match(candidate,/node scripts\/main-rollback-target\.mjs[\s\S]*?run worker:standalone-check[\s\S]*?main-standalone-build-proof\.mjs[\s\S]*?main-standalone-upload-only\.mjs/)
 const helper=readFileSync('modern/scripts/main-standalone-upload-only.mjs','utf8')
 assert.match(helper,/'versions','upload'/)
 assert.doesNotMatch(helper,/'versions','deploy'|'triggers','deploy'|method:'(?:POST|DELETE|PUT)'/)
 assert.match(helper,/subdomain\?\.enabled===true&&subdomain\.previews_enabled===false/)
 assert.match(workflow,/group: uptilldawn-main-app/)
})
