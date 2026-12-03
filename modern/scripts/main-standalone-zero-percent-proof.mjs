// One Main-only control-plane rehearsal: 100% legacy, 0% guarded native, then
// detach the candidate. Never send a nonzero candidate weight, change routes,
// or replace an unrelated deployment that appeared during the rehearsal.
// https://developers.cloudflare.com/workers/versions-and-deployments/version-overrides/
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {releaseTopology} from './standalone-release-plan.mjs'
import {inspectMainRollbackTarget} from '../../scripts/main-rollback-target.mjs'
import {inspectMainReadOnlyCloudComparison} from './main-standalone-readonly-cloud-proof.mjs'
import {parseMainStandaloneAssetEvidence} from './main-standalone-asset-evidence.mjs'
import {INACTIVE_PREVIEW_FLAG} from '../src/api/native-preview-read-only.ts'
import {makeSignedMainPreviewSessions} from './main-standalone-signed-preview.mjs'

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const sha1=/^[a-f0-9]{40}$/
const hash=/^[a-f0-9]{64}$/
const check=(condition,code)=>{if(!condition)throw Error('MAIN_ZERO_PERCENT_'+code)}
const etag=v=>typeof v==='string'?v.replace(/^"|"$/g,'').toLowerCase():''
const exact=(d,list)=>uuid.test(d?.id??'')&&d.strategy==='percentage'&&d.versions?.length===list.length&&
 list.every(v=>d.versions.some(x=>x.version_id===v.version_id&&x.percentage===v.percentage))

