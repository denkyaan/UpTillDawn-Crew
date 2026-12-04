import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
test("fast CI installs only headless Chromium; authenticated QA remains a separate opt-in job",()=>{
 const _p=readFileSync('.github/workflows/deploy-main.yml','utf8')
 const _f=readFileSync('.github/workflows/fast-change-validation.yml','utf8')
 const active=_p.split('  qa-published-standalone-main:')[1].split('  validate-trigger:')[0]
 assert.match(active,/playwright install --with-deps chromium/)
 assert.match(_p,/e2e-seven-main-bots\.mjs --standalone-readonly/)
 assert.doesNotMatch(_f.split('  phase-two-three-local-acceptance:')[0],/E2E_MAIN_QA_PASSWORD/)
})
