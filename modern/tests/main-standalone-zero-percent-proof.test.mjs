import test from 'node:test'
import assert from 'node:assert/strict'
import {proveMainZeroPercent} from '../scripts/main-standalone-zero-percent-proof.mjs'
import {releaseTopology} from '../scripts/standalone-release-plan.mjs'
import {INACTIVE_PREVIEW_FLAG} from '../src/api/native-preview-read-only.ts'
import {sha256Bytes} from '../scripts/main-standalone-asset-evidence.mjs'
const t=releaseTopology(),worker=t.mainExistingName
const id=n=>String(n).repeat(8)+'-1111-4111-8111-111111111111'
const prior=id(1),inactive=id(2),active=id(3),zeroId=id(4),restored=id(5),other=id(6)
const codeHash='a'.repeat(64),cloudVersionHash='b'.repeat(64),bundleSha256='c'.repeat(64),validatedSha='d'.repeat(40)
const runId='42',runAttempt='1',tag='main-zero-percent-42-1'
const observedAt='2026-12-03T01:00:00Z',now=Date.parse(observedAt)+1000
const assetManifest=[['index.html',sha256Bytes('login')],['assets/login.js',sha256Bytes('js')]]
const assetsSha256=sha256Bytes(JSON.stringify(assetManifest))
const plan={worker,origin:t.mainOrigin,validatedSha,deploymentPlanOnly:true,allowCutover:false,productionTouched:false,
 legacy:{versionId:prior,deploymentId:active,codeHash,percentage:100,observedAt},
 candidate:{percentage:0,attached:false,bundleSha256,assetsSha256,assetManifest}}
const receipt={runId,runAttempt,worker,validatedSha,bundleSha256,assetsSha256,activeDeploymentId:active,legacyVersionId:prior,
 candidateVersionId:inactive,cloudVersionHash,versionUploaded:true,attached:false,trafficChanged:false,
 publicPreviewEnabled:false,allowCutover:false}
const fixture={runId,attempt:runAttempt,scope:'private-unrouted-inert-cloudflare-worker',literalZeroPercentAccepted:true,
 legacyPercentage:100,candidatePercentage:0,privateExposureVerified:true,fixtureRemoved:true,mainAndProductionUntouched:true}