export async function proveMainZeroPercent({plan,receipt,fixture,account,token,runId,runAttempt,verifyMainHead,fetchImpl=fetch,
 comparison=inspectMainReadOnlyCloudComparison,verifySigned,diagnose=()=>{},restoredEvidence=()=>{},retrySleep=ms=>new Promise(r=>setTimeout(r,ms)),now=Date.now()}={}){
 const t=releaseTopology(),worker=t.mainExistingName,origin=t.mainOrigin
 check(sha1.test(plan?.validatedSha??'')&&plan.worker===worker&&plan.origin===origin&&plan.deploymentPlanOnly===true&&
  plan.allowCutover===false&&plan.productionTouched===false&&uuid.test(plan.legacy?.versionId??'')&&
  uuid.test(plan.legacy?.deploymentId??'')&&hash.test(plan.legacy?.codeHash??'')&&plan.legacy?.percentage===100&&
  plan.candidate?.attached===false&&plan.candidate?.percentage===0&&hash.test(plan.candidate?.bundleSha256??'')&&
  parseMainStandaloneAssetEvidence(plan.candidate.assetManifest,plan.candidate.assetsSha256),'PLAN')
 const observed=Date.parse(plan.legacy.observedAt??'')
 check(Number.isFinite(observed)&&Number.isFinite(now)&&observed<=now&&now-observed<15*60*1000,'BASELINE_STALE')
 check(/^\d+$/.test(runId??'')&&/^\d+$/.test(runAttempt??'')&&fixture?.runId===runId&&fixture?.attempt===runAttempt&&
  fixture.scope==='private-unrouted-inert-cloudflare-worker'&&fixture.literalZeroPercentAccepted===true&&
  fixture.legacyPercentage===100&&fixture.candidatePercentage===0&&fixture.privateExposureVerified===true&&
  fixture.fixtureRemoved===true&&fixture.mainAndProductionUntouched===true,'PRIVATE_FIXTURE_REQUIRED')
 const prior=plan.legacy.versionId,id=receipt?.candidateVersionId
 check(receipt?.runId===runId&&receipt?.runAttempt===runAttempt&&receipt.worker===worker&&receipt.validatedSha===plan.validatedSha&&
  receipt.bundleSha256===plan.candidate.bundleSha256&&receipt.assetsSha256===plan.candidate.assetsSha256&&
  receipt.activeDeploymentId===plan.legacy.deploymentId&&receipt.legacyVersionId===prior&&
  uuid.test(id??'')&&id!==prior&&hash.test(receipt.cloudVersionHash??'')&&receipt.versionUploaded===true&&
  receipt.attached===false&&receipt.trafficChanged===false&&receipt.publicPreviewEnabled===false&&receipt.allowCutover===false,'UPLOAD_RECEIPT')
 check(/^[a-f0-9]{32}$/i.test(account??'')&&typeof token==='string'&&token.length>15&&!/[\s\x00-\x1f\x7f]/.test(token)&&
  typeof verifyMainHead==='function','RUN_AUTH')
 const api='https://api.cloudflare.com/client/v4/accounts/'+account+'/workers/scripts/'+worker
 async function request(path,body){
  const res=await fetchImpl(api+path,{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(10000),
   headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},
   ...(body?{body:JSON.stringify(body)}:{})})
  check(res.ok,'HTTP_'+res.status)
  const data=await res.json()
  check(data?.success===true,'CONTROL_PLANE_REFUSED')
  return data.result
 }
 const baseline=await inspectMainRollbackTarget({account,token,expectedVersion:prior,fetchImpl})
 check(baseline.deploymentId===plan.legacy.deploymentId&&baseline.scriptEtag===plan.legacy.codeHash,'BASELINE_CHANGED')
 const inactive=await request('/versions/'+id)
 const bound=inactive?.resources?.bindings
 check(inactive?.id===id&&etag(inactive.resources?.script?.etag)===receipt.cloudVersionHash&&
  inactive.resources?.script?.handlers?.includes('fetch')&&Array.isArray(bound)&&
  !bound.some(x=>x.type==='service'||['MAIN_AUTH','MAIN_AUTH_RUNTIME'].includes(x.name))&&
  Object.entries({...t.main.vars,[INACTIVE_PREVIEW_FLAG]:'true'}).every(([name,text])=>
   bound.filter(b=>b.name===name).length===1&&bound.some(b=>b.name===name&&b.type==='plain_text'&&b.text===text)),
 'GUARDED_IMMUTABLE_VERSION')
 async function previewFlags(){
  const cfg=await request('/subdomain')
  check(cfg?.enabled===true&&cfg.previews_enabled===false,'PUBLIC_PREVIEW_STATE')
 }
 const current=async()=>(await request('/deployments'))?.deployments?.[0]
 async function observeChange(previousId){
  // Read-only convergence retries. Never retry a write with unknown effect.
  for(let n=0;n<3;n++){
   const snapshot=await current()
   if(snapshot?.id!==previousId||n===2)return snapshot
   await retrySleep(750)
  }
 }
 const keep=[{version_id:prior,percentage:100}]
 const pair=[...keep,{version_id:id,percentage:0}]
 const exactPairIds=d=>d?.strategy==='percentage'&&d?.versions?.length===2&&pair.every(v=>d.versions.some(x=>x.version_id===v.version_id))
 const tag='main-zero-percent-'+runId+'-'+runAttempt
 await previewFlags()
 await verifyMainHead(plan.validatedSha)
 const before=await current()
 check(before?.id===baseline.deploymentId&&exact(before,keep),'BASELINE_CHANGED')
 let ownId,proof,signedProof,reattached=false,restored
 try{
  const result=await request('/deployments',{strategy:'percentage',versions:pair,annotations:{'workers/message':tag}})
  ownId=result?.id
  check(uuid.test(ownId??'')&&ownId!==baseline.deploymentId,'CREATE_RESPONSE')
  const visible=await observeChange(baseline.deploymentId)
  check(visible?.id===ownId&&exact(visible,pair),'NO_EXACT_100_0_READBACK')
  // Asset and Worker routing may briefly propagate independently. Retry
  // only bounded edge observations of this exact owned 100/0 deployment.
  // Never weaken the sha256 requirement or accept stale bytes.
  const retries=[1200,2400,4800]
  const transient=new Set(['MAIN_CLOUD_PREVIEW_DIRECT_EDGE_NOT_SELECTED','MAIN_CLOUD_PREVIEW_LOGIN_HTML_HASH','MAIN_CLOUD_PREVIEW_LOGIN_ASSET_HASH'])
  for(let n=0;n<=retries.length;n++){
   try{proof=await comparison({plan,receipt,account,token,fetchImpl,diagnose});break}catch(error){
    if(n===retries.length||!transient.has(error?.message))throw error
    const observed=await current()
    check(observed?.id===ownId&&exact(observed,pair),'SPLIT_CHANGED_DURING_TEST')
    await retrySleep(retries[n])
   }
  }
  check(proof?.normalTrafficStayedOnLegacy===true&&proof?.separateVersionSelected===true&&
   proof.allowCutover===false&&proof.productionTouched===false,'COMPARISON_INCOMPLETE')
  if(verifySigned){
   signedProof=await verifySigned({origin,worker,version:id})
   check(signedProof?.hostedSignedAccounts===7&&signedProof.distinctSessions===7&&
    signedProof.sourceRoleFlagsVerified===true&&signedProof.businessWrites===0&&signedProof.productionTouched===false,'SIGNED_COMPARISON_INCOMPLETE')
   const signedDeployment=await current()
   check(signedDeployment?.id===ownId&&exact(signedDeployment,pair),'SPLIT_CHANGED_DURING_SIGNED_READS')
  }
 }finally{
  const nowDeployment=await observeChange(baseline.deploymentId)
  // If POST timed out after creation, only undo a tagged deployment with this
  // exact version pair. Never replace a different deployment or new active code.
  const belongs=(uuid.test(ownId??'')&&nowDeployment?.id===ownId)||(nowDeployment?.annotations?.['workers/message']===tag&&exactPairIds(nowDeployment))
  if(belongs){
   // Unexpected weight normalization is itself a failure, but it does not
   // prevent restoring the exact versions in our own deployment.
   check(exactPairIds(nowDeployment),'NO_SAFE_RESTORE')
   const response=await request('/deployments',{strategy:'percentage',versions:keep,annotations:{'workers/message':tag+'-complete'}})
   const reflected=await observeChange(nowDeployment.id)
   check(reflected?.id===response?.id&&exact(reflected,keep),'RESTORE_NOT_REFLECTED')
   const final=await inspectMainRollbackTarget({account,token,expectedVersion:prior,fetchImpl})
   check(final.deploymentId===response?.id&&final.scriptEtag===baseline.scriptEtag,'RESTORE_NOT_VERIFIED')
   restored=final.deploymentId
   reattached=true
   await previewFlags()
   restoredEvidence({validatedSha:plan.validatedSha,runId,runAttempt,originalRemainingAt100:true,
    versionId:prior,restoredDeploymentId:restored,restoredContentHash:final.scriptEtag,productionTouched:false})
  }else if(nowDeployment?.id!==baseline.deploymentId)throw Error('MAIN_ZERO_PERCENT_EXTERNAL_DEPLOYMENT_UNTOUCHED')
 }
 check(reattached&&proof,'NO_VERIFIED_RESTORE')
 return {...proof,...(signedProof?{signedProof}:{}),runId,runAttempt,zeroPercentChecked:true,priorVersionRestored:prior,
  detachedAtDeployment:restored,mainCutoverPerformed:false,productionTouched:false}
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 try{
  const {GITHUB_RUN_ID:runId,GITHUB_RUN_ATTEMPT:runAttempt,QA_VALIDATED_SHA:sha}=process.env
  check(process.env.UPT_MAIN_ZERO_PERCENT_PROOF==='1'&&process.env.GITHUB_ACTIONS==='true'&&
   process.env.GITHUB_REPOSITORY==='denkyaan/UpTillDawn-Crew'&&process.env.GITHUB_REF==='refs/heads/main'&&
   process.env.GITHUB_EVENT_NAME==='workflow_run'&&sha1.test(sha??''),'EXACT_MAIN_WORKFLOW_REQUIRED')
  const root=new URL('../..',import.meta.url)
  const read=name=>JSON.parse(readFileSync(new URL('test-results/'+name,root),'utf8'))
  const plan=read('main-readonly-comparison/plan.json'),receipt=read('main-readonly-comparison/upload-receipt.json')
  check(plan.validatedSha===sha&&receipt.validatedSha===sha,'EXACT_MAIN_SHA')
  check(execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim()===sha,'CHECKOUT_SHA')
  const fixture=read('main-private-zero-percent-drill/result.json')
  let signedSessions,outcome
  if(process.env.UPT_MAIN_SIGNED_PREVIEW_QA==='1'){
   const {createClient}=await import('@supabase/supabase-js')
   const profile=releaseTopology().main
   check(process.env.VITE_SUPABASE_URL===profile.vars.SUPABASE_URL&&
    process.env.VITE_SUPABASE_ANON_KEY===profile.vars.SUPABASE_ANON_KEY&&
    process.env.VITE_MIGRATION_ALLOW_WRITES==='false','SIGNED_MAIN_QA_ENV')
   signedSessions=await makeSignedMainPreviewSessions({database:profile.vars.SUPABASE_URL,publishableKey:profile.vars.SUPABASE_ANON_KEY,
    password:process.env.MAIN_PREVIEW_QA_PASSWORD,createClient})
  }
  try{
   outcome=await proveMainZeroPercent({plan,receipt,fixture,account:process.env.CLOUDFLARE_ACCOUNT_ID,token:process.env.CLOUDFLARE_API_TOKEN,
   runId,runAttempt,verifySigned:signedSessions?.read,
   diagnose:event=>console.log('MAIN_ZERO_EDGE_DIGEST '+JSON.stringify(event)),
   restoredEvidence:event=>console.log('MAIN_ZERO_PERCENT_BASELINE_RESTORED '+JSON.stringify(event)),
   verifyMainHead:expected=>{
    const ref=execFileSync('gh',['api','/repos/denkyaan/UpTillDawn-Crew/git/ref/heads/main','--jq','.object.sha'],{cwd:root,encoding:'utf8',timeout:12000}).trim()
    check(ref===expected,'MAIN_ADVANCED')
   }})
  }finally{await signedSessions?.close()}
  writeFileSync(new URL('test-results/main-readonly-comparison/zero-percent-result.json',root),JSON.stringify(outcome,null,2)+'\n',{mode:0o600})
  console.log('MAIN_NATIVE_ZERO_PERCENT_PROOF '+JSON.stringify(outcome))
 }catch(error){
  console.error(typeof error?.message==='string'&&/^MAIN_(?:ZERO_PERCENT|CLOUD_PREVIEW|ROLLBACK|SIGNED_PREVIEW)_[A-Z0-9_]+$/.test(error.message)?error.message:'MAIN_ZERO_PERCENT_UNAVAILABLE')
  process.exitCode=1
 }
}
