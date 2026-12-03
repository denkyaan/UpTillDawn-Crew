import {INACTIVE_PREVIEW_FLAG} from '../src/api/native-preview-read-only.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {parseVersionUpload,uploadInactiveMain,verifyUploadArtifact} from '../scripts/main-standalone-upload-only.mjs'
import {sha256Bytes} from '../scripts/main-standalone-asset-evidence.mjs'
import {releaseTopology} from '../scripts/standalone-release-plan.mjs'
const t=releaseTopology()
const U=n=>String(n).repeat(8)+'-1111-4111-8111-111111111111'
const legacy=U(1),inactive=U(2),deployment=U(3),other=U(4),codeHash='a'.repeat(64),worker=Buffer.from('fixture')
const assetManifest=[['index.html',sha256Bytes('html')],['assets/app.js',sha256Bytes('js')]]
const plan={worker:t.mainExistingName,origin:t.mainOrigin,validatedSha:'e'.repeat(40),deploymentPlanOnly:true,allowCutover:false,productionTouched:false,
 legacy:{versionId:legacy,deploymentId:deployment,percentage:100,codeHash},candidate:{percentage:0,published:false,attached:false,
 bundleSha256:sha256Bytes(worker),assetsSha256:sha256Bytes(JSON.stringify(assetManifest)),assetManifest}}
function fixture({preview=false,changed=false,unsafe=false,wrongRole=false,uploadFails=false}={}){
 let uploads=0
 const fetchImpl=async(raw,input)=>{
  const url=new URL(raw)
  assert.equal(url.origin,'https://api.cloudflare.com')
  assert.equal(input.method,'GET')
  assert.equal(input.redirect,'error')
  assert.equal(input.headers.Authorization,'Bearer safe-synthetic-cloudflare-token')
  assert.match(url.pathname,/\/workers\/scripts\/uptilldawn-main\//)
  const success=result=>Response.json({success:true,result})
  const base={id:changed&&uploads?other:deployment,strategy:'percentage',versions:[{version_id:legacy,percentage:100}]}
  if(url.pathname.endsWith('/deployments'))return success({deployments:[base]})
  if(url.pathname.endsWith('/deployments/'+base.id))return success(base)
  if(url.pathname.endsWith('/subdomain'))return success({enabled:true,previews_enabled:preview})
  const id=url.pathname.split('/').at(-1)
  assert.ok([legacy,inactive].includes(id),url.pathname)
  const vars={...t.main.vars,[INACTIVE_PREVIEW_FLAG]:'true'}
  if(wrongRole)vars.UPT_MIGRATION_NATIVE_AUTH_ENABLED='false'
  const bindings=Object.entries(vars).map(([name,text])=>({name,text,type:'plain_text'}))
  if(unsafe)bindings.push({name:'MAIN_AUTH_RUNTIME',type:'service'})
  return success({id,resources:{script:{etag:id===legacy?codeHash:'c'.repeat(64),handlers:['fetch']},bindings,script_runtime:{compatibility_date:t.main.compatibility_date}}})
 }
 const run=(candidatePlan=plan)=>uploadInactiveMain({plan:candidatePlan,account:'0'.repeat(32),token:'safe-synthetic-cloudflare-token',
  runId:'42',runAttempt:'1',fetchImpl,uploadVersion:async name=>{assert.equal(name,t.mainExistingName);uploads++;if(uploadFails)throw Error('upload interrupted');return inactive}})
 return {run,uploads:()=>uploads}
}
test('uploads once with verified immutable baseline, retains zero default traffic and creates scoped receipt',async()=>{
 const x=fixture(),r=await x.run()
 assert.equal(x.uploads(),1)
 assert.equal(r.attached,false)
 assert.equal(r.candidateVersionId,inactive)
 assert.equal(r.activeDeploymentId,deployment)
 assert.equal(r.publicPreviewEnabled,false)
 assert.equal(r.trafficChanged,false)
 assert.equal(r.allowCutover,false)
 assert.equal(r.productionTouched,false)
 assert.doesNotMatch(JSON.stringify(r),/synthetic-cloudflare-token|sb_publishable|https:\/\//)
})
test('refuses production or a public preview before upload',async()=>{
 const x=fixture({preview:true})
 await assert.rejects(x.run(),/PUBLIC_PREVIEW_STATE/)
 assert.equal(x.uploads(),0)
 const wrong=fixture()
 await assert.rejects(wrong.run({...plan,worker:t.productionExistingName}),/UPLOAD_PLAN/)
 assert.equal(wrong.uploads(),0)
})
test('candidate bindings or baseline drift after upload cannot produce a receipt',async()=>{
 await assert.rejects(fixture({unsafe:true}).run(),/BOUND_TO_LEGACY_OR_STORAGE/)
 await assert.rejects(fixture({wrongRole:true}).run(),/CANDIDATE_SCOPE/)
 await assert.rejects(fixture({changed:true}).run(),/BASELINE_CHANGED/)
 await assert.rejects(fixture({uploadFails:true}).run(),/upload interrupted/)
})
test('requires exact worker bytes and complete unchanged asset map',()=>{
 verifyUploadArtifact(plan,new Map(assetManifest),worker)
 assert.throws(()=>verifyUploadArtifact(plan,new Map(assetManifest),Buffer.from('other')),/WORKER_BYTES/)
 assert.throws(()=>verifyUploadArtifact(plan,new Map([...assetManifest,['extra',sha256Bytes('x')]]),worker),/ASSET_BYTES/)
})
test('accepts one exact structured Wrangler upload record only',()=>{
 const record=JSON.stringify({type:'version-upload',worker_name:t.mainExistingName,version_id:inactive})
 assert.equal(parseVersionUpload('{"type":"session"}\n'+record,t.mainExistingName),inactive)
 assert.throws(()=>parseVersionUpload(record,t.productionExistingName),/WRANGLER_VERSION/)
 assert.throws(()=>parseVersionUpload(record+'\n'+record,t.mainExistingName),/WRANGLER_VERSION/)
})
