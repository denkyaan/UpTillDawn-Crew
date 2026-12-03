// Identify the unchanged active Main target before a future cutover.
// Read-only; no route, version or database mutations. Cloudflare API contract:
// https://developers.cloudflare.com/api/resources/workers/subresources/scripts/subresources/versions/methods/get/
import {mkdir,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'

const mainWorker='uptilldawn-main'
const temporaryWorker='uptilldawn-modern-main'
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
function singleTarget(deployment){
 if(!uuid.test(deployment?.id??'')||deployment?.strategy!=='percentage'||
   !Array.isArray(deployment.versions)||deployment.versions.length!==1||
   deployment.versions[0]?.percentage!==100||
   !uuid.test(deployment.versions[0]?.version_id??''))throw Error('MAIN_ROLLBACK_REQUIRES_SINGLE_ACTIVE_VERSION')
 return {deploymentId:deployment.id,versionId:deployment.versions[0].version_id,percentage:100}
}
const same=(a,b)=>a.deploymentId===b.deploymentId&&a.versionId===b.versionId
function verifyRetainedVersion(payload,versionId){
 // Never export Cloudflare bindings, variable values, account fields,
 // author information, URLs or response bodies to Actions artifacts/logs.
 if(payload?.id!==versionId)throw Error('MAIN_ROLLBACK_VERSION_MISMATCH')
 const script=payload.resources?.script
 const etag=typeof script?.etag==='string'?script.etag.replace(/^"|"$/g,''):''
 if(!/^[a-f0-9]{64}$/i.test(etag)||!Array.isArray(script?.handlers)||!script.handlers.includes('fetch'))
  throw Error('MAIN_ROLLBACK_VERSION_CONTENT_UNVERIFIED')
 const date=payload.resources?.script_runtime?.compatibility_date
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}(?:T[^ ]+)?$/.test(date)||!Number.isFinite(Date.parse(date)))
  throw Error('MAIN_ROLLBACK_VERSION_RUNTIME_UNVERIFIED')
 return {versionMetadataVerified:true,scriptEtag:etag.toLowerCase(),compatibilityDate:date.slice(0,10)}
}

async function inspectRetainedWorker(worker,{account,token,expectedVersion,fetchImpl=fetch}){
 if(!/^[a-f0-9]{32}$/i.test(account??'')||typeof token!=='string'||!token||/[\s\x00-\x1f\x7f]/.test(token))
  throw Error('MAIN_ROLLBACK_READ_CREDENTIALS_INVALID')
 if(expectedVersion!==undefined&&!uuid.test(expectedVersion))
  throw Error('MAIN_ROLLBACK_EXPECTED_VERSION_INVALID')
 const api='https://api.cloudflare.com/client/v4/accounts/'+account+'/workers/scripts/'+worker
 const listUrl=api+'/deployments'
 const get=async(url)=>{
  // No redirect carries the account authorization header off the fixed API.
  const response=await fetchImpl(url,{method:'GET',redirect:'error',signal:AbortSignal.timeout(8000),
   headers:{Authorization:'Bearer '+token,Accept:'application/json'}})
  if(!response.ok)throw Error('MAIN_ROLLBACK_API_HTTP_'+response.status)
  const data=await response.json()
  if(data?.success!==true)throw Error('MAIN_ROLLBACK_API_REFUSED')
  return data.result
 }
 const initial=singleTarget((await get(listUrl))?.deployments?.[0])
 if(expectedVersion&&initial.versionId!==expectedVersion)throw Error('MAIN_ROLLBACK_EXPECTED_VERSION_CHANGED')
 const detailed=singleTarget(await get(listUrl+'/'+initial.deploymentId))
 const immutable=verifyRetainedVersion(await get(api+'/versions/'+initial.versionId),initial.versionId)
 const current=singleTarget((await get(listUrl))?.deployments?.[0])
 if(!same(initial,detailed)||!same(initial,current))throw Error('MAIN_ROLLBACK_CHANGED_DURING_READ')
 return {worker,...current,...immutable,observedAt:new Date().toISOString(),readOnly:true,activeVersionIdentified:true,
  rollbackRehearsed:false,cutoverAuthorized:false,productionTouched:false}
}

export function inspectMainRollbackTarget(options){
 return inspectRetainedWorker(mainWorker,options)
}
export function inspectTemporaryMainTarget(options){
 return inspectRetainedWorker(temporaryWorker,options)
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 try{
  const validatedSha=process.env.QA_VALIDATED_SHA
  const runId=process.env.GITHUB_RUN_ID
  const runAttempt=process.env.GITHUB_RUN_ATTEMPT
  if(!/^[a-f0-9]{40}$/.test(validatedSha??'')||!/^\d+$/.test(runId??'')||!/^\d+$/.test(runAttempt??''))
   throw Error('MAIN_ROLLBACK_EVIDENCE_SCOPE_REQUIRED')
  const result={validatedSha,runId,runAttempt,...await inspectMainRollbackTarget({
   account:process.env.CLOUDFLARE_ACCOUNT_ID,token:process.env.CLOUDFLARE_API_TOKEN,
   expectedVersion:process.env.MAIN_EXPECTED_ROLLBACK_VERSION
  })}
  const directory=new URL('../test-results/main-rollback-target/',import.meta.url)
  await mkdir(directory,{recursive:true})
  await writeFile(new URL('target.json',directory),JSON.stringify(result,null,2)+'\n',{mode:0o600})
  console.log('MAIN_ROLLBACK_TARGET '+JSON.stringify(result))
 }catch(error){
  // Fetch exceptions can carry request context; only emit scoped codes.
  const code=typeof error?.message==='string'&&/^MAIN_ROLLBACK_[A-Z0-9_]+$/.test(error.message)
    ?error.message:'MAIN_ROLLBACK_READ_FAILED'
  console.error(code)
  process.exitCode=1
 }
}