const keep=[{version_id:prior,percentage:100}],pair=[...keep,{version_id:inactive,percentage:0}]
function fake({wrongGuard=false,foreignBaseline=false,externalChange=false,ambiguousWrite=false,brokenProbe=false,normalizedWeights=false}={}){
 let state={id:foreignBaseline?other:active,strategy:'percentage',versions:keep}
 const calls=[]
 async function fetchImpl(raw,init){
  const url=new URL(raw)
  assert.equal(url.origin,'https://api.cloudflare.com')
  assert.match(url.pathname,/\/workers\/scripts\/uptilldawn-main\//)
  assert.equal(init.redirect,'error')
  const response=result=>Response.json({success:true,result})
  if(init.method==='POST'){
   assert.ok(url.pathname.endsWith('/deployments'))
   const body=JSON.parse(init.body)
   calls.push(body)
   if(calls.length===1){
    assert.deepEqual(body.versions,pair)
    assert.equal(body.annotations['workers/message'],tag)
    state={id:zeroId,...body,...(normalizedWeights?{versions:[{version_id:prior,percentage:99.99},{version_id:inactive,percentage:0.01}]}:{})}
    if(ambiguousWrite)throw Error('control plane timed out after accepted POST')
   }else{
    assert.deepEqual(body.versions,keep)
    state={id:restored,...body}
   }
   return response(state)
  }
  assert.equal(init.method,'GET')
  if(url.pathname.endsWith('/subdomain'))return response({enabled:true,previews_enabled:false})
  if(url.pathname.endsWith('/deployments'))return response({deployments:[state]})
  if(url.pathname.endsWith('/deployments/'+state.id))return response(state)
  const version=url.pathname.split('/').at(-1)
  assert.ok([prior,inactive].includes(version))
  const vars={...t.main.vars,[INACTIVE_PREVIEW_FLAG]:wrongGuard?'false':'true'}
  return response({id:version,resources:{script:{etag:version===prior?codeHash:cloudVersionHash,handlers:['fetch']},
    bindings:Object.entries(vars).map(([name,text])=>({name,text,type:'plain_text'})),script_runtime:{compatibility_date:'2026-11-19'}}})
 }
 const run=options=>proveMainZeroPercent({plan,receipt,fixture,account:'0'.repeat(32),token:'safe-synthetic-cloudflare-token',runId,runAttempt,
  now,fetchImpl,retrySleep:async()=>{},verifyMainHead:async s=>assert.equal(s,validatedSha),comparison:async()=>{
   assert.deepEqual(state.versions,pair)
   if(externalChange)state={id:other,strategy:'percentage',versions:keep}
   if(brokenProbe)throw Error('host proof failed')
   return {normalTrafficStayedOnLegacy:true,separateVersionSelected:true,allowCutover:false,productionTouched:false}
  },...options})
 return {run,calls,state:()=>state}
}
test('exact inactive candidate gets 0%, then is detached leaving old app at 100%',async()=>{
 const x=fake()
 const proof=await x.run()
 assert.equal(proof.zeroPercentChecked,true)
 assert.equal(proof.priorVersionRestored,prior)
 assert.equal(proof.detachedAtDeployment,restored)
 assert.equal(proof.mainCutoverPerformed,false)
 assert.equal(x.calls.length,2)
})
test('never writes with incorrect version policy, stale, wrong target, or missing fixture',async()=>{
 for(const [config,options,label] of [[{wrongGuard:true},{},/GUARDED_IMMUTABLE_VERSION/],[{foreignBaseline:true},{},/BASELINE_CHANGED/],
  [{},{now:now+3600000},/BASELINE_STALE/],[{},{fixture:{...fixture,literalZeroPercentAccepted:false}},/PRIVATE_FIXTURE_REQUIRED/],
  [{},{receipt:{...receipt,worker:t.productionExistingName}},/UPLOAD_RECEIPT/]]){
  const x=fake(config)
  await assert.rejects(x.run(options),label)
  assert.equal(x.calls.length,0)
 }
})
test('a failed edge probe or ambiguous write detaches only the tagged exact-owned split',async()=>{
 for(const flags of [{ambiguousWrite:true},{brokenProbe:true}]){
  const x=fake(flags)
  await assert.rejects(x.run(),/after accepted POST|host proof failed/)
  assert.equal(x.calls.length,2)
  assert.equal(x.state().id,restored)
 }
})
test('does not overwrite an external deployment even in cleanup',async()=>{
 const x=fake({externalChange:true})
 await assert.rejects(x.run(),/EXTERNAL_DEPLOYMENT_UNTOUCHED/)
 assert.equal(x.calls.length,1)
 assert.equal(x.state().id,other)
})

test('unexpected provider weight normalization fails acceptance and restores owned baseline immediately',async()=>{
 const x=fake({normalizedWeights:true})
 await assert.rejects(x.run(),/NO_EXACT_100_0_READBACK/)
 assert.equal(x.calls.length,2)
 assert.equal(x.state().id,restored)
})

test('approved signed reads run only while exact 100/0 is verified and do not weaken restoration',async()=>{
 const x=fake()
 const result=await x.run({verifySigned:async (scope)=>{
  assert.deepEqual(scope,{origin:t.mainOrigin,worker,version:inactive})
  assert.deepEqual(x.state().versions,pair)
  return {hostedSignedAccounts:7,distinctSessions:7,sourceRoleFlagsVerified:true,businessWrites:0,productionTouched:false}
 }})
 assert.equal(x.state().id,restored)
 assert.equal(result.signedProof.hostedSignedAccounts,7)
 assert.equal(result.mainCutoverPerformed,false)
})
test('a failed signed read does not leave the rehearsal attached',async()=>{
 const x=fake()
 await assert.rejects(x.run({verifySigned:async()=>{throw Error('QA read failed')}}),/QA read failed/)
 assert.equal(x.calls.length,2)
 assert.equal(x.state().id,restored)
})

test('asset propagation retries require exact owned split and eventually exact successful proof',async()=>{
 const x=fake()
 let attempts=0
 const observed=[],restoredEvents=[]
 const outcome=await x.run({comparison:async()=>{
  attempts++
  assert.deepEqual(x.state().versions,pair)
  if(attempts===1)throw Error('MAIN_CLOUD_PREVIEW_LOGIN_HTML_HASH')
  return {normalTrafficStayedOnLegacy:true,separateVersionSelected:true,allowCutover:false,productionTouched:false}
 },retrySleep:async ms=>observed.push(ms),restoredEvidence:event=>restoredEvents.push(event)})
 assert.equal(outcome.zeroPercentChecked,true)
 assert.equal(attempts,2)
 assert.deepEqual(observed,[1200])
 assert.equal(restoredEvents[0].originalRemainingAt100,true)
})
test('persistent wrong assets fail after the exact bounded retries but restore the verified baseline',async()=>{
 const x=fake()
 let attempts=0,receipt
 await assert.rejects(x.run({comparison:async()=>{attempts++;throw Error('MAIN_CLOUD_PREVIEW_LOGIN_ASSET_HASH')},
  restoredEvidence:proof=>{receipt=proof}}),/LOGIN_ASSET_HASH/)
 assert.equal(attempts,4)
 assert.equal(x.state().id,restored)
 assert.equal(receipt.restoredContentHash,codeHash)
})
