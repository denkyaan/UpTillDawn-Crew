import {execFileSync} from 'node:child_process'
import {lstatSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {relative,resolve} from 'node:path'
import {inspectMainRollbackTarget} from '../../scripts/main-rollback-target.mjs'
import {parseVersionUpload} from './main-standalone-upload-only.mjs'
import {planWritableMainVars,verifyWritableMainBindings,writableMainReleaseProfile} from './main-writable-release-profile.mjs'
import {sha256Bytes} from './main-standalone-asset-evidence.mjs'

const modern=resolve(import.meta.dirname,'..')
const root=resolve(modern,'..')
const worker='uptilldawn-main'
const sha1=/^[a-f0-9]{40}$/
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const check=(ok,code)=>{if(!ok)throw Error('MAIN_STAFF_TRIAL_CLOUD_'+code)}

export function scopedStaffTrialAssetMap(folder){
 return new Map((function walk(dir){
  return readdirSync(dir).sort().flatMap(name=>{
   const path=resolve(dir,name),stat=lstatSync(path)
   check(!stat.isSymbolicLink()&&(stat.isFile()||stat.isDirectory()),'ASSET_TYPE')
   return stat.isDirectory()?walk(path):[[relative(folder,path),sha256Bytes(readFileSync(path))]]
  })
 })(folder))
}

export function assertScopedTrialRunner({env,commit}){
 check(sha1.test(commit??'')&&env.GITHUB_ACTIONS==='true'&&
  env.GITHUB_REPOSITORY==='denkyaan/UpTillDawn-Crew'&&env.GITHUB_REF==='refs/heads/main'&&
  env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.GITHUB_ACTOR==='denkyaan'&&env.GITHUB_SHA===commit&&env.UPT_MAIN_STAFF_TRIAL_STAGE==='1'&&
  /^\d+$/.test(env.GITHUB_RUN_ID??'')&&/^\d+$/.test(env.GITHUB_RUN_ATTEMPT??''),'RUNNER')
}

export function createScopedTrialCloudOps({env,sourceSha,readClosedFixture,fetchImpl=fetch,exec=execFileSync,now=Date.now}){
 assertScopedTrialRunner({env,commit:sourceSha})
 const {CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token}=env
 check(/^[a-f0-9]{32}$/i.test(account??'')&&typeof token==='string'&&token.length>15&&!/[\s\x00-\x1f\x7f]/.test(token),'CREDENTIALS')
 check(typeof readClosedFixture==='function','FIXTURE_READER')
 const endpoint='https://api.cloudflare.com/client/v4/accounts/'+account+'/workers/scripts/'+worker
 const metadata=async path=>{
  const response=await fetchImpl(endpoint+path,{method:'GET',redirect:'error',signal:AbortSignal.timeout(8000),
   headers:{Authorization:'Bearer '+token,Accept:'application/json'}})
  check(response.ok,'READ_HTTP_'+response.status)
  const data=await response.json()
  check(data?.success===true,'READ_REFUSED')
  return data.result
 }
 const checkHead=()=>{
  const read=(name,args)=>exec(name,args,{cwd:root,encoding:'utf8',timeout:8000,env}).trim()
  check(read('git',['rev-parse','HEAD'])===sourceSha&&read('gh',['api','/repos/denkyaan/UpTillDawn-Crew/git/ref/heads/main','--jq','.object.sha'])===sourceSha,'SOURCE_DRIFT')
 }
 const readCurrent=async ()=>{
  checkHead()
  const target=await inspectMainRollbackTarget({account,token,fetchImpl})
  const [detail,publicRoute]=await Promise.all([metadata('/versions/'+target.versionId),metadata('/subdomain')])
  check(detail?.id===target.versionId&&publicRoute?.enabled===true&&publicRoute?.previews_enabled===false,'ACTIVE_SCOPE')
  const bindings=detail.resources?.bindings
  check(Array.isArray(bindings)&&!bindings.some(x=>typeof x.name!=='string'||x.name.startsWith('UPT_STAFF_REGISTER_')),'ACTIVE_PILOT')
  verifyWritableMainBindings({previous:bindings,candidate:bindings})
  checkHead()
  return {...target,target:'main-standalone',head:sourceSha,bindings}
 }
 let attempted=false
 return {mode:'isolated-upload-only',now,readCurrent,readClosedFixture,
  async uploadInactive({config,assets,bundle,expectedBaseline}){
   check(!attempted,'UPLOAD_ALREADY_ATTEMPTED')
   const normal=writableMainReleaseProfile().config
   const keys=['UPT_STAFF_REGISTER_RUNTIME','UPT_STAFF_REGISTER_HTTP_ENABLED','UPT_STAFF_REGISTER_MAIN_TEST_EVENT',
    'UPT_STAFF_REGISTER_MAIN_TEST_OPERATOR','UPT_STAFF_REGISTER_PILOT_EXPIRES_AT']
   const {vars,...settings}=config??{}
   const {vars:ordinaryVars,...ordinarySettings}=normal
   check(JSON.stringify(settings)===JSON.stringify(ordinarySettings)&&
    JSON.stringify(Object.fromEntries(Object.entries(vars??{}).filter(([k])=>!keys.includes(k))))===JSON.stringify(ordinaryVars)&&
    vars.UPT_STAFF_REGISTER_RUNTIME==='main'&&vars.UPT_STAFF_REGISTER_HTTP_ENABLED==='true'&&
    uuid.test(vars.UPT_STAFF_REGISTER_MAIN_TEST_EVENT??'')&&uuid.test(vars.UPT_STAFF_REGISTER_MAIN_TEST_OPERATOR??'')&&
    Number.isFinite(Date.parse(vars.UPT_STAFF_REGISTER_PILOT_EXPIRES_AT))&&Date.parse(vars.UPT_STAFF_REGISTER_PILOT_EXPIRES_AT)>now()&&
    Date.parse(vars.UPT_STAFF_REGISTER_PILOT_EXPIRES_AT)-now()<=30*60*1000,'UPLOAD_SCOPE')
   const dist=resolve(root,'test-results/main-scoped-staff-trial/assets')
   const files=scopedStaffTrialAssetMap(dist)
   check(assets instanceof Map&&files.size===assets.size&&[...files].every(([key,hash])=>assets.get(key)===hash)&&Buffer.isBuffer(bundle),'ASSET_DRIFT')
   const active=await readCurrent()
   check(expectedBaseline?.versionId===active.versionId&&expectedBaseline?.deploymentId===active.deploymentId&&
    expectedBaseline?.scriptEtag===active.scriptEtag,'TRAFFIC_DRIFT')
   const retained=planWritableMainVars(active.bindings)
   const tmp=mkdtempSync(resolve(modern,'.wrangler-staff-trial-'))
   try{
    const isolated=resolve(tmp,'bundle')
    mkdirSync(isolated,{mode:0o700})
    const entry=resolve(isolated,'worker.js'),cfg=resolve(tmp,'wrangler.json'),output=resolve(tmp,'wrangler.jsonl')
    writeFileSync(entry,bundle,{mode:0o600})
    const {$schema,...partial}=config
    writeFileSync(cfg,JSON.stringify({...partial,main:entry,vars:{...retained,...config.vars},
     keep_vars:false,assets:{...config.assets,directory:dist}}),{mode:0o600})
    checkHead()
    const exactAssets=scopedStaffTrialAssetMap(dist)
    check(exactAssets.size===files.size&&[...exactAssets].every(([key,hash])=>files.get(key)===hash),'ASSET_DRIFT')
    attempted=true
    const runtimeEnv={CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_API_TOKEN:token,PATH:env.PATH,
     HOME:env.HOME,CI:'true',WRANGLER_SEND_METRICS:'false',WRANGLER_OUTPUT_FILE_PATH:output}
    try{exec(process.execPath,[resolve(modern,'node_modules/wrangler/bin/wrangler.js'),
     'versions','upload','--config',cfg,'--no-bundle','--tag','main-staff-trial-'+sourceSha.slice(0,12)],
    {cwd:modern,encoding:'utf8',timeout:150000,maxBuffer:4*1024*1024,env:runtimeEnv})}
    catch{check(false,'UPLOAD_UNCONFIRMED')}
    const versionId=parseVersionUpload(readFileSync(output,'utf8'),worker)
    check(uuid.test(versionId??'')&&versionId!==active.versionId,'VERSION')
    const result=await metadata('/versions/'+versionId)
    check(result?.id===versionId&&result.resources?.script?.handlers?.includes('fetch')&&
     result.resources?.script_runtime?.compatibility_date?.slice(0,10)===config.compatibility_date&&
     Array.isArray(result.resources?.bindings),'VERSION_METADATA')
    const after=await readCurrent()
    check(after.versionId===active.versionId&&after.deploymentId===active.deploymentId&&after.scriptEtag===active.scriptEtag,'TRAFFIC_DRIFT')
    return {versionId,worker,bindings:result.resources.bindings,trafficChanged:false,
     configSha256:sha256Bytes(JSON.stringify(config)),assetsSha256:sha256Bytes(JSON.stringify([...files])),workerSha256:sha256Bytes(bundle)}
   }finally{rmSync(tmp,{recursive:true,force:true})}
  }}
}
