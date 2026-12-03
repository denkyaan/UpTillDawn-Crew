import {execFileSync,spawnSync} from 'node:child_process'
import {existsSync,readFileSync,writeFileSync,rmSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {createClient} from '@supabase/supabase-js'
import {releaseTopology} from '../scripts/standalone-release-plan.mjs'
import {MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
import {cleanHostedStaff,hostedStaffFixture,hostedStaffSecret,provisionHostedStaff} from './hosted-native-staff-fixture.mjs'

const env=process.env,modern=resolve(import.meta.dirname,'..')
const check=(x,tag)=>{if(!x)throw Error('HOSTED_STAFF_CLOUD_'+tag)}
const run=env.GITHUB_RUN_ID||'',attempt=env.GITHUB_RUN_ATTEMPT||'',sha=env.QA_VALIDATED_SHA||''
const className='PrivateStaffAuthentication',terminal=['complete','errored','terminated']
import {cleanHostedQaDraft} from './hosted-native-qa-draft-proof.mjs'
import {qaDraftScope} from './hosted-native-qa-draft-boundary.mjs'
const resultKeys=['directForm','canonicalPortalRedirect','hostOnlySessionCookie','expectedPortalRead','nativeLogout']
let step='scope'
try{
 check(env.UPT_PRIVATE_STAFF_AUTH==='1'&&env.GITHUB_ACTIONS==='true'&&env.GITHUB_REF==='refs/heads/main'&&
  env.GITHUB_EVENT_NAME==='workflow_run'&&env.GITHUB_REPOSITORY==='denkyaan/UpTillDawn-Crew'&&
  env.MAIN_QA_URL===MAIN_QA_DATABASE&&/^[a-f0-9]{32}$/i.test(env.CLOUDFLARE_ACCOUNT_ID||'')&&
  typeof env.CLOUDFLARE_API_TOKEN==='string'&&env.CLOUDFLARE_API_TOKEN.length>15&&
  typeof env.MAIN_QA_SERVICE_KEY==='string'&&env.MAIN_QA_SERVICE_KEY.length>25&&
  typeof env.RUNNER_TEMP==='string'&&env.RUNNER_TEMP.startsWith('/'),'SCOPE')
 check(execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()===sha,'SHA')
 const portal=env.QA_HOSTED_PORTAL||'staff',draftMode=env.QA_PRIVATE_DRAFT==='true',recoveryMode=env.QA_PRIVATE_RECOVERY==='true',browserMode=env.QA_PRIVATE_BROWSER==='true'
 check(!browserMode||(!draftMode&&!recoveryMode&&portal==='staff'),'BROWSER_SCOPE')
 check(!recoveryMode||(!draftMode&&portal==='staff'),'RECOVERY_SCOPE')
 check(!draftMode||portal==='administration','DRAFT_ROLE')
 const keys=browserMode?['desktopPrivateChromium','mobilePrivateChromium','standaloneFormBoth','signedRefreshBoth']:draftMode?[...resultKeys,'nativeDraftCreated','nativeDraftEdited','remainingUnpublished']:
  recoveryMode?[...resultKeys,'canonicalRecoveryCallback','tokenOneUse','passwordChanged','resetSessionCleared','oldPasswordRejected','newPasswordSignedIn']:resultKeys
 const fixture=hostedStaffFixture(run,attempt,sha,portal)
 const app='utd-private-'+(draftMode?'draft':recoveryMode?'recovery':browserMode?'browser':portal)+'-'+run+'-'+attempt, runner=app+'-runner'
 const marker=resolve(env.RUNNER_TEMP,app+'.json')
 const svc=createClient(MAIN_QA_DATABASE,env.MAIN_QA_SERVICE_KEY,{
  auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
  global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(6000),redirect:'error'})}
 })
 const base='https://api.cloudflare.com/client/v4/accounts/'+env.CLOUDFLARE_ACCOUNT_ID
 const appPath='/workers/scripts/'+app, runnerPath='/workers/scripts/'+runner
 const wf='/workflows/'+runner,inst=wf+'/instances/staff-proof'
 const statuses=async(path,method='GET',body)=>{
  const response=await fetch(base+path,{method,signal:AbortSignal.timeout(6000),redirect:'error',
   headers:{Authorization:'Bearer '+env.CLOUDFLARE_API_TOKEN,Accept:'application/json',
    ...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})})
  if(response.status===404){check(['GET','DELETE'].includes(method),'HTTP_404');return null}
  check(response.ok,'HTTP_'+response.status)
  const data=await response.json()
  check(data?.success===true,'CLOUD_API')
  return data.result??{}
 }
 const noPublic=async path=>{
  const flags=await statuses(path+'/subdomain')
  check(flags?.enabled===false&&flags?.previews_enabled===false,'PUBLIC_ROUTE')
 }
 const clean=async()=>{
  const receipt=JSON.parse(readFileSync(marker,'utf8'))
  check(receipt.tag===fixture.tag&&receipt.draftMode===draftMode&&receipt.recoveryMode===recoveryMode&&receipt.browserMode===browserMode,'CLEANUP_SCOPE')
  const failures=[]
  const each=async(name,fun)=>{try{await fun()}catch{failures.push(name)}}
  await each('workflow',async()=>{
   const status=await statuses(wf)
   if(status!==null&&status.is_deleted!==1){
    check(status.script_name===runner&&status.class_name===className,'WORKFLOW_DRIFT')
    const i=await statuses(inst)
    if(i&&!terminal.includes(i.status))await statuses(inst+'/status','PATCH',{status:'terminate'})
    await statuses(wf,'DELETE')
    const gone=await statuses(wf)
    check(gone===null||gone.is_deleted===1,'WORKFLOW_CLEANUP')
   }
  })
  for(const path of [runnerPath,appPath])await each('worker',async()=>{
   await statuses(path,'DELETE')
   check(await statuses(path+'/settings')===null,'WORKER_CLEANUP')
  })
  let draftClean=!draftMode
  if(draftMode)await each('draft',async()=>{
   const scope=qaDraftScope({run,attempt,userId:fixture.id,start:receipt.start})
   draftClean=await cleanHostedQaDraft(svc,scope)
  })
  if(draftClean)await each('identity',async()=>cleanHostedStaff({database:MAIN_QA_DATABASE,service:svc,fixture}))
  check(!failures.length,'CLEANUP_UNVERIFIED')
  console.log('MAIN_PRIVATE_STAFF_CLEANUP_CONFIRMED')
 }
 if(process.argv.includes('--cleanup')){
  if(existsSync(marker))await clean()
  else console.log('MAIN_PRIVATE_STAFF_CLEANUP_NO_FIXTURE_STARTED')
 }else{
  step='preflight'
  const inventory=await Promise.all([statuses(appPath+'/settings'),statuses(runnerPath+'/settings'),statuses(wf),svc.auth.admin.getUserById(fixture.id)])
  check(inventory.slice(0,3).every(x=>x===null)&&inventory[3].error?.status===404&&!inventory[3].data?.user,'COLLISION')
  const start=new Date(Date.now()+2*86400000).toISOString()
  writeFileSync(marker,JSON.stringify({tag:fixture.tag,draftMode,recoveryMode,browserMode,start}),{mode:0o600,flag:'wx'})
  const password=hostedStaffSecret()
  const profile=releaseTopology().main
  const {assets:_unusedAssets,ai:_unusedAI,...backend}=profile
  const wrangler=resolve(modern,'node_modules/wrangler/bin/wrangler.js')
  const workerConfig=resolve(modern,'.'+app+'.json')
  const childEnv={...env,WRANGLER_SEND_METRICS:'false'}
  delete childEnv.MAIN_QA_SERVICE_KEY
  function deploy(config){
   writeFileSync(workerConfig,JSON.stringify(config),{flag:'wx',mode:0o600})
   try{
    const reply=spawnSync(process.execPath,[wrangler,'deploy','--config',workerConfig],{
     cwd:modern,env:childEnv,timeout:65000,stdio:'ignore'})
    check(reply.status===0,'WRANGLER_DEPLOY')
   }finally{rmSync(workerConfig,{force:true})}
  }
  let passed,cleaned=false
  try{
   step='app'
   const cfg=browserMode?{...backend,main:'tests/hosted-native-browser-app.mjs',assets:profile.assets}:draftMode?{...backend,main:'tests/hosted-native-qa-draft-worker.mjs',vars:{...backend.vars,
    UPT_MIGRATION_ALLOW_WRITES:'true',QA_RUN:run,QA_ATTEMPT:attempt,QA_USER_ID:fixture.id,QA_START:start}}:backend
   deploy({...cfg,name:app,routes:[]})
   await noPublic(appPath)
   step='runner'
   deploy({name:runner,main:browserMode?'tests/hosted-native-browser-runner.mjs':'tests/hosted-native-staff-runner.mjs',compatibility_date:profile.compatibility_date,
    compatibility_flags:profile.compatibility_flags,workers_dev:false,preview_urls:false,routes:[],
    services:[{binding:'STANDALONE',service:app}],...(browserMode?{browser:{binding:'QA_BROWSER'}}:{}),vars:{STAFF_ID:fixture.id,STAFF_RUN:run,
     STAFF_ATTEMPT:attempt,QA_PORTAL:portal,QA_WRITE_DRAFT:String(draftMode),QA_RECOVERY_MODE:String(recoveryMode),QA_START:start,QA_PUBLIC_KEY:profile.vars.SUPABASE_ANON_KEY}})
   await noPublic(runnerPath)
   step='runner-secret'
   await statuses(runnerPath+'/secrets','PUT',{name:'QA_PASSWORD',type:'secret_text',text:password})
   await noPublic(runnerPath)
   step='provision'
   await provisionHostedStaff({database:MAIN_QA_DATABASE,service:svc,fixture,password})
   if(recoveryMode){
    step='recovery-token'
    // generateLink does not send SMTP mail. Keep its one-use hash and the
    // new QA password only in the short-lived private runner secret.
    const link=await svc.auth.admin.generateLink({type:'recovery',email:fixture.email})
    const recoverySecret=link.data?.properties?.hashed_token
    check(!link.error&&link.data?.user?.id===fixture.id&&typeof recoverySecret==='string'&&
     /^[A-Za-z0-9_-]{20,256}$/.test(recoverySecret),'RECOVERY_FIXTURE')
    await statuses(runnerPath+'/secrets','PUT',{name:'QA_RECOVERY',type:'secret_text',
     text:JSON.stringify({recoverySecret,newPassword:hostedStaffSecret()})})
    await noPublic(runnerPath)
   }
   step='register'
   const def=await statuses(wf,'PUT',{class_name:className,script_name:runner})
   check(def?.script_name===runner&&def.class_name===className,'WORKFLOW_REGISTRATION')
   step='instance'
   check((await statuses(wf+'/instances','POST',{instance_id:'staff-proof'}))?.id==='staff-proof','INSTANCE')
   for(let i=0;i<(browserMode?50:36);i++){
    const current=await statuses(inst)
    if(current?.status==='complete'){
     check(typeof current.output==='string'&&current.output.length<=1024,'EVIDENCE_SHAPE')
     let value=JSON.parse(current.output);if(typeof value==='string')value=JSON.parse(value)
     if(typeof value?.failure==='string'&&/^HOSTED_NATIVE_(?:STAFF|DRAFT|RECOVERY|BROWSER)_[A-Z_]{1,60}$/.test(value.failure))throw Error(value.failure)
     check(Object.keys(value??{}).length===keys.length&&keys.every(key=>value[key]===true),'EVIDENCE')
     passed=true;break
    }
    check(!terminal.includes(current?.status),'INSTANCE_FAILED')
    await delay(2000)
   }
   check(passed,'TIMEOUT')
  }finally{await clean();cleaned=true}
  const out=resolve(modern,'../test-results/private-staff-hosted/evidence.json')
  mkdirSync(resolve(out,'..'),{recursive:true})
  const result={sha,scope:browserMode?'hosted-private-chromium-staff-shell-only':draftMode?'hosted-private-owned-unpublished-draft-only':recoveryMode?'hosted-private-staff-password-recovery-no-email':'hosted-private-standalone-operational-auth-backend-only',portal,passed,cleaned,
   nativeForm:true,exactPortalRole:true,signedCookieRead:true,logout:true,legacyBindingUsed:false,
   ...(browserMode?{desktopPrivateChromium:true,mobilePrivateChromium:true,signedRefreshBoth:true}:{}),
   publicRoute:false,productionTouched:false,appCutoverAllowed:false,
   ...(draftMode?{fixtureOnlyDraftCreatedAndRenamed:true,remainedUnpublished:true,draftIndependentlyRemoved:true}:{}),
   ...(recoveryMode?{canonicalRecoveryCallback:true,tokenOneUse:true,passwordChanged:true,resetSessionCleared:true,
    oldPasswordRejected:true,newPasswordSignedIn:true,actualEmailDelivered:false}:{})}
  writeFileSync(out,JSON.stringify(result,null,2)+'\n',{mode:0o600})
  console.log('MAIN_PRIVATE_STAFF_HOSTED_EVIDENCE '+JSON.stringify(result))
 }
}catch(error){
 const tag=String(error?.message??'')
 console.error('HOSTED_STAFF_QA '+step+' '+(/^(HOSTED_STAFF_(CLOUD|FIXTURE)|HOSTED_NATIVE_(?:STAFF|DRAFT|RECOVERY|BROWSER))_[A-Z_0-9]{1,60}$/.test(tag)?tag:'UNEXPECTED'))
 process.exitCode=1
}
