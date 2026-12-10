import test from 'node:test'
import assert from 'node:assert/strict'
import {scopedMainStaffTrialProfile,stageScopedMainStaffTrial} from '../scripts/main-staff-trial-stage.mjs'
import {staffOnlyMainTrialDryRunProfile,writableMainReleaseProfile,verifyWritableMainBindings} from '../scripts/main-writable-release-profile.mjs'
import {sha256Bytes} from '../scripts/main-standalone-asset-evidence.mjs'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

const id=n=>'11111111-2222-4333-8444-'+String(n).padStart(12,'0')
const now=Date.parse('2026-12-10T16:00:00Z')
const scope={target:'main-standalone',origin:MAIN_ORIGIN,database:MAIN_QA_DATABASE,event:id(1),actor:id(2),
 actorRole:'staff',eventName:'UPT-QA-REGISTER-'+id(1),startsAt:new Date(now+60_000).toISOString(),
 endsAt:new Date(now+15*60_000).toISOString()}
const source={commit:'a'.repeat(40),tree:'b'.repeat(40),ref:'refs/heads/main',reviewed:true}
const bindings=v=>Object.entries(v).map(([name,text])=>({name,text,type:'plain_text'}))
const current={target:'main-standalone',percentage:100,readOnly:true,head:source.commit,
 deploymentId:id(3),versionId:id(4),scriptEtag:'c'.repeat(64),bindings:bindings(writableMainReleaseProfile().config.vars)}
const fixture={target:'main-standalone',hostedReadOnly:true,event:scope.event,actor:scope.actor,
 isolated:true,zeroReceipts:true,closed:true,ownRegisterOnly:true}
function input(){
 const {config:cfg,buildEnv}=scopedMainStaffTrialProfile(scope,{now})
 const assets=new Map([['index.html',sha256Bytes('html')],['assets/main.js',sha256Bytes('app')]])
 const assetManifest=[...assets],bundle=Buffer.from('synthetic worker only')
 return {source,scope,baseline:current,artifact:{receipt:{validatedSha:source.commit,tree:source.tree,worker:cfg.name,
  staffTrialScoped:true,dryRunOnly:true,versionUploaded:false,trafficChanged:false,
  configSha256:sha256Bytes(JSON.stringify(cfg)),buildEnvSha256:sha256Bytes(JSON.stringify(buildEnv)),assetsSha256:sha256Bytes(JSON.stringify(assetManifest)),
  workerSha256:sha256Bytes(bundle),assetManifest},assets,bundle}}
}
const harness=()=>{
 const order=[]
 return {order,ops:{mode:'isolated-upload-only',now:()=>now,readCurrent:()=>{order.push('read Main');return current},
  readClosedFixture:()=>{order.push('read closed fixture');return fixture},uploadInactive:({config,assets,bundle})=>{
   order.push('upload inactive')
   return {versionId:id(7),worker:config.name,trafficChanged:false,configSha256:sha256Bytes(JSON.stringify(config)),
    assetsSha256:sha256Bytes(JSON.stringify([...assets])),workerSha256:sha256Bytes(bundle),bindings:bindings(config.vars)}
  },publish:()=>assert.fail('never publish from this phase'),grant:()=>assert.fail('never grant from this phase')}}
}
test('exact canonical scoped pilot has real Main origin and only Staff UI',()=>{
 const base=writableMainReleaseProfile(),trial=scopedMainStaffTrialProfile(scope,{now})
 assert.equal(trial.config.name,base.config.name)
 assert.equal(trial.buildEnv.VITE_SUPABASE_URL,MAIN_QA_DATABASE)
 assert.notEqual(trial.buildEnv.VITE_SUPABASE_ANON_KEY,staffOnlyMainTrialDryRunProfile().buildEnv.VITE_SUPABASE_ANON_KEY)
 assert.equal(trial.buildEnv.VITE_STAFF_REGISTER_UI,'1')
 assert.equal(trial.buildEnv.VITE_REGISTER_CLOSEOUT_REHEARSAL,'0')
 assert.equal(trial.buildEnv.VITE_STAFF_REGISTER_REHEARSAL,'0')
 assert.equal(trial.config.vars.UPT_STAFF_REGISTER_PILOT_EXPIRES_AT,scope.endsAt)
 assert.ok(!Object.keys(trial.buildEnv).some(k=>k.includes('OPERATOR')||k.includes('TEST_EVENT')))
 assert.throws(()=>verifyWritableMainBindings({previous:current.bindings,candidate:bindings(trial.config.vars)}),/CANDIDATE_STAFF_REGISTER_PILOT/)
})
test('proves exact stage operation ordering without publishing or granting',async()=>{
 const {ops,order}=harness()
 const result=await stageScopedMainStaffTrial(input(),ops)
 assert.equal(result.stagedVersionId,id(7))
 assert.equal(result.trafficChanged,false)
 assert.equal(result.trialActivated,false)
 assert.deepEqual(order,['read Main','read closed fixture','read Main','upload inactive','read Main'])
})
test('prohibits production, wrong event/user, or expired/overlong time before reading controls',async()=>{
 for(const bad of [{target:'production-standalone'},{origin:'https://example.invalid'},{database:'other'},
  {eventName:'ordinary event'},{actorRole:'admin'},{endsAt:new Date(now+40*60_000).toISOString()},{startsAt:new Date(now-1).toISOString()}]){
  const {ops,order}=harness()
  await assert.rejects(stageScopedMainStaffTrial({...input(),scope:{...scope,...bad}},ops),/SCOPE|LEASE/)
  assert.deepEqual(order,[])
 }
})
test('rejects disposable or changed artifacts and unsafe fixture before staging',async()=>{
 const {ops,order}=harness()
 const x=input()
 await assert.rejects(stageScopedMainStaffTrial({...x,artifact:{...x.artifact,receipt:{...x.artifact.receipt,staffPilotDryRun:true}}},ops),/ARTIFACT/)
 await assert.rejects(stageScopedMainStaffTrial({...x,artifact:{...x.artifact,receipt:{...x.artifact.receipt,buildEnvSha256:'0'.repeat(64)}}},ops),/ARTIFACT/)
 await assert.rejects(stageScopedMainStaffTrial({...x,artifact:{...x.artifact,bundle:Buffer.from('changed')}},ops),/WORKER_BYTES/)
 assert.deepEqual(order,[])
 for(const change of [{actor:id(9)},{isolated:false},{closed:false},{ownRegisterOnly:false}]){
  await assert.rejects(stageScopedMainStaffTrial(x,{...ops,readClosedFixture:()=>({...fixture,...change})}),/FIXTURE/)
 }
 assert.ok(!order.includes('upload inactive'))
})
test('competing Main state and a changed staged binding fail closed',async()=>{
 const {ops,order}=harness()
 let reads=0
 await assert.rejects(stageScopedMainStaffTrial(input(),{...ops,readCurrent:()=>++reads===1?current:{...current,versionId:id(99)}}),/LIVE_DRIFT/)
 assert.ok(!order.includes('upload inactive'))
 await assert.rejects(stageScopedMainStaffTrial(input(),{...ops,uploadInactive:async args=>{
  const r=await ops.uploadInactive(args)
  const binding=r.bindings.find(x=>x.name==='UPT_STAFF_REGISTER_MAIN_TEST_OPERATOR')
  binding.text=id(99)
  return r
 }}),/STAGED_BINDINGS/)
})
