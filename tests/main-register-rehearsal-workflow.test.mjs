import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
const workflow=readFileSync('.github/workflows/fast-change-validation.yml','utf8')
const script='scripts/qa-main-register-package.sh'
const bash=readFileSync(script,'utf8')
test('optional Main cashier workflow uses an exact same-repository head and read-only Actions permissions',()=>{
 const job=workflow.slice(workflow.indexOf('  register-rehearsal:'),workflow.indexOf('  fast:'))
 assert.match(job,/github.event_name == 'pull_request'/)
 assert.match(job,/github.event.pull_request.head.repo.full_name == github.repository/)
 assert.match(job,/startsWith\(github.head_ref, 'qa\/main-register-'\)/)
 assert.match(job,/ref: \$\{\{ github.event.pull_request.head.sha \}\}/)
 assert.match(job,/persist-credentials: false/)
 assert.match(job,/permissions:\s+contents: read/)
 assert.doesNotMatch(job,/secrets\.|contents: write|actions: write/)
 assert.match(job,/bash scripts\/qa-main-register-package.sh/)
})
test('packaged cashier runs on disposable targets only and verifies the checkout before installing or building',()=>{
 const run=(target,sha)=>spawnSync('bash',[script],{encoding:'utf8',env:{...process.env,BOT_SUPABASE_URL:target,QA_EXPECTED_PROPOSAL_SHA:sha}})
 const unsafe=run('https://not-loopback.invalid','0'.repeat(40))
 const wrong=run('http://127.0.0.1:54321','0'.repeat(40))
 assert.equal(unsafe.status,1);assert.match(unsafe.stderr,/loopback database target/)
 assert.equal(wrong.status,1);assert.match(wrong.stderr,/exact checked-out proposal SHA/)
 assert.match(bash,/UPT_DISPOSABLE_STAFF_SIGNED_HTTP=packed GITHUB_SHA="\$git_sha"/)
 assert.match(bash,/--disposable-register/)
 for(const station of ["TOKEN","BAR","MERCH"])assert.ok(bash.includes("UPT_DISPOSABLE_STAFF_"+station+"_BROWSER=1"))
 assert.doesNotMatch(bash,/wrangler .*deploy|GITHUB_ACTIONS=false/)
})
