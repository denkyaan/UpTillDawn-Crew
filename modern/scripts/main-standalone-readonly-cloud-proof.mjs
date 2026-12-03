import {INACTIVE_PREVIEW_FLAG} from '../src/api/native-preview-read-only.ts'
// Read-only verification of an already-existing Main 100/0 comparison.
// It never uploads a version, sets permissions, attaches a split, sends
// an authenticated app request, or changes traffic.
// https://developers.cloudflare.com/workers/versions-and-deployments/version-overrides/
import {parseMainStandaloneAssetEvidence,sha256Bytes} from './main-standalone-asset-evidence.mjs'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {releaseTopology} from './standalone-release-plan.mjs'
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const sha1=/^[a-f0-9]{40}$/i
const hash=/^[a-f0-9]{64}$/i
const check=(condition,code)=>{if(!condition)throw Error('MAIN_CLOUD_PREVIEW_'+code)}
const etag=v=>typeof v==='string'?v.replace(/^"|"$/g,'').toLowerCase():''

async function readAssetBytes(response,cap){
 check(response.body,'ASSET_BODY_REQUIRED')
 const view=response.body.getReader(),chunks=[]
 let size=0
 try{
  while(true){
   const {done,value}=await view.read()
   if(done)break
   size+=value.byteLength
   check(size<=cap,'ASSET_BODY_LIMIT')
   chunks.push(Buffer.from(value))
  }
 }finally{await view.cancel().catch(()=>{});view.releaseLock()}
 return Buffer.concat(chunks,size)
}

