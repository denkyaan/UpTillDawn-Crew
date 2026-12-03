// Optional and deliberately isolated: creates two versions of an inert,
// unbound, unroutable test Worker, proves exact 100/0 then removes it.
// This NEVER accepts a real Worker name, app configuration, or data bindings.
import {spawnSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,mkdirSync,rmSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {createRequire} from 'node:module'
import {inertWorkerSource,provePrivateBindingTransport,remoteFixtureConfig} from './main-private-binding-proof.mjs'
import {proveBindingViaWorkflow} from './main-private-workflow-transport.mjs'

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const repo='denkyaan/UpTillDawn-Crew'
const checked=(value,code)=>{if(!value)throw Error('ZERO_PERCENT_DRILL_'+code)}
export function drillConfig({repository,runId,attempt}){
 checked(repository===repo&&/^\d{1,15}$/.test(runId??'')&&/^\d{1,4}$/.test(attempt??''),'SCOPE')
 return Object.freeze({name:'utd-private-zero-'+runId+'-'+attempt,main:'index.mjs',
  compatibility_date:'2026-09-01',workers_dev:false,preview_urls:false,routes:[]})
}

export async function rehearse({repository,runId,attempt,account,token,apply,proveTransport,afterVerifiedCleanup=()=>{},fetchImpl=fetch}){
 const config=drillConfig({repository,runId,attempt})
 checked(/^[a-f0-9]{32}$/i.test(account??'')&&typeof token==='string'&&token.length>15&&
  !/[\s\x00-\x1f\x7f]/.test(token),'CREDENTIALS')
 const endpoint='https://api.cloudflare.com/client/v4/accounts/'+account+'/workers/scripts/'+config.name
 const request=async(path='',method='GET',missingOk=false,body)=>{
  const response=await fetchImpl(endpoint+path,{method,signal:AbortSignal.timeout(11000),redirect:'error',
   headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},
   ...(body?{body:JSON.stringify(body)}:{})})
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
  const privateTransport=proveTransport?await proveTransport(config):undefined
  if(proveTransport)checked(privateTransport?.distinctHostOnlyCookies===true,'PRIVATE_TRANSPORT')
  await noPublicTraffic()
  // Some API schemas still say the minimum is 0.01%, even though the
  // documented version-override feature describes 0%. Confirm the actual
  // account and endpoint preserve literal 0 without risking any Main traffic.
  const versions=[{version_id:prior.version,percentage:100},{version_id:current.version,percentage:0}]
  const created=await request('/deployments','POST',false,{strategy:'percentage',versions})
  const split=(await request('/deployments')).deployments?.[0]
  checked(uuid.test(created.id??'')&&split?.id===created.id&&split.strategy==='percentage'&&split.versions?.length===2&&
   versions.every(v=>split.versions.some(x=>x.version_id===v.version_id&&x.percentage===v.percentage)),'EXACT_ZERO_NOT_SUPPORTED')
  await noPublicTraffic()
  checked(await versionHash(prior)===a&&await versionHash(current)===b,'VERSION_DRIFT')
  result={scope:'private-unrouted-inert-cloudflare-worker',runId,attempt,twoDifferentVersions:true,
   literalZeroPercentAccepted:true,legacyPercentage:100,candidatePercentage:0,privateExposureVerified:true,
   mainAndProductionUntouched:true,mainTrafficChanged:false,...(privateTransport?{privateTransport}:{})}

 }finally{
  // DELETE is scoped to the unique, previously absent fixture only, no force.
  await request('','DELETE',true)
  checked(await request('/settings','GET',true)===null,'CLEANUP')
  afterVerifiedCleanup()
 }
 return {...result,fixtureRemoved:true}
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const dir=mkdtempSync(resolve(tmpdir(),'utd-private-zero-'))
 const env=process.env
 const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
 const cli=resolve(root,'modern/node_modules/wrangler/bin/wrangler.js')
 try{
  checked(env.UPT_PRIVATE_ZERO_PERCENT_DRILL==='true'&&env.GITHUB_ACTIONS==='true'&&env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_EVENT_NAME==='workflow_run','OPT_IN_REQUIRED')
  const result=await rehearse({repository:env.GITHUB_REPOSITORY,runId:env.GITHUB_RUN_ID,attempt:env.GITHUB_RUN_ATTEMPT,
   account:env.CLOUDFLARE_ACCOUNT_ID,token:env.CLOUDFLARE_API_TOKEN,
   apply:(config,operation,value)=>{
    const cfg=resolve(dir,'wrangler.json')
    writeFileSync(cfg,JSON.stringify(config))
    checked(operation==='deploy'&&(value==='a'||value==='b'),'SOURCE')
    writeFileSync(resolve(dir,'index.mjs'),inertWorkerSource(value))
    const args=['deploy','--config',cfg]
    const result=spawnSync(process.execPath,[cli,...args],{cwd:dir,env:{...env,WRANGLER_SEND_METRICS:'false',CI:'true'},timeout:75000,stdio:'ignore'})
    checked(result.status===0,'WRANGLER_'+operation.toUpperCase())
   },afterVerifiedCleanup:()=>console.log("MAIN_PRIVATE_TEST_CLEANUP_CONFIRMED"),
   proveTransport:env.UPT_PRIVATE_BINDING_DRILL==='control-plane'?async(config)=>proveBindingViaWorkflow({
    fixture:config.name,account:env.CLOUDFLARE_ACCOUNT_ID,token:env.CLOUDFLARE_API_TOKEN,
    apply:(worker,source)=>{
     const cfg=resolve(dir,'private-runner.json')
     writeFileSync(cfg,JSON.stringify(worker),{mode:0o600})
     writeFileSync(resolve(dir,worker.main),source,{mode:0o600})
     const deployed=spawnSync(process.execPath,[cli,'deploy','--config',cfg],{
      cwd:dir,env:{...env,WRANGLER_SEND_METRICS:'false',CI:'true'},timeout:75000,stdio:'ignore'})
     checked(deployed.status===0,'WORKFLOW_RUNNER_DEPLOY')
    },report:evidence=>console.log("MAIN_PRIVATE_CONTROL_PLANE_EVIDENCE "+JSON.stringify(evidence))
   }):env.UPT_PRIVATE_BINDING_DRILL==='true'?async(config)=>{
    env.WRANGLER_SEND_METRICS='false'
    const cfg=resolve(dir,'remote-fixture.json')
    writeFileSync(cfg,JSON.stringify(remoteFixtureConfig(config.name)),{mode:0o600})
    const {getPlatformProxy}=createRequire(new URL('../modern/package.json',import.meta.url))('wrangler')
    const proxy=await getPlatformProxy({configPath:cfg,persist:false,remoteBindings:true})
    try{return await provePrivateBindingTransport(proxy.env.DISPOSABLE,evidence=>console.log("MAIN_PRIVATE_TRANSPORT_DIAGNOSTICS "+JSON.stringify(evidence)))}
    finally{await proxy.dispose()}
   }:undefined})
  const evidence=resolve(root,'test-results/main-private-zero-percent-drill/result.json')
  mkdirSync(dirname(evidence),{recursive:true})
  writeFileSync(evidence,JSON.stringify(result,null,2)+'\n',{mode:0o600})
  console.log('MAIN_PRIVATE_ZERO_PERCENT_DRILL '+JSON.stringify(result))
 }catch(error){
  console.error(typeof error?.message==='string'&&/^(?:ZERO_PERCENT_DRILL|PRIVATE_BINDING|PRIVATE_WORKFLOW)_[A-Z0-9_]+$/.test(error.message)?error.message:'ZERO_PERCENT_DRILL_UNEXPECTED_FAILURE')
  process.exitCode=1
 }finally{rmSync(dir,{recursive:true,force:true})}
}
