import test from 'node:test'
import assert from 'node:assert/strict'
import {assembleMainSwitchChecks as assemble} from './main-switch-check-report.mjs'
const sha='a'.repeat(40),run='48120493213',attempt='2'
const signed=[{role:'head-admin',owner:false,outcome:'pass'},{role:'maker',owner:true,outcome:'pass'}]
const browserRoles=['admin','maker'].map(role=>({role,nativeAuth:true,signedRead:true,refreshPreserved:true}))
const evidence=(scope,fields)=>({validatedSha:sha,runId:run,runAttempt:attempt,scope,failures:[],...fields})
const alignmentEntry={outcome:'pass',transactionRolledBack:true,liveVerified:false}
const exact=()=>({sha,run,attempt,
 outcomes:{browser:'success',auth:'success',release:'success',alignment:'success',destroy:'success'},
 evidence:{
  browser:evidence('local-chromium-compiled-workerd-with-disposable-supabase',{bundleBooted:true,offlineChatReplayVerified:true,
   externalRequestsSent:0,unexpectedWorkerDestinations:0,roles:browserRoles}),
  auth:evidence('local-original-next-vs-generated-and-standalone-worker-auth',
   {deployedWorkerVerified:false,roles:structuredClone(signed),standalone:{roles:structuredClone(signed),godModeEnteredAndRevoked:true}}),
  release:evidence('disposable-loopback',{checks:{transactionRollback:{changedInsideTransaction:true,originalRowHashRestored:true,physicalDatabaseRestore:false,workerRollback:false}}}),
  alignment:evidence('disposable-replay-only',{liveDatabaseChanged:false,environments:{main:alignmentEntry,production:alignmentEntry}})
 }
})
test('three checks pass only as one isolated bundle; never authorize cutover',()=>{
 const r=assemble(exact())
 assert.deepEqual(Object.keys(r.checks),['offline','adminMaker','rollback'])
 assert.ok(Object.values(r.checks).every(x=>x.status==='passed'&&x.remaining))
 assert.equal(r.isolatedBundlePassed,true)
 assert.equal(r.mainCutoverAllowed,false)
 assert.equal(r.productionTouched,false)
})
test('cross-run or missing evidence cannot pass on green step status',()=>{
 for(const [key,property,value,blocked] of [
  ['browser','validatedSha','b'.repeat(40),'offline'],
  ['auth','runAttempt','1','adminMaker'],
  ['release','runId','48120493212','rollback'],
  ['alignment','scope','hosted','rollback']
 ]){
  const n=exact();n.evidence[key][property]=value
  const r=assemble(n)
  assert.equal(r.checks[blocked].status,'not-proven')
  assert.equal(r.isolatedBundlePassed,false)
 }
 const n=exact();n.evidence.auth=null
 assert.equal(assemble(n).checks.adminMaker.status,'not-proven')
})
test('privileged authority, exactly-once evidence, rollback and teardown fail independently',()=>{
 const n=exact()
 n.evidence.browser.offlineChatReplayVerified=false
 assert.equal(assemble(n).checks.offline.status,'not-proven')
 assert.equal(assemble(n).checks.adminMaker.status,'passed')
 n.evidence.auth.standalone.roles[1].owner=false
 assert.equal(assemble(n).checks.adminMaker.status,'not-proven')
 n.evidence.release.checks.transactionRollback.originalRowHashRestored=false
 assert.equal(assemble(n).checks.rollback.status,'not-proven')
 const failedCleanup=exact();failedCleanup.outcomes.destroy='failure'
 assert.equal(assemble(failedCleanup).isolatedBundlePassed,false)
 assert.throws(()=>assemble({...exact(),sha:'main'}),/UNBOUND/)
})
