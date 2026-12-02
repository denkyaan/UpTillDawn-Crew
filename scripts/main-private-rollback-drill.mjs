// Optional and deliberately isolated: creates two versions of an inert,
// unbound, unrouteable test Worker, rolls back, verifies readback, removes it.
// This NEVER accepts a real Worker name, app configuration, or data bindings.
import {spawnSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,mkdirSync,rmSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const repo='denkyaan/UpTillDawn-Crew'
const checked=(value,code)=>{if(!value)throw Error('ROLLBACK_DRILL_'+code)}
export function drillConfig({repository,runId,attempt}){
 checked(repository===repo&&/^\d{1,15}$/.test(runId??'')&&/^\d{1,4}$/.test(attempt??''),'SCOPE')
 return Object.freeze({name:'utd-private-rollback-'+runId+'-'+attempt,main:'index.mjs',
  compatibility_date:'2026-09-01',workers_dev:false,preview_urls:false,routes:[]})
}

export async function rehearse({repository,runId,attempt,account,token,apply,fetchImpl=fetch}){
 const config=drillConfig({repository,runId,attempt})
 checked(/^[a-f0-9]{32}$/i.test(account??'')&&typeof token==='string'&&token.length>15&&
  !/[\s\x00-\x1f\x7f]/.test(token),'CREDENTIALS')
 const endpoint='https://api.cloudflare.com/client/v4/accounts/'+account+'/workers/scripts/'+config.name
 const request=async(path='',method='GET',missingOk=false)=>{
  const response=await fetchImpl(endpoint+path,{method,signal:AbortSignal.timeout(11000),redirect:'error',
   headers:{Authorization:'Bearer '+token,Accept:'application/json'}})
  if(missingOk&&response.status===404)return null
  checked(response.ok,'HTTP_'+response.status)
  const data=await response.json()
  checked(data?.success===true,'API_REFUSED')
  return data.result??{}
 }
 const noPublicTraffic=async()=>{
  const flags=await request('/subdomain')
  checked(flags.enabled===false&&flags.previews_enabled===false,'PUBLIC_ROUTE_FLAG')
 }
 const active=async()=>{
  const current=(await request('/deployments')).deployments?.[0]
  checked(uuid.test(current?.id??'')&&current.strategy==='percentage'&&current.versions?.length===1&&
   current.versions[0].percentage===100&&uuid.test(current.versions[0].version_id??''),'ACTIVE_VERSION')
  return {id:current.id,version:current.versions[0].version_id}
 }
 const versionHash=async ({version})=>{
  const result=await request('/versions/'+version)
  const hash=result?.resources?.script?.etag
  checked(result.id===version&&typeof hash==='string'&&/^"?[a-f0-9]{64}"?$/i.test(hash),'VERSION_CONTENT')
  return hash
 }
 // No cleanup is allowed for a name that already existed before this run.
 checked(await request('/settings','GET',true)===null,'NAME_COLLISION')
 let result
 try{
  await apply(config,'deploy','a')
  await noPublicTraffic()
  const prior=await active(),a=await versionHash(prior)
  await apply(config,'deploy','b')
  await noPublicTraffic()
  const current=await active(),b=await versionHash(current)
  checked(prior.id!==current.id&&prior.version!==current.version&&a!==b,'VERSIONS_NOT_DISTINCT')
  await apply(config,'rollback',prior.version)
  await noPublicTraffic()
  const restored=await active(),restoredHash=await versionHash(restored)
  checked(restored.id!==current.id&&restored.id!==prior.id&&restored.version===prior.version&&restoredHash===a,'ROLLBACK_MISMATCH')
  result={scope:'private-unrouted-inert-cloudflare-worker',runId,attempt,twoDifferentVersions:true,
   versionRollbackVerified:true,traffic100PercentPriorVersion:true,privateExposureVerified:true,
   mainAndProductionUntouched:true,mainRollbackRehearsed:false}
 }finally{
  // DELETE is scoped to the unique, previously absent fixture only, no force.
  await request('','DELETE',true)
  checked(await request('/settings','GET',true)===null,'CLEANUP')
 }
 return {...result,fixtureRemoved:true}
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const dir=mkdtempSync(resolve(tmpdir(),'utd-private-rollback-'))
 const env=process.env
 const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
 const cli=resolve(root,'modern/node_modules/wrangler/bin/wrangler.js')
 try{
  checked(env.UPT_PRIVATE_ROLLBACK_DRILL==='true','OPT_IN_REQUIRED')
  const result=await rehearse({repository:env.GITHUB_REPOSITORY,runId:env.GITHUB_RUN_ID,attempt:env.GITHUB_RUN_ATTEMPT,
   account:env.CLOUDFLARE_ACCOUNT_ID,token:env.CLOUDFLARE_API_TOKEN,
   apply:(config,operation,value)=>{
    const cfg=resolve(dir,'wrangler.json')
    writeFileSync(cfg,JSON.stringify(config))
    let args
    if(operation==='deploy'){
     checked(value==='a'||value==='b','SOURCE')
     writeFileSync(resolve(dir,'index.mjs'),"export default {fetch(){return new Response('private rollback fixture "+value+"')}}\n")
     args=['deploy','--config',cfg]
    }else{
     checked(operation==='rollback'&&uuid.test(value),'ROLLBACK_INPUT')
     args=['rollback',value,'--config',cfg,'--message','Private release-recovery rehearsal']
    }
    const result=spawnSync(process.execPath,[cli,...args],{cwd:dir,env:{...env,WRANGLER_SEND_METRICS:'false',CI:'true'},timeout:75000,stdio:'ignore'})
    checked(result.status===0,'WRANGLER_'+operation.toUpperCase())
   }})
  const evidence=resolve(root,'test-results/main-private-rollback-drill/result.json')
  mkdirSync(dirname(evidence),{recursive:true})
  writeFileSync(evidence,JSON.stringify(result,null,2)+'\n',{mode:0o600})
  console.log('MAIN_PRIVATE_ROLLBACK_DRILL '+JSON.stringify(result))
 }catch(error){
  console.error(typeof error?.message==='string'&&/^ROLLBACK_DRILL_[A-Z0-9_]+$/.test(error.message)?error.message:'ROLLBACK_DRILL_UNEXPECTED_FAILURE')
  process.exitCode=1
 }finally{rmSync(dir,{recursive:true,force:true})}
}
