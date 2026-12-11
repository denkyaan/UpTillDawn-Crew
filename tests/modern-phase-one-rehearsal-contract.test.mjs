import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
const read=path=>readFileSync(path,"utf8")
test("production-shaped build is isolated, dry-run only, and does not rebuild Main for browser smoke",()=>{
 const ci=read(".github/workflows/fast-change-validation.yml")
 const script=read("modern/scripts/production-build-rehearsal.mjs")
 assert.ok(ci.includes("npm --prefix modern run worker:production-rehearsal"))
 // The phase-1 invariant applies to ordinary fast CI, not to the distinct
 // authenticated local browser comparison job introduced in phases 2/3.
 const fast=ci.split('\n  fast:\n')[1]?.split('\n  phase-two-three-local-acceptance:\n')[0]
 const isolated=ci.split('\n  phase-two-three-local-acceptance:\n')[1]?.split('\n  release-production:\n')[0]
 assert.ok(fast&&isolated,'CI job boundaries must remain explicit')
 assert.equal((fast.match(/npm --prefix modern run build\n/g)||[]).length,1)
 assert.doesNotMatch(fast,/npm run build:next/)
 assert.equal((isolated.match(/npm --prefix modern run build\n/g)||[]).length,1)
 assert.equal((isolated.match(/npm run build:next\n/g)||[]).length,1)
 const standalone=isolated.split("Verify the built standalone Main login and signed browser on the isolated database")[1]?.split("- name:")[0]
 assert.ok(standalone,"standalone fixture must be a distinct isolated step")
 assert.match(standalone,/VITE_SUPABASE_ANON_KEY: sb_publishable_loopback_rehearsal_only/)
 assert.match(fast,/VITE_MIGRATION_ALLOW_WRITES: 'false'/)
 assert.ok(isolated.split('\n    steps:')[0].includes("github.event.pull_request.head.repo.full_name == github.repository"), 'writable test must be restricted to same-repository pull requests')
 const exactCompletion="(github.event_name == 'pull_request' && github.event.pull_request.number == 606 && github.head_ref == 'dot/main-completion-audit')"
 const writable=standalone.split('\n').find(line=>line.includes('UPT_LOCAL_WRITABLE_MAIN_QA:'))
 const mainWriteFlag=standalone.split('\n').find(line=>line.includes('VITE_MIGRATION_ALLOW_WRITES:'))
 assert.ok(writable&&mainWriteFlag)
 assert.ok(writable.includes(exactCompletion))
 assert.equal(writable.split('${{')[1].trim().replace("&& '1' || '0'", "&& 'true' || 'false'"),mainWriteFlag.split('${{')[1].trim(),
  'the verifier and disposable Worker must enable writes under exactly the same scope')
 assert.match(mainWriteFlag,/&& 'true' \|\| 'false' \}\}$/)
 assert.match(standalone,/npm exec -- vite build/)
 assert.match(standalone,/node modern\/tests\/qa-local-standalone-browser\.mjs/)
 assert.match(isolated,/github.event_name == 'pull_request' && startsWith\(github.head_ref, 'migration\/phase-2-3-'\)/)
 assert.match(isolated,/test "\$BOT_SUPABASE_URL" = "http:\/\/127\.0\.0\.1:54321"/)
 assert.doesNotMatch(isolated,/wrangler deploy|release_production/)
 assert.ok(script.includes('["deploy","--dry-run","--config",config'))
 assert.ok(script.includes('["build","--outDir",out]'))
 assert.ok(script.includes("hasQaKey"))
 assert.ok(script.includes("productionReady:false,deployed:false"))
 assert.ok(script.includes("rmSync(out,{recursive:true,force:true})"))
 assert.ok(read("modern/tests/browser-smoke.mjs").includes('route.abort("blockedbyclient")'))
 assert.equal(JSON.parse(read("modern/package.json")).scripts["worker:production-rehearsal"],"node scripts/production-build-rehearsal.mjs")
})

test("the app-wide draft receives fast CI but only the ready candidate gets disposable acceptance",()=>{
 const ci=read(".github/workflows/fast-change-validation.yml")
 assert.match(ci,/types: \[opened, synchronize, reopened, ready_for_review\]/)
 const approvedBranches="((github.head_ref == 'automation/main-cross-portal' || (github.event.pull_request.number == 580 && github.head_ref == 'automation/production-release-guard')) || github.head_ref == 'automation/production-no-live-provider-probe')"
 assert.ok(ci.includes("github.event_name == 'pull_request' && "+approvedBranches+" && github.event.pull_request.draft == true && '-draft'"))

 const acceptance=ci.split("\n  phase-two-three-local-acceptance:\n")[1]?.split("\n    steps:")[0]
 assert.ok(acceptance)
 assert.ok(acceptance.includes("github.event_name == 'pull_request' && "+approvedBranches+" && github.event.pull_request.draft == false"))
 assert.match(acceptance,/&& github\.event\.pull_request\.head\.repo\.full_name == github\.repository/)
 const fast=ci.split("\n  fast:\n")[1]?.split("\n  phase-two-three-local-acceptance:\n")[0]
 assert.match(fast,/qa-app-wide-automation\.mjs/)
 assert.doesNotMatch(fast,/github\.event\.pull_request\.draft/)
})


test("completion PR can run deep acceptance, without providers or deploy authority",()=>{
 const ci=read(".github/workflows/fast-change-validation.yml")
 const endTest=ci.split("\n  phase-two-three-local-acceptance:\n")[1]?.split("\n  release-production:\n")[0]
 const exact="(github.event_name == 'pull_request' && github.event.pull_request.number == 606 && github.head_ref == 'dot/main-completion-audit')"
 const meta=endTest.split('\n    steps:')[0]
 assert.ok(meta.split('\n').find(line=>line.includes('if:')&&line.includes(exact)&&line.includes('head.repo.full_name == github.repository')))
 assert.ok(meta.split('\n').find(line=>line.includes('UPT_LOCAL_SKIP_EXTERNAL_INTEGRATIONS:')&&line.includes(exact)&&line.includes("&& '1' || '0'")))
 const fixture=endTest.split('Check ordinary drawer and Error AI without live services')[1].split('- name:')[0]
 assert.ok(fixture.includes(exact)&&fixture.includes('127.0.0.1:54321'))
 assert.match(fixture,/UPT_DISPOSABLE_ORDINARY_DRAWER_BROWSER=1/)
 assert.match(fixture,/qa-local-error-report-browser\.mjs/)
 assert.doesNotMatch(fixture,/secrets\.|wrangler deploy|workflow_dispatch/)
})
