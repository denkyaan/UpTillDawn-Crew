import {writableMainReleaseProfile,verifyWritableMainBindings} from './main-writable-release-profile.mjs'
import {verifyUploadArtifact} from './main-standalone-upload-only.mjs'
import {sha256Bytes} from './main-standalone-asset-evidence.mjs'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

const sha=(v,n)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v)
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v)&&v!=='00000000-0000-0000-0000-000000000000'
const iso=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v
const check=(v,code)=>{if(!v)throw Error('MAIN_STAFF_TRIAL_'+code)}
const five=(v)=>Object.fromEntries(Object.entries(v).filter(([k])=>k.startsWith('UPT_STAFF_REGISTER_')))
function validateScope(s,now){
 check(s?.target==='main-standalone'&&s.origin===MAIN_ORIGIN&&s.database===MAIN_QA_DATABASE&&
  uuid(s.event)&&uuid(s.actor)&&s.event!==s.actor&&s.eventName==='UPT-QA-REGISTER-'+s.event&&s.actorRole==='staff','SCOPE')
 check(iso(s.startsAt)&&iso(s.endsAt)&&Number.isFinite(now)&&
  Date.parse(s.startsAt)>=now&&Date.parse(s.endsAt)>Date.parse(s.startsAt)&&Date.parse(s.endsAt)-now<=30*60*1000,'LEASE')
}
export function scopedMainStaffTrialProfile(scope,{now=Date.now()}={}){
 validateScope(scope,now)
 const base=writableMainReleaseProfile()
 return {config:{...base.config,vars:{...base.config.vars,
  UPT_STAFF_REGISTER_RUNTIME:'main',
  UPT_STAFF_REGISTER_HTTP_ENABLED:'true',
  UPT_STAFF_REGISTER_MAIN_TEST_EVENT:scope.event,
  UPT_STAFF_REGISTER_MAIN_TEST_OPERATOR:scope.actor,
  UPT_STAFF_REGISTER_PILOT_EXPIRES_AT:scope.endsAt,
 }},buildEnv:{...base.buildEnv,VITE_STAFF_REGISTER_UI:'1',VITE_ORDINARY_STAFF_REGISTER_UI:'0'}}
}
const sameVersion=(a,b)=>a?.target==='main-standalone'&&b?.target==='main-standalone'&&a.percentage===100&&b.percentage===100&&
 ['versionId','deploymentId','scriptEtag','head'].every(k=>a[k]===b[k])

// Only a separately protected operational runner may supply an upload-only adapter.
// This module cannot change traffic, arm the database or launch a worker on its own.
export async function stageScopedMainStaffTrial({source,scope,baseline,artifact},ops){
 check(sha(source?.commit,40)&&sha(source.tree,40)&&source.ref==='refs/heads/main'&&source.reviewed===true,'SOURCE')
 check(ops?.mode==='isolated-upload-only'&&typeof ops.uploadInactive==='function'&&typeof ops.now==='function','ADAPTER')
 source=structuredClone(source)
 scope=structuredClone(scope)
 baseline=structuredClone(baseline)
 const profile=scopedMainStaffTrialProfile(scope,{now:ops.now()})
 const receipt=structuredClone(artifact?.receipt)
 const assets=artifact?.assets instanceof Map?new Map(artifact.assets):null
 const bundle=Buffer.isBuffer(artifact?.bundle)?Buffer.from(artifact.bundle):null
 check(receipt?.staffTrialScoped===true&&receipt.staffPilotDryRun!==true&&receipt.disposableRegister!==true&&
  receipt.dryRunOnly===true&&receipt.versionUploaded===false&&receipt.trafficChanged===false&&receipt.validatedSha===source.commit&&receipt.tree===source.tree&&
  receipt.worker===profile.config.name&&receipt.configSha256===sha256Bytes(JSON.stringify(profile.config))&&
  receipt.buildEnvSha256===sha256Bytes(JSON.stringify(profile.buildEnv)),'ARTIFACT')
 verifyUploadArtifact({candidate:{assetManifest:receipt.assetManifest,assetsSha256:receipt.assetsSha256,bundleSha256:receipt.workerSha256}},assets,bundle)
 check(uuid(baseline?.versionId)&&uuid(baseline.deploymentId)&&sha(baseline.scriptEtag,64)&&baseline.head===source.commit,'BASELINE')
 const active=await ops.readCurrent()
 check(sameVersion(active,baseline)&&active.readOnly===true,'LIVE_DRIFT')
 const fixture=await ops.readClosedFixture()
 check(fixture?.target==='main-standalone'&&fixture.hostedReadOnly===true&&fixture.event===scope.event&&fixture.actor===scope.actor&&
  fixture.isolated===true&&fixture.zeroReceipts===true&&fixture.closed===true&&fixture.ownRegisterOnly===true,'FIXTURE')
 const prior=await ops.readCurrent()
 check(sameVersion(prior,active)&&prior.readOnly===true,'LIVE_DRIFT')
 validateScope(scope,ops.now())
 const staged=await ops.uploadInactive({config:profile.config,assets,bundle,expectedBaseline:{versionId:prior.versionId,deploymentId:prior.deploymentId,scriptEtag:prior.scriptEtag}})
 check(uuid(staged?.versionId)&&staged.versionId!==prior.versionId&&staged.worker===profile.config.name&&
  staged.trafficChanged===false&&staged.configSha256===receipt.configSha256&&staged.assetsSha256===receipt.assetsSha256&&staged.workerSha256===receipt.workerSha256,'STAGED')
 check(Array.isArray(staged.bindings)&&staged.bindings.every(v=>typeof v?.name==='string'),'STAGED_BINDINGS')
 const expected=five(profile.config.vars), actual=staged.bindings.filter(v=>v.name.startsWith('UPT_STAFF_REGISTER_'))
 check(actual.length===Object.keys(expected).length&&Object.entries(expected).every(([name,text])=>
  actual.filter(v=>v.name===name&&v.type==='plain_text'&&v.text===text).length===1),'STAGED_BINDINGS')
 verifyWritableMainBindings({previous:prior.bindings,candidate:staged.bindings.filter(v=>!v.name.startsWith('UPT_STAFF_REGISTER_'))})
 const after=await ops.readCurrent()
 check(sameVersion(after,prior)&&after.readOnly===true,'LIVE_DRIFT')
 return Object.freeze({target:'main-standalone',commit:source.commit,priorVersionId:prior.versionId,
  stagedVersionId:staged.versionId,trafficChanged:false,trialActivated:false,productionTouched:false})
}
