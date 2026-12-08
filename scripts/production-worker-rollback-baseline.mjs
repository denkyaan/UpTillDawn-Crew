import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const workers=['uptilldawn-crew','crew']
const requireState=(condition,code)=>{if(!condition)throw Error('PRODUCTION_ROLLBACK_'+code)}

export function releaseIdentity(env){
  const {GITHUB_REPOSITORY:repository,GITHUB_EVENT_NAME:event,GITHUB_REF:ref,RELEASE_SHA:sha,
    GITHUB_RUN_ID:runId,GITHUB_RUN_ATTEMPT:attempt}=env
  requireState(repository==='denkyaan/UpTillDawn-Crew'&&event==='workflow_dispatch'&&ref==='refs/heads/main'&&
    /^[a-f0-9]{40}$/.test(sha??'')&&/^[1-9]\d{0,14}$/.test(runId??'')&&/^[1-9]\d{0,3}$/.test(attempt??''),'RELEASE_IDENTITY')
  return {sha,runId,attempt}
}

export function productionDeploymentReader({account,token,fetchImpl=fetch}){
  requireState(/^[a-f0-9]{32}$/i.test(account??'')&&typeof token==='string'&&token.length>15&&
    !/[\s\x00-\x1f\x7f]/.test(token),'CREDENTIALS')
  const base='https://api.cloudflare.com/client/v4/accounts/'+account+'/workers/scripts/'
  return async(worker,path)=>{
    requireState(workers.includes(worker)&&['/deployments','/versions?deployable=true'].includes(path),'API_SCOPE')
    let data
    try{
      const response=await fetchImpl(base+worker+path,{method:'GET',redirect:'error',
        signal:AbortSignal.timeout(10000),headers:{Authorization:'Bearer '+token,Accept:'application/json'}})
      requireState(response.ok,'HTTP_'+response.status)
      data=await response.json()
    }catch(error){
      if(/^PRODUCTION_ROLLBACK_HTTP_\d{3}$/.test(error?.message??''))throw error
      throw Error('PRODUCTION_ROLLBACK_READ_FAILED')
    }
    requireState(data?.success===true&&typeof data.result==='object'&&data.result!==null,'API_RESULT')
    return data.result
  }
}

async function activeVersion(read,worker){
  const row=(await read(worker,'/deployments')).deployments?.[0]
  requireState(uuid.test(row?.id??'')&&row.strategy==='percentage'&&Array.isArray(row.versions)&&
    row.versions.length===1&&row.versions[0]?.percentage===100&&uuid.test(row.versions[0].version_id??''),'AMBIGUOUS_ACTIVE_VERSION')
  return {deployment:row.id.toLowerCase(),version:row.versions[0].version_id.toLowerCase()}
}
const equal=(a,b)=>a.deployment===b.deployment&&a.version===b.version

async function confirmDeployable(read,worker,current){
  const result=await read(worker,'/versions?deployable=true')
  requireState(Array.isArray(result.items)&&result.items.every(row=>uuid.test(row?.id??'')),'VERSION_LIST')
  const ids=result.items.map(row=>row.id.toLowerCase())
  requireState(new Set(ids).size===ids.length,'VERSION_LIST')
  const index=ids.indexOf(current.version)
  // Leave one slot for this release: the previous active version must remain
  // within the last 100 deployable versions after uploading a new version.
  requireState(index>=0&&index<99,'PREVIOUS_VERSION_NOT_DEPLOYABLE')
}

export async function collectRollbackBaseline({read,release}){
  const first=await Promise.all(workers.map(worker=>activeVersion(read,worker)))
  await Promise.all(workers.map((worker,i)=>confirmDeployable(read,worker,first[i])))
  const second=await Promise.all(workers.map(worker=>activeVersion(read,worker)))
  requireState(first.every((snapshot,i)=>equal(snapshot,second[i])),'ACTIVE_CHANGED_DURING_READ')
  return {contract:1,...release,workers:Object.fromEntries(workers.map((worker,i)=>[worker,first[i]]))}
}

function confirmBaselineIdentity(release,baseline){
  requireState(baseline?.contract===1&&['sha','runId','attempt'].every(k=>baseline[k]===release[k])&&
    workers.every(worker=>[baseline.workers?.[worker]?.deployment,baseline.workers?.[worker]?.version]
      .every(value=>typeof value==='string'&&uuid.test(value))),'BASELINE_IDENTITY')
}

