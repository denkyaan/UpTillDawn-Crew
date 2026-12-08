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

export async function confirmAliasBaseline({read,release,baseline}){
  requireState(baseline?.contract===1&&['sha','runId','attempt'].every(k=>baseline[k]===release[k])&&
    workers.every(worker=>[baseline.workers?.[worker]?.deployment,baseline.workers?.[worker]?.version]
      .every(value=>typeof value==='string'&&uuid.test(value))),'BASELINE_IDENTITY')
  const prior=baseline.workers.crew
  await confirmDeployable(read,'crew',prior)
  requireState(equal(prior,await activeVersion(read,'crew')),'ALIAS_CHANGED_SINCE_BASELINE')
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
    }else throw Error('PRODUCTION_ROLLBACK_MODE')
  }catch(error){
    const code=/^PRODUCTION_ROLLBACK_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'PRODUCTION_ROLLBACK_LOCAL_STATE'
    console.error('::error::'+code+'; do not infer a safe rollback or override a changed Production deployment.')
    process.exitCode=1
  }
}
