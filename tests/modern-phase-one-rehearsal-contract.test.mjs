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
 assert.ok(standalone.includes("UPT_LOCAL_WRITABLE_MAIN_QA: ${{ (github.head_ref == 'migration/phase-2-3-writable-main-readiness' || github.head_ref == 'migration/phase-2-3-post-cutover-main-audit' || ((github.head_ref == 'automation/main-cross-portal' || (github.event.pull_request.number == 580 && github.head_ref == 'automation/production-release-guard')) || github.head_ref == 'automation/production-no-live-provider-probe')) && '1' || '0' }}"))
 assert.ok(standalone.includes("VITE_MIGRATION_ALLOW_WRITES: ${{ (github.head_ref == 'migration/phase-2-3-writable-main-readiness' || github.head_ref == 'migration/phase-2-3-post-cutover-main-audit' || ((github.head_ref == 'automation/main-cross-portal' || (github.event.pull_request.number == 580 && github.head_ref == 'automation/production-release-guard')) || github.head_ref == 'automation/production-no-live-provider-probe')) && 'true' || 'false' }}"), 'write flag must default to false outside the disposable fixture')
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
