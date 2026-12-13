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

test('the draft PR full local bundle cannot be green with missing, stale or failed localized browser evidence',async()=>{
 const {includeExactCandidateEvidence}=await import('./main-parity-bundle-report.mjs')
 const {localizedBrowserSuites,localizedBrowserShardLocales}=await import('./localized-browser-suite.mjs')
 const report=assembleMainParityBundle({...binding,outcomes})
 const valid={version:1,scope:'disposable-localized-browser-controls',validatedSha:report.sha,compiledSha:report.sha,runId:report.run,runAttempt:report.attempt,
  suites:localizedBrowserSuites.map(({id})=>({id,status:'pass',durationMs:5,...(localizedBrowserShardLocales(id).length?
   {shards:localizedBrowserShardLocales(id).map(locale=>({locale,status:'pass',durationMs:5}))}:{})}))}
 for(const input of [{},{localizedOutcome:'failure',localized:valid},{localizedOutcome:'success',localized:{...valid,runAttempt:'90'}}]){
  const rejected=includeExactCandidateEvidence(report,{localizedRequired:true,...input})
  assert.equal(rejected.isolatedBundlePassed,false)
  assert.equal(rejected.exactCandidate.localizedBrowserControls,false)
 }
 const missingDocumentLocale=structuredClone(valid)
 missingDocumentLocale.suites.find(x=>x.id==='qa-office-document-scope-browser.mjs').shards.pop()
 assert.equal(includeExactCandidateEvidence(report,{localizedRequired:true,localizedOutcome:'success',localized:missingDocumentLocale})
  .exactCandidate.localizedBrowserControls,false)
 const green=includeExactCandidateEvidence(report,{localizedRequired:true,localizedOutcome:'success',localized:valid})
 assert.equal(green.isolatedBundlePassed,true)
 assert.equal(green.mainCutoverAllowed,false)
})

test('required packaged cashier evidence needs exact Worker proof and an explicit successful step',async()=>{
 const {includeExactCandidateEvidence}=await import('./main-parity-bundle-report.mjs')
 const report={sha:'a'.repeat(40),run:'17',attempt:'2',isolatedBundlePassed:true,hosted:{},local:{},mainCutoverAllowed:false}
 const valid={scope:'packed-main-workerd-disposable-cashier',validatedSha:report.sha,runId:report.run,runAttempt:report.attempt,
  packagedWorkerSha256:'7'.repeat(64),releaseProfileSha256:'8'.repeat(64),stations:['tokens','bar','merch'],
  disabledSwitchesVerified:true,wrongOriginAndAnonymousDenied:true,lostResponseNoReplayVerified:true,
  fixturePermissionsRestored:true,externalRequestsSent:0,versionUploaded:false}
 for(const [packedRegisterOutcome,packedRegister] of [
  ['skipped',valid],['success',null],['success',{...valid,runAttempt:'1'}],
  ['success',{...valid,stations:['tokens','bar','bar']}],['success',{...valid,disabledSwitchesVerified:false}],
 ]){
  assert.equal(includeExactCandidateEvidence(report,{packedRegisterRequired:true,packedRegisterOutcome,packedRegister}).isolatedBundlePassed,false)
 }
 const green=includeExactCandidateEvidence(report,{packedRegisterRequired:true,packedRegisterOutcome:'success',packedRegister:valid})
 assert.equal(green.isolatedBundlePassed,true)
 assert.equal(green.exactCandidate.packedRegisterWorkerd,true)
 assert.equal(green.mainCutoverAllowed,false)
})

test('localized document checks keep four independent shards without dropping a locale',async()=>{
 const {collectLocalizedBrowserSuites}=await import('./localized-browser-suite.mjs')
 const parent='qa-office-document-scope-browser.mjs'
 const executed=[]
 const results=await collectLocalizedBrowserSuites(4,suite=>{
  if(suite.parentId===parent)executed.push([suite.locale,suite.portGroup])
  return suite.parentId===parent&&suite.locale==='fr'?'timeout':'pass'
 })
 assert.deepEqual(executed.sort(),[['de','55623'],['en','55621'],['fr','55622'],['nl','55620']])
 const summary=results.find(row=>row.id===parent)
 assert.equal(summary.status,'timeout')
 assert.equal(summary.shards.length,4)
 assert.equal(summary.shards.find(row=>row.locale==='fr').status,'timeout')
})