export async function inspectMainReadOnlyCloudComparison({plan,receipt,account,token,fetchImpl=fetch,diagnose=()=>{}}={}){
 function verifyAsset(response,bytes,expected,kind){
  const found=sha256Bytes(bytes)
  if(found===expected)return
  const age=response.headers.get('age')??'',status=response.headers.get('cf-cache-status')??''
  const value=kind==='LOGIN_HTML'?new TextDecoder().decode(bytes):''
  diagnose({kind,expected,found,bytes:bytes.length,status:response.status,edgeAge:/^\d{1,9}$/.test(age)?Number(age):null,
   cacheStatus:/^[A-Z_]{1,24}$/.test(status)?status:null,
   candidateShell:value.includes('id="root"'),legacyShell:value.includes('/_next/')})
  throw Error('MAIN_CLOUD_PREVIEW_'+kind+'_HASH')
 }
 const topology=releaseTopology(),worker=topology.mainExistingName,origin=topology.mainOrigin
 check(plan?.worker===worker&&plan.origin===origin&&plan.deploymentPlanOnly===true&&
  plan.allowCutover===false&&plan.productionTouched===false&&sha1.test(plan.validatedSha??'')&&
  plan.legacy?.percentage===100&&uuid.test(plan.legacy.versionId??'')&&hash.test(plan.legacy.codeHash??'')&&
  plan.candidate?.percentage===0&&hash.test(plan.candidate.bundleSha256??'')&&hash.test(plan.candidate.assetsSha256??''),'PLAN')
 const files=parseMainStandaloneAssetEvidence(plan.candidate.assetManifest,plan.candidate.assetsSha256)
 check(files,'ASSET_MANIFEST')
 check(receipt?.worker===worker&&receipt.validatedSha===plan.validatedSha&&
  receipt.bundleSha256===plan.candidate.bundleSha256&&receipt.assetsSha256===plan.candidate.assetsSha256&&
  uuid.test(receipt.candidateVersionId??'')&&receipt.candidateVersionId!==plan.legacy.versionId&&
  hash.test(receipt.cloudVersionHash??''),'UPLOAD_RECEIPT')
 check(/^[a-f0-9]{32}$/i.test(account??'')&&typeof token==='string'&&token.length>15&&!/[\s\x00-\x1f\x7f]/.test(token),'READ_CREDENTIALS')
 const endpoint='https://api.cloudflare.com/client/v4/accounts/'+account+'/workers/scripts/'+worker
 async function getMeta(path){
  const res=await fetchImpl(endpoint+path,{method:'GET',redirect:'error',signal:AbortSignal.timeout(8000),
   headers:{Authorization:'Bearer '+token,Accept:'application/json'}})
  check(res.ok,'CONTROL_PLANE_HTTP_'+res.status)
  const data=await res.json()
  check(data?.success===true,'CONTROL_PLANE_RESPONSE')
  return data.result
 }
 const id=receipt.candidateVersionId,legacy=plan.legacy.versionId
 async function split(){
  const current=(await getMeta('/deployments'))?.deployments?.[0]
  check(uuid.test(current?.id??'')&&current.strategy==='percentage'&&
   Array.isArray(current.versions)&&current.versions.length===2&&
   current.versions.some(v=>v.version_id===legacy&&v.percentage===100)&&
   current.versions.some(v=>v.version_id===id&&v.percentage===0),'NOT_SAFE_100_0_SPLIT')
  return current.id
 }
 // No edge request if the already existing split is absent or not safe.
 const before=await split()
 const [old,preview]=await Promise.all([getMeta('/versions/'+legacy),getMeta('/versions/'+id)])
 check(old?.id===legacy&&etag(old.resources?.script?.etag)===plan.legacy.codeHash.toLowerCase(),'BASE_VERSION_DRIFT')
 check(preview?.id===id&&etag(preview.resources?.script?.etag)===receipt.cloudVersionHash.toLowerCase(),'PREVIEW_VERSION_DRIFT')
 const bindings=preview.resources?.bindings
 check(Array.isArray(bindings)&&bindings.every(x=>typeof x?.name==='string')&&
  new Set(bindings.map(e=>e.name)).size===bindings.length,'PREVIEW_BINDING_INVENTORY')
 check(!bindings.some(x=>x.type==='service'||['MAIN_AUTH','MAIN_AUTH_RUNTIME'].includes(x.name)),'LEGACY_SERVICE_BINDING')
 const fixed={SUPABASE_URL:topology.main.vars.SUPABASE_URL,UPT_MIGRATION_RUNTIME_TARGET:'main-standalone',
  UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true',UPT_MIGRATION_ALLOW_WRITES:'false',[INACTIVE_PREVIEW_FLAG]:'true',
  UPT_MIGRATION_OAUTH_ENABLED:'false',UPT_MIGRATION_SCANNING_ENABLED:'false',UPT_MIGRATION_EMAIL_CALLBACK_READY:'false'}
 check(Object.entries(fixed).every(([name,text])=>bindings.some(b=>b.name===name&&b.type==='plain_text'&&b.text===text)),
  'PREVIEW_BINDINGS_NOT_READ_ONLY')
 const override={'Cloudflare-Workers-Version-Overrides':worker+'="'+id+'"'}
 const get=(path,chosen=false)=>fetchImpl(origin+path,{method:'GET',redirect:'error',cache:'no-store',
  signal:AbortSignal.timeout(8000),headers:chosen?{...override,'Cache-Control':'no-cache, no-store, max-age=0'}:{}})
 // Control-plane credentials are never forwarded to the public Main host.
 const baseline=await get('/api/v1/health')
 check([200,404].includes(baseline.status)&&baseline.headers.get('x-uptilldawn-auth-protocol')!=='native-direct-v1','DEFAULT_EDGE_NOT_LEGACY')
 await baseline.body?.cancel()
 const health=await get('/api/v1/health',true)
 check(health.status===200&&health.headers.get('x-uptilldawn-auth-protocol')==='native-direct-v1'&&
  health.headers.get('x-uptilldawn-backend-protocol')==='native-http-v1'&&
  health.headers.get('x-uptilldawn-preview-policy')==='native-read-only-v1'&&
  (await health.json()).service==='uptilldawn-local-first-api','DIRECT_EDGE_NOT_SELECTED')
 const login=await get('/login',true)
 check(login.status===200&&(login.headers.get('content-type')??'').includes('text/html'),'LOGIN_DOCUMENT')
 const markup=await readAssetBytes(login,524288)
 verifyAsset(login,markup,files.get('index.html'),'LOGIN_HTML')
 const mark=new TextDecoder().decode(markup)
 check(mark.includes('id="root"'),'LOGIN_SPA_SHELL')
 const assets=[...new Set(Array.from(mark.matchAll(/(?:src|href)="(\/assets\/[a-zA-Z0-9._-]+\.(?:js|css))"/g),m=>m[1]))]
 check(assets.length>0&&assets.length<=32&&assets.some(path=>path.endsWith('.js')),'LOGIN_ASSET_REQUIRED')
 for(const asset of assets){
  const checksum=files.get(asset.slice(1))
  check(checksum,'LOGIN_ASSET_UNKNOWN')
  const downloaded=await get(asset,true)
  const type=downloaded.headers.get('content-type')??''
  check(downloaded.status===200&&(asset.endsWith('.css')?/^text\/css\b/:/(?:javascript|ecmascript)\b/).test(type),'LOGIN_ASSET_STATUS')
  verifyAsset(downloaded,await readAssetBytes(downloaded,4*1024*1024),checksum,'LOGIN_ASSET')
 }
 const anonymous=await get('/api/v1/session',true)
 check(anonymous.status===401&&(await anonymous.json()).error==='authentication_required','ANONYMOUS_SESSION_ACCEPTED')
 check(await split()===before,'SPLIT_CHANGED_DURING_TEST')
 return {validatedSha:plan.validatedSha,worker,origin,legacyVersionId:legacy,candidateVersionId:id,
  separateVersionSelected:true,normalTrafficStayedOnLegacy:true,standaloneReadOnlyBindingsVerified:true,
  loginBundleVerified:true,loginExactAssetsVerified:assets.length,anonymousSessionDenied:true,authenticatedBehaviorVerified:false,
  actualRollbackPerformed:false,trafficChanged:false,allowCutover:false,productionTouched:false}
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 try{
  const path=name=>new URL('../../test-results/main-readonly-comparison/'+name,import.meta.url)
  const plan=JSON.parse(readFileSync(path('plan.json'),'utf8'))
  const receipt=JSON.parse(readFileSync(path('upload-receipt.json'),'utf8'))
  const {GITHUB_RUN_ID:runId,GITHUB_RUN_ATTEMPT:runAttempt,QA_VALIDATED_SHA:sha}=process.env
  check(/^\d+$/.test(runId??'')&&/^\d+$/.test(runAttempt??'')&&sha1.test(sha??'')&&plan.validatedSha===sha&&
   receipt.runId===runId&&receipt.runAttempt===runAttempt,'EXACT_RUN_EVIDENCE_REQUIRED')
  const result=await inspectMainReadOnlyCloudComparison({plan,receipt,account:process.env.CLOUDFLARE_ACCOUNT_ID,token:process.env.CLOUDFLARE_API_TOKEN})
  console.log('MAIN_READ_ONLY_CLOUD_PROOF '+JSON.stringify({...result,runId,runAttempt}))
 }catch(error){
  console.error(typeof error?.message==='string'&&/^MAIN_CLOUD_PREVIEW_[A-Z0-9_]+$/.test(error.message)?error.message:'MAIN_CLOUD_PREVIEW_UNAVAILABLE')
  process.exitCode=1
 }
}