export async function confirmAliasBaseline({read,release,baseline}){
  confirmBaselineIdentity(release,baseline)
  const prior=baseline.workers.crew
  await confirmDeployable(read,'crew',prior)
  requireState(equal(prior,await activeVersion(read,'crew')),'ALIAS_CHANGED_SINCE_BASELINE')
}

// Parse only Wrangler's versioned machine receipt; dry runs do not have a
// version UUID. A later listing alone does not identify this workflow's upload.
export function readExactWranglerDeployment(receipt,worker){
  requireState(workers.includes(worker)&&typeof receipt==='string'&&Buffer.byteLength(receipt)<=64*1024,'DEPLOY_RECEIPT')
  let rows
  try{rows=receipt.trim().split('\n').map(line=>JSON.parse(line))}
  catch{throw Error('PRODUCTION_ROLLBACK_DEPLOY_RECEIPT')}
  const [session,result]=rows
  requireState(rows.length===2&&session?.type==='wrangler-session'&&session.version===1&&
    Array.isArray(session.command_line_args)&&session.command_line_args[0]==='deploy'&&
    !session.command_line_args.some(arg=>typeof arg!=='string'||/^--dry-run(?:=|$)/.test(arg))&&
    result?.type==='deploy'&&result.version===1&&result.worker_name===worker&&
    result.worker_name_overridden===false&&result.wrangler_environment==null&&
    uuid.test(result.version_id??''),'DEPLOY_RECEIPT')
  return result.version_id.toLowerCase()
}

export async function verifyExactActiveProduction({read,release,baseline,receipts}){
  confirmBaselineIdentity(release,baseline)
  const versions=workers.map(worker=>readExactWranglerDeployment(receipts?.[worker],worker))
  const observed=await Promise.all(workers.map(worker=>activeVersion(read,worker)))
  requireState(observed.every((active,i)=>active.version===versions[i]&&
    active.deployment!==baseline.workers[workers[i]].deployment),'RELEASE_VERSION_NOT_ACTIVE')
  return {contract:1,...release,workers:Object.fromEntries(workers.map((worker,i)=>[worker,observed[i]]))}
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  try{
    const release=releaseIdentity(process.env)
    const read=productionDeploymentReader({account:process.env.CLOUDFLARE_ACCOUNT_ID,token:process.env.CLOUDFLARE_API_TOKEN})
    requireState(typeof process.env.RUNNER_TEMP==='string'&&process.env.RUNNER_TEMP.startsWith('/'),'RUNNER_TEMP')
    const file=join(process.env.RUNNER_TEMP,'upt-production-rollback-'+release.runId+'-'+release.attempt+'.json')
    if(process.argv[2]==='--capture'){
      const baseline=await collectRollbackBaseline({read,release})
      await writeFile(file,JSON.stringify(baseline)+'\n',{mode:0o600,flag:'wx'})
      console.log('Captured both active Production versions and confirmed deployment eligibility. No traffic changed.')
    }else if(process.argv[2]==='--verify-alias'){
      const baseline=JSON.parse(await readFile(file,'utf8'))
      await confirmAliasBaseline({read,release,baseline})
      console.log('Production alias still matches the captured baseline. No traffic changed.')
    }else if(process.argv[2]==='--verify-candidate'){
      const baseline=JSON.parse(await readFile(file,'utf8'))
      const paths=workers.map(worker=>join(process.env.RUNNER_TEMP,`upt-prod-${worker}-${release.runId}-${release.attempt}.jsonl`))
      const results=await Promise.all(paths.map(path=>readFile(path,'utf8')))
      const receipts=Object.fromEntries(workers.map((worker,i)=>[worker,results[i]]))
      for(let attempt=0;;attempt++){
        try{
          await verifyExactActiveProduction({read,release,baseline,receipts})
          break
        }catch(error){
          if(attempt===3||error?.message!=='PRODUCTION_ROLLBACK_RELEASE_VERSION_NOT_ACTIVE')throw error
          await new Promise(resolve=>setTimeout(resolve,2000))
        }
      }
      console.log('Both active Production versions match this release attempt. No traffic changed by verification.')
    }else throw Error('PRODUCTION_ROLLBACK_MODE')
  }catch(error){
    const code=/^PRODUCTION_ROLLBACK_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'PRODUCTION_ROLLBACK_LOCAL_STATE'
    console.error('::error::'+code+'; do not infer a safe rollback or override a changed Production deployment.')
    process.exitCode=1
  }
}
