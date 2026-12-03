import {INACTIVE_PREVIEW_FLAG} from '../src/api/native-preview-read-only.ts'
// Upload exactly one inactive Main build. No route changes, preview alias,
// percentage update, deployment, secret commands, or production destination.
// https://developers.cloudflare.com/workers/wrangler/commands/workers/#versions-upload
import {execFileSync} from 'node:child_process'
import {lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {resolve,relative} from 'node:path'
import {fileURLToPath} from 'node:url'
import {inspectMainRollbackTarget} from '../../scripts/main-rollback-target.mjs'
import {parseMainStandaloneAssetEvidence,sha256Bytes} from './main-standalone-asset-evidence.mjs'
import {releaseTopology,assertRehearsalBuildScope} from './standalone-release-plan.mjs'
import {planMainReadOnlyComparison} from './main-standalone-readonly-plan.mjs'

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const sha1=/^[a-f0-9]{40}$/
const hash=/^[a-f0-9]{64}$/
const check=(actual,code)=>{if(!actual)throw Error('MAIN_INACTIVE_UPLOAD_'+code)}
const modern=resolve(import.meta.dirname,'..')
const root=resolve(modern,'..')
const evidence=resolve(root,'test-results/main-readonly-comparison')

export function parseVersionUpload(lines,worker){
 let records
 try{records=lines.trim().split('\n').filter(Boolean).map(JSON.parse)}catch{check(false,'WRANGLER_OUTPUT')}
 const versions=records.filter(e=>e?.type==='version-upload')
 check(versions.length===1&&versions[0].worker_name===worker&&uuid.test(versions[0].version_id??''),'WRANGLER_VERSION')
 return versions[0].version_id
}

export function verifyUploadArtifact(plan,files,workerBytes){
 const attested=parseMainStandaloneAssetEvidence(plan?.candidate?.assetManifest,plan?.candidate?.assetsSha256)
 check(attested&&files instanceof Map&&files.size===attested.size&&Array.from(attested).every(([f,h])=>files.get(f)===h),'ASSET_BYTES')
 check(Buffer.isBuffer(workerBytes)&&sha256Bytes(workerBytes)===plan.candidate.bundleSha256,'WORKER_BYTES')
}

export async function uploadInactiveMain({plan,account,token,runId,runAttempt,uploadVersion,fetchImpl=fetch}={}){
 const topology=releaseTopology(),worker=topology.mainExistingName
 check(plan?.worker===worker&&plan.origin===topology.mainOrigin&&sha1.test(plan.validatedSha??'')&&
  plan.deploymentPlanOnly===true&&plan.allowCutover===false&&plan.productionTouched===false&&
  plan.legacy?.percentage===100&&uuid.test(plan.legacy.versionId??'')&&uuid.test(plan.legacy.deploymentId??'')&&hash.test(plan.legacy.codeHash??'')&&
  plan.candidate?.percentage===0&&plan.candidate.published===false&&plan.candidate.attached===false&&hash.test(plan.candidate.bundleSha256??'')&&
  parseMainStandaloneAssetEvidence(plan.candidate.assetManifest,plan.candidate.assetsSha256),'PLAN')
 check(/^[a-f0-9]{32}$/i.test(account??'')&&typeof token==='string'&&token.length>15&&!/[\s\x00-\x1f\x7f]/.test(token),'CREDENTIALS')
 check(/^\d+$/.test(runId??'')&&/^\d+$/.test(runAttempt??'')&&typeof uploadVersion==='function','RUN')
 const endpoint='https://api.cloudflare.com/client/v4/accounts/'+account+'/workers/scripts/'+worker
 async function metadata(path){
  const res=await fetchImpl(endpoint+path,{method:'GET',redirect:'error',signal:AbortSignal.timeout(8000),
   headers:{Authorization:'Bearer '+token,Accept:'application/json'}})
  check(res.ok,'CONTROL_PLANE_HTTP_'+res.status)
  const data=await res.json()
  check(data?.success===true,'CONTROL_PLANE_REFUSED')
  return data.result
 }
 async function verifyBaseline(){
  const target=await inspectMainRollbackTarget({account,token,expectedVersion:plan.legacy.versionId,fetchImpl})
  check(target.deploymentId===plan.legacy.deploymentId&&target.scriptEtag===plan.legacy.codeHash,'BASELINE_CHANGED')
  const subdomain=await metadata('/subdomain')
  check(subdomain?.enabled===true&&subdomain.previews_enabled===false,'PUBLIC_PREVIEW_STATE')
 }
 await verifyBaseline()
 let candidateVersionId
 try{
  candidateVersionId=await uploadVersion(worker)
 }finally{
  // Upload failures still require read-back. An external deployment drift is
  // a stop condition and must not trigger an automatic overwrite or rollback.
  await verifyBaseline()
 }
 check(uuid.test(candidateVersionId??'')&&candidateVersionId!==plan.legacy.versionId,'NEW_VERSION')
 const ver=await metadata('/versions/'+candidateVersionId)
 const script=ver?.resources?.script
 const cloudVersionHash=script?.etag?.replace(/^"|"$/g,'')?.toLowerCase()
 check(ver?.id===candidateVersionId&&hash.test(cloudVersionHash??'')&&script.handlers?.includes('fetch'),'IMMUTABLE_VERSION')
 const bindings=ver.resources?.bindings
 check(Array.isArray(bindings)&&!bindings.some(b=>['service','durable_object_namespace','r2_bucket','kv_namespace','d1'].includes(b.type)||
   ['MAIN_AUTH','MAIN_AUTH_RUNTIME'].includes(b.name)),'CANDIDATE_BOUND_TO_LEGACY_OR_STORAGE')
 check(Object.entries({...topology.main.vars,[INACTIVE_PREVIEW_FLAG]:'true'}).every(([name,text])=>bindings.filter(b=>b.name===name).length===1&&
   bindings.some(b=>b.name===name&&b.type==='plain_text'&&b.text===text)),'CANDIDATE_SCOPE')
 const runtimeDate=ver.resources?.script_runtime?.compatibility_date
 check(typeof runtimeDate==='string'&&runtimeDate.slice(0,10)===topology.main.compatibility_date,'RUNTIME_COMPATIBILITY')
 await verifyBaseline()
 return {validatedSha:plan.validatedSha,runId,runAttempt,worker,candidateVersionId,cloudVersionHash,
  bundleSha256:plan.candidate.bundleSha256,assetsSha256:plan.candidate.assetsSha256,legacyVersionId:plan.legacy.versionId,
  activeDeploymentId:plan.legacy.deploymentId,publicPreviewEnabled:false,versionUploaded:true,attached:false,
  trafficChanged:false,allowCutover:false,productionTouched:false}
}

function exactLocalInput(plan,profile){
 const workerRelative='.wrangler-standalone-main-preflight/worker.js'
 const workerPath=resolve(modern,workerRelative),dist=resolve(modern,'dist')
 const workerFiles=readdirSync(resolve(workerPath,'..'))
 check(workerFiles.includes('worker.js')&&workerFiles.every(name=>['worker.js','worker.js.map','README.md'].includes(name)),'WORKER_NOT_SINGLE_MODULE')
 check(lstatSync(workerPath).isFile()&&!lstatSync(workerPath).isSymbolicLink(),'INVALID_WORKER_ENTRY')
 const walk=dir=>readdirSync(dir).flatMap(name=>{
  const file=resolve(dir,name),stat=lstatSync(file)
  check(!stat.isSymbolicLink()&&(stat.isFile()||stat.isDirectory()),'INVALID_ASSET_ENTRY')
  return stat.isDirectory()?walk(file):[[relative(dist,file),sha256Bytes(readFileSync(file))]]
 })
 check(JSON.stringify(JSON.parse(readFileSync(resolve(modern,'.wrangler-standalone-main-preflight.jsonc'),'utf8')))===JSON.stringify(profile),'DRY_RUN_PROFILE_CHANGED')
 const workerBytes=readFileSync(workerPath)
 verifyUploadArtifact(plan,new Map(walk(dist)),workerBytes)
 return {workerBytes,dist}
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 try{
  const {GITHUB_RUN_ID:runId,GITHUB_RUN_ATTEMPT:runAttempt,QA_VALIDATED_SHA:sha}=process.env
  check(process.env.UPT_MAIN_INACTIVE_UPLOAD==='1'&&process.env.GITHUB_ACTIONS==='true'&&
   process.env.GITHUB_REPOSITORY==='denkyaan/UpTillDawn-Crew'&&process.env.GITHUB_REF==='refs/heads/main'&&
   process.env.GITHUB_EVENT_NAME==='workflow_run'&&sha1.test(sha??''),'EXACT_MAIN_WORKFLOW_REQUIRED')
  check(execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim()===sha,'CHECKOUT_SHA')
  const profile=releaseTopology().main
  assertRehearsalBuildScope(profile,process.env)
  const read=name=>JSON.parse(readFileSync(resolve(root,'test-results',name),'utf8'))
  const rollback=read('main-rollback-target/target.json')
  check(rollback.runId===runId&&rollback.runAttempt===runAttempt,'EXACT_RUN_ROLLBACK_REQUIRED')
  const plan=planMainReadOnlyComparison({expectedSha:sha,rollback,candidate:read('modern-standalone-preflight/candidate-build.json'),buildEnv:process.env})
  const result=await uploadInactiveMain({plan,account:process.env.CLOUDFLARE_ACCOUNT_ID,token:process.env.CLOUDFLARE_API_TOKEN,
   runId,runAttempt,uploadVersion:worker=>{
    const ref=execFileSync('gh',['api','/repos/denkyaan/UpTillDawn-Crew/git/ref/heads/main','--jq','.object.sha'],{cwd:root,encoding:'utf8',timeout:12000}).trim()
    check(ref===sha,'MAIN_ADVANCED')
    const {workerBytes,dist}=exactLocalInput(plan,profile)
    const tmp=mkdtempSync(resolve(process.env.RUNNER_TEMP??'/tmp','main-inactive-'))
    try{
     const configPath=resolve(tmp,'wrangler.json')
     const output=resolve(tmp,'wrangler.jsonl')
     const {$schema,...partial}=profile
     // With --no-bundle Wrangler scans for additional modules next to
     // the entry, even without imports. Do not send build maps, source
     // files, application data, or modules outside the attested bundle.
     const isolated=resolve(tmp,'bundle')
     mkdirSync(isolated,{mode:0o700})
     const isolatedEntry=resolve(isolated,'worker.js')
     writeFileSync(isolatedEntry,workerBytes,{mode:0o600})
     writeFileSync(configPath,JSON.stringify({...partial,name:worker,main:isolatedEntry,vars:{...profile.vars,[INACTIVE_PREVIEW_FLAG]:'true'},assets:{...profile.assets,directory:dist},workers_dev:true,preview_urls:false}),{mode:0o600})
     try{
      execFileSync(process.execPath,[resolve(modern,'node_modules/wrangler/bin/wrangler.js'),'versions','upload','--config',configPath,
       '--no-bundle','--tag','main-inactive-'+sha.slice(0,12)],{cwd:modern,encoding:'utf8',timeout:150000,maxBuffer:4*1024*1024,
       env:{...process.env,CI:'true',WRANGLER_SEND_METRICS:'false',WRANGLER_OUTPUT_FILE_PATH:output}})
     }catch{check(false,'WRANGLER_UPLOAD_FAILED')}
     return parseVersionUpload(readFileSync(output,'utf8'),worker)
    }finally{rmSync(tmp,{recursive:true,force:true})}
   }})
  mkdirSync(evidence,{recursive:true})
  writeFileSync(resolve(evidence,'upload-receipt.json'),JSON.stringify(result,null,2)+'\n',{mode:0o600})
  writeFileSync(resolve(evidence,'plan.json'),JSON.stringify(plan,null,2)+'\n',{mode:0o600})
  if(process.env.UPT_MAIN_INACTIVE_REDACTED==='1')
   console.log('MAIN_INACTIVE_VERSION_UPLOADED '+JSON.stringify({validatedSha:result.validatedSha,versionUploaded:true,attached:false,trafficChanged:false}))
  else console.log('MAIN_INACTIVE_VERSION_UPLOADED '+JSON.stringify(result))
 }catch(error){
  console.error(typeof error?.message==='string'&&/^(MAIN_(INACTIVE_UPLOAD|ROLLBACK|READ_ONLY_PLAN)_[A-Z0-9_]+|REHEARSAL_BUILD_SCOPE_MISMATCH)$/.test(error.message)?error.message:'MAIN_INACTIVE_UPLOAD_UNAVAILABLE')
  process.exitCode=1
 }
}
