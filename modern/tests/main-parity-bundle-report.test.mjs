import {test} from 'node:test'
import assert from 'node:assert/strict'
import {assembleMainParityBundle} from './main-parity-bundle-report.mjs'
const outcomes=Object.fromEntries(['ACTIONS','ALIGNMENT','REHEARSAL','SCREENS','AUTH_PROVIDERS','STANDALONE','DESTROY'].map(k=>['PARITY_'+k,'success']))
const binding={sha:'a'.repeat(40),run:'123',attempt:'1'}
test('the isolated bundled result cannot authorize Main, even with all seven green',()=>{
 const r=assembleMainParityBundle({...binding,outcomes})
 assert.equal(r.isolatedBundlePassed,true)
 assert.equal(r.mainCutoverAllowed,false)
 assert.equal(Object.keys(r.hosted).length,4)
})
test('unobserved, cancelled, skipped or failed checks leave the bundle red',()=>{
 for(const bad of ['failure','cancelled','skipped',undefined,'arbitrary']){
  const r=assembleMainParityBundle({...binding,outcomes:{...outcomes,PARITY_DESTROY:bad}})
  assert.equal(r.isolatedBundlePassed,false)
 }
 assert.throws(()=>assembleMainParityBundle({...binding,sha:'main',outcomes}),/MAIN_PARITY_BUNDLE_UNBOUND/)
})

test('the combined report never promotes stale evidence or allows cutover',async()=>{
 const {includeExactCandidateEvidence}=await import('./main-parity-bundle-report.mjs')
 const report={sha:'b'.repeat(40),run:'17',attempt:'1',local:{isolatedDatabaseDestroyed:'success'}}
 const scoped={validatedSha:report.sha,runId:report.run,runAttempt:report.attempt,failures:[]}
 const actions={...scoped,scope:'disposable-loopback-native-handlers-with-signed-users',
  operations:[{id:'one',outcome:'positive',persistenceVerified:true},{id:'one',outcome:'positive',persistenceVerified:true},
   {id:'two',outcome:'positive',persistenceVerified:false},{id:'three',outcome:'denied',persistenceVerified:true}]}
 assert.deepEqual(includeExactCandidateEvidence(report,{actions}).exactCandidate.positiveWrites,{verified:1,total:163})
 const stale=includeExactCandidateEvidence(report,{actions:{...actions,runAttempt:'2'}})
 assert.equal(stale.exactCandidate.positiveWrites.verified,null)
 assert.equal(stale.mainCutoverAllowed,false)
 assert.ok(stale.notEstablishedByThisRun.length>0)
})

test('the writable browser build stays private and reports no release permission',async()=>{
 const {readFileSync}=await import('node:fs')
 const local=readFileSync(new URL('./qa-local-standalone-browser.mjs',import.meta.url),'utf8')
 const workflow=readFileSync(new URL('../../.github/workflows/fast-change-validation.yml',import.meta.url),'utf8')
 assert.match(local,/assert\.equal\(process\.env\.BOT_SUPABASE_URL,db\)/)
 assert.match(local,/DISPOSABLE_WRITABLE_JOB_ONLY/)
 assert.match(local,/profile=writableTest\?.*?UPT_MIGRATION_ALLOW_WRITES:'true'/)
 assert.match(local,/unexpectedWorkerDestinations\+\+/)
 assert.match(local,/proveWritableDraftFromForm\(page,\{page,role:targetRole/)
 assert.match(local,/DRAFT_FIXTURE_MUST_BE_NEW/)
 assert.match(local,/cleanupAndVerify/)
 assert.match(workflow,/UPT_LOCAL_WRITABLE_MAIN_QA:.*migration\/phase-2-3-writable-main-readiness/)
})
