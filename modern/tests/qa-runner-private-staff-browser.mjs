import {execFileSync,spawn} from 'node:child_process'
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename,resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {createClient} from '@supabase/supabase-js'
import {createServerClient,parseCookieHeader} from '@supabase/ssr'
import {Miniflare,convertV4MiniflareOptions} from 'miniflare'
import {chromium} from 'playwright'
import {assertRehearsalBuildScope,releaseTopology} from '../scripts/standalone-release-plan.mjs'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
import {inspectHostedStaffBrowser} from './hosted-native-browser-proof.mjs'
import {inspectHostedNativeStaff} from './hosted-native-staff-proof.mjs'
import {qaDraftScope} from './hosted-native-qa-draft-boundary.mjs'
import {cleanHostedQaDraft,inspectHostedQaDraft} from './hosted-native-qa-draft-proof.mjs'
import {cleanHostedStaff,hostedStaffFixture,hostedStaffSecret,provisionHostedStaff} from './hosted-native-staff-fixture.mjs'
import {assertHostedOfflineChatAbsent,cleanHostedOfflineChat,createHostedOfflineChat,hostedOfflineChatFixture} from './hosted-offline-chat-fixture.mjs'
import {offlineChatScopedRead,proveHostedOfflineChat} from './hosted-offline-chat-browser.mjs'

import {headProofReadOnlyEnv,inspectHeadFixture,inspectHostedNativeHead} from './hosted-native-head-proof.mjs'

const fail=(ok,tag)=>{if(!ok)throw Error('RUNNER_STAFF_BROWSER_'+tag)}
const tag=e=>/^(?:RUNNER_STAFF_BROWSER|HOSTED_NATIVE_HEAD|HOSTED_NATIVE_BROWSER|HOSTED_NATIVE_DRAFT|HOSTED_NATIVE_STAFF|HOSTED_STAFF_FIXTURE|HOSTED_OFFLINE_FIXTURE|HOSTED_OFFLINE_BROWSER)_[A-Z_0-9]{1,60}$/.test(e?.message??'')?e.message:'RUNNER_STAFF_BROWSER_UNEXPECTED'
const env=process.env,modern=resolve(import.meta.dirname,'..')
const {GITHUB_RUN_ID:run,GITHUB_RUN_ATTEMPT:attempt,QA_VALIDATED_SHA:sha}=env
const portal=env.QA_RUNNER_PORTAL||'staff'
const bookingMode=env.QA_RUNNER_BOOKING==='true'
const offlineMode=env.QA_RUNNER_OFFLINE==='true'
const headMode=env.QA_RUNNER_HEAD==='true'
const fixture=hostedStaffFixture(run,attempt,sha,portal)
const offlinePeer=offlineMode?hostedStaffFixture(run,attempt,sha,'staff','offline-peer'):null
const tmp=env.RUNNER_TEMP
let phase='scope'
try{
 fail(env.UPT_PRIVATE_RUNNER_BROWSER==='1'&&env.GITHUB_ACTIONS==='true'&&env.GITHUB_REF==='refs/heads/main'&&
  env.GITHUB_EVENT_NAME==='workflow_run'&&env.GITHUB_REPOSITORY==='denkyaan/UpTillDawn-Crew'&&
  env.MAIN_QA_URL===MAIN_QA_DATABASE&&tmp?.startsWith('/')&&env.MAIN_QA_SERVICE_KEY?.length>25&&
  execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()===sha,'SCOPE')
 fail(!bookingMode||portal==='administration','BOOKING_SCOPE')
 fail(!offlineMode||(!bookingMode&&portal==='staff'),'OFFLINE_SCOPE')
 fail(!headMode||(!bookingMode&&!offlineMode&&portal==='staff'&&process.argv[2]===undefined),'HEAD_SCOPE')
 const headPassword=env.MAIN_QA_HEAD_PROOF_PASSWORD
 delete env.MAIN_QA_HEAD_PROOF_PASSWORD
 if(headMode)fail(typeof headPassword==='string'&&headPassword.length>=24,'HEAD_CREDENTIAL')
 const marker=resolve(tmp,'utd-runner-'+portal+'-'+run+'-'+attempt+'.json')
 const fixtureScope=start=>qaDraftScope({run,attempt,userId:fixture.id,start})
 const offlineScope=createdAt=>hostedOfflineChatFixture({actor:fixture,peer:offlinePeer,database:MAIN_QA_DATABASE,createdAt})
 const svc=createClient(MAIN_QA_DATABASE,env.MAIN_QA_SERVICE_KEY,{
  auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
  global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(6000),redirect:'error'})}
 })
 // The management credential is not inherited by Vite, Workerd or Chromium.
 delete env.MAIN_QA_SERVICE_KEY
 const cleanup=async()=>{
  if(!existsSync(marker)){console.log('MAIN_PRIVATE_RUNNER_STAFF_NO_FIXTURE_STARTED');return}
  const receipt=JSON.parse(readFileSync(marker,'utf8'))
  fail(receipt.tag===fixture.tag&&receipt.bookingMode===bookingMode&&Boolean(receipt.offlineMode)===offlineMode,'CLEANUP_SCOPE')
  if(bookingMode)await cleanHostedQaDraft(svc,fixtureScope(receipt.start))
  if(offlineMode){
   fail(receipt.offlinePeerTag===offlinePeer.tag,'PEER_CLEANUP_SCOPE')
   await cleanHostedOfflineChat(svc,offlineScope(receipt.offlineCreatedAt))
   await cleanHostedStaff({database:MAIN_QA_DATABASE,service:svc,fixture:offlinePeer})
  }
  for(let i=0;i<3;i++){
   try{await cleanHostedStaff({database:MAIN_QA_DATABASE,service:svc,fixture});break}
   catch(error){if(i===2)throw error;await delay(1000)}
  }
  console.log('MAIN_PRIVATE_RUNNER_STAFF_CLEANUP_CONFIRMED')
 }
 if(process.argv[2]==='--cleanup'){await cleanup()}
 else{
  phase='build'
  const profile=releaseTopology().main
  if(!bookingMode)assertRehearsalBuildScope(profile,env)
  if(headMode)fail(headProofReadOnlyEnv(profile.vars),'HEAD_RUNTIME')
  const start=new Date(Date.now()+2*86400000).toISOString()
  const offlineCreatedAt=offlineMode?new Date().toISOString():undefined
  const offlineFixture=offlineMode?offlineScope(offlineCreatedAt):null
  const {assets:_unusedAssets,ai:_unusedAI,...backend}=profile
  const bundle=bookingMode?{...backend,main:'tests/hosted-native-qa-draft-worker.mjs',vars:{...backend.vars,
   UPT_MIGRATION_ALLOW_WRITES:'true',QA_RUN:run,QA_ATTEMPT:attempt,QA_USER_ID:fixture.id,QA_START:start}}:profile
  fail(env.MINIFLARE_WORKERD_PATH&&existsSync(env.MINIFLARE_WORKERD_PATH),'WORKERD')
  const scratch=mkdtempSync(resolve(tmpdir(),'utd-real-qa-runner-'))
  const config=resolve(modern,'.runner-private-'+run+'-'+attempt+'.json')
  const assets='http://127.0.0.1:4179'
  // Vite is reachable only from this ephemeral CI runner. Browser requests
  // to real Main are additionally blocked by its host resolver.
  let preview,worker,browser,primary
  try{
   writeFileSync(config,JSON.stringify(bundle),{flag:'wx'})
   try{
    execFileSync(process.execPath,[resolve(modern,'node_modules/wrangler/bin/wrangler.js'),
     'deploy','--dry-run','--config',config,'--outdir',scratch],{
     cwd:modern,timeout:65000,env:{...env,WRANGLER_SEND_METRICS:'false'},stdio:'pipe'})
   }finally{rmSync(config,{force:true})}
   if(!bookingMode){
   preview=spawn(process.execPath,[resolve(modern,'node_modules/vite/bin/vite.js'),
    'preview','--host','127.0.0.1','--port','4179','--strictPort'],{cwd:modern,stdio:'ignore'})
   let staticsReady=false
   for(let i=0;i<24;i++){
    const response=await fetch(assets+'/login/staff',{signal:AbortSignal.timeout(1000),redirect:'error'}).catch(()=>null)
    if(response?.ok){staticsReady=true;await response.body?.cancel();break}
    await delay(250)
   }
   fail(staticsReady,'ASSETS')
   }
   const asset=request=>{
    const url=new URL(request.url)
    fail(url.origin===MAIN_ORIGIN&&request.method==='GET','ASSET_SCOPE')
    return fetch(assets+url.pathname+url.search,{headers:{Accept:request.headers.get('accept')??'text/html'},
     signal:AbortSignal.timeout(8000),redirect:'error'})
   }
   // Wrangler dry-run uses the source entrypoint basename. The private
   // draft Worker has a different filename than the ordinary app Worker.
   const compiled=resolve(scratch,basename(bundle.main).replace(/\.[cm]?[jt]sx?$/i,'.js'))
   fail(existsSync(compiled),'BUNDLE_ENTRY')
   worker=new Miniflare(convertV4MiniflareOptions({workers:[{
    name:profile.name,modules:true,modulesRoot:scratch,scriptPath:compiled,
    compatibilityDate:profile.compatibility_date,compatibilityFlags:profile.compatibility_flags,
    bindings:bundle.vars,...(bookingMode?{}:{serviceBindings:{ASSETS:asset}}),
    outboundService:async request=>{
     let u=new URL(request.url)
     fail(u.origin===MAIN_QA_DATABASE,'WORKER_OUTBOUND_SCOPE')
     if(headMode&&!(
      request.method==='POST'&&(
       u.pathname==='/auth/v1/token'&&u.searchParams.get('grant_type')==='password'||
       ['/rest/v1/rpc/upt_current_profile','/rest/v1/rpc/upt_current_is_owner','/rest/v1/rpc/upt_set_admin_role_mode',
        '/rest/v1/rpc/upt_admin_login_success','/rest/v1/rpc/upt_current_session_context'].includes(u.pathname)&&!u.search
      )||request.method==='GET'&&u.pathname==='/auth/v1/user'&&!u.search
     ))return Response.json({blocked:true},{status:403})
     if(offlineMode){
      const scope=offlineChatScopedRead(u.href,request.method,offlineFixture)
      if(scope.kind==='empty')return Response.json([])
      if(scope.kind==='read')u=new URL(scope.url)
      if(scope.kind==='deny')return Response.json({blocked:true},{status:403})
      // Chat writes are sent only by Chromium via the separately bound guard.
      if(u.pathname==='/rest/v1/rpc/upt_send_chat_message_operation_v2')
       return Response.json({blocked:true},{status:403})
     }
     const headers=new Headers(request.headers)
     headers.delete('host');headers.delete('content-length')
     const bookingRequest=bookingMode&&u.pathname==='/rest/v1/admin_artist_bookings'&&
      ['GET','POST','PATCH'].includes(request.method)
     try{
      const response=await fetch(new Request(u,{method:request.method,headers,body:request.body,duplex:'half',
       signal:AbortSignal.timeout(8000),redirect:'error'}))
      if(offlineMode&&u.pathname==='/rest/v1/chat_channels'){
       const body=await response.clone().json().catch(()=>null)
       console.log('MAIN_PRIVATE_RUNNER_OFFLINE_CHANNEL_READ '+JSON.stringify({
        status:response.status,oneExactChannel:Array.isArray(body)&&body.length===1&&body[0]?.id===offlineFixture.channel}))
      }
      if(bookingRequest){
       const code=response.ok?null:(await response.clone().json().catch(()=>null))?.code
       const safeCode=typeof code==='string'&&/^(?:PGRST[0-9]{3}|[0-9]{2}[0-9A-Z]{3}|P0001)$/.test(code)?code:'UNCLASSIFIED'
       const reading=request.method==='GET'&&response.ok
       const shape=reading?await response.clone().json().then(value=>
        Array.isArray(value)?(value.length===1?'SINGLE_ARRAY':value.length===0?'EMPTY_ARRAY':'MANY_ARRAY'):
        value&&typeof value==='object'?'OBJECT':'NON_ROW',()=> 'DECODE_FAILURE'):null
       console.log('MAIN_PRIVATE_RUNNER_BOOKING_DB '+request.method+' '+response.status+
        (response.ok?(shape?' '+shape:''):' '+safeCode))
      }
      return response
     }catch(error){
      if(bookingRequest)console.log('MAIN_PRIVATE_RUNNER_BOOKING_DB '+request.method+' TRANSPORT_FAILURE')
      throw error
     }
    }
   }]}))
   const localApp={fetch:async request=>{
    const u=new URL(request.url)
    fail(u.origin===MAIN_ORIGIN,'APP_SCOPE')
    if(!u.pathname.startsWith('/api/')){fail(!bookingMode,'BOOKING_HTTP_SCOPE');return asset(request)}
    // Preserve the caller's redirect policy. Following the native 303 here
    // consumes the login response before its host-only cookies are verified.
    const options={method:request.method,headers:Object.fromEntries(request.headers),redirect:request.redirect}
    if(request.body)options.body=Buffer.from(await request.arrayBuffer())
    return worker.dispatchFetch(request.url,options)
   }}
   const readIssuedToken=async cookie=>{
    const reader=createServerClient(MAIN_QA_DATABASE,profile.vars.SUPABASE_ANON_KEY,{
     global:{fetch:async()=>{throw Error('RUNNER_STAFF_BROWSER_UNEXPECTED_REFRESH')}},
     cookies:{getAll:()=>parseCookieHeader(cookie),setAll:()=>{}}
    })
    const {data,error}=await reader.auth.getSession()
    fail(!error,'COOKIE_DECODE')
    return data?.session?.access_token
   }
   if(headMode){
    phase='signed-head'
    const expectedId=await inspectHeadFixture(svc)
    const evidence=await inspectHostedNativeHead({binding:localApp,password:headPassword,expectedId,readIssuedToken,
     verifyHeadUnchanged:async()=>await inspectHeadFixture(svc)===expectedId,
     endOnlyThisSession:async token=>{
      const response=await fetch(MAIN_QA_DATABASE+'/auth/v1/logout?scope=local',{method:'POST',
       headers:{Authorization:'Bearer '+token,apikey:profile.vars.SUPABASE_ANON_KEY},signal:AbortSignal.timeout(6000),
       redirect:'error'})
      await response.body?.cancel()
      return response.ok
     }})
    console.log('MAIN_PRIVATE_RUNNER_HEAD_EVIDENCE '+JSON.stringify({sha,...evidence,cloudflareEdgeVerified:false,
     makerLoginVerified:false,mainCutoverAllowed:false,productionTouched:false}))
   }else{
   phase='fixture'
   const existing=await svc.auth.admin.getUserById(fixture.id)
   fail(existing.error?.status===404&&!existing.data?.user,'FIXTURE_COLLISION')
   if(offlineMode){
    const peer=await svc.auth.admin.getUserById(offlinePeer.id)
    fail(peer.error?.status===404&&!peer.data?.user,'PEER_COLLISION')
    await assertHostedOfflineChatAbsent(svc,offlineFixture)
   }
   writeFileSync(marker,JSON.stringify({tag:fixture.tag,bookingMode,start,offlineMode,offlineCreatedAt,offlinePeerTag:offlinePeer?.tag}),{mode:0o600,flag:'wx'})
   const password=hostedStaffSecret()
   await provisionHostedStaff({database:MAIN_QA_DATABASE,service:svc,fixture,password})
   if(offlineMode){
    await provisionHostedStaff({database:MAIN_QA_DATABASE,service:svc,fixture:offlinePeer,password:hostedStaffSecret()})
    await createHostedOfflineChat(svc,offlineFixture)
   }
   if(bookingMode){
    phase='booking'
    const scope=fixtureScope(start)
    const result=await inspectHostedNativeStaff({binding:localApp,run,attempt,email:fixture.email,password,
     id:fixture.id,readIssuedToken,portal,duringSigned:async({cookie,token})=>{
      const actor=createClient(MAIN_QA_DATABASE,profile.vars.SUPABASE_ANON_KEY,{global:{headers:{Authorization:'Bearer '+token}},
       auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
      const lookup=(table,columns)=>async where=>{
       let query=actor.from(table).select(columns)
       for(const [key,value]of Object.entries(where))query=query.eq(key,value)
       const {data,error}=await query.maybeSingle()
       fail(!error,'BOOKING_READ');return data
      }
      return inspectHostedQaDraft({binding:localApp,scope,cookie,
       lookupOwnedDraft:lookup('events','id,created_by,status,name'),
       lookupOwnedBooking:lookup('admin_artist_bookings','id,event_id,created_by,status,artist_name,fee_amount,rider_notes,internal_notes,agency_contact_id')})
     }})
    fail(result.nativeDraftCreated&&result.nativeDraftEdited&&result.remainingUnpublished&&result.nativeBookingCreated&&result.nativeBookingNegotiated,'BOOKING_EVIDENCE')
    console.log('MAIN_PRIVATE_RUNNER_BOOKING_EVIDENCE '+JSON.stringify({sha,portal,scope:'local-workerd-with-real-main-qa',
     ownedDraftCreatedAndRenamed:true,ownedBookingCreatedAndNegotiated:true,remainedUnpublished:true,
     cloudflareEdgeVerified:false,mainCutoverAllowed:false,productionTouched:false}))
   }else{
   phase='launch'
   browser=await chromium.launch({args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE '+new URL(MAIN_QA_DATABASE).hostname]})
   const results=[]
   for(const mobile of offlineMode?[false]:[false,true]){
    phase=offlineMode?'offline':mobile?'mobile':'desktop'
    try{
     await inspectHostedStaffBrowser({browser,privateApp:localApp,run,attempt,id:fixture.id,password,
      readIssuedToken,mobile,runnerReload:true,portal,
      afterSignedBrowser:offlineMode?async({context,page,token})=>
       proveHostedOfflineChat({context,page,token,anonKey:profile.vars.SUPABASE_ANON_KEY,service:svc,fixture:offlineFixture}):undefined})
     results.push(true);console.log('MAIN_PRIVATE_RUNNER_STAFF_DEVICE '+phase+' PASS')
    }catch(error){results.push(false);console.log('MAIN_PRIVATE_RUNNER_STAFF_DEVICE '+phase+' '+tag(error))}
   }
   fail(results.every(x=>x===true),'DEVICE')
   if(offlineMode)console.log('MAIN_PRIVATE_RUNNER_OFFLINE_EVIDENCE '+JSON.stringify({sha,portal,
    scope:'private-chromium-with-real-main-qa-synthetic-private-pair',queuedWhileOffline:true,exactlyOnceAfterReconnect:true,
    queueCleared:true,secondReconnectNoDuplicate:true,cloudflareEdgeVerified:false,mainCutoverAllowed:false,productionTouched:false}))
   else console.log('MAIN_PRIVATE_RUNNER_STAFF_EVIDENCE '+JSON.stringify({sha,portal,scope:'local-chromium-workerd-with-real-main-qa',
    desktop:true,mobile:true,refreshBoth:true,cloudflareEdgeVerified:false,mainCutoverAllowed:false,productionTouched:false}))
   }
   }
  }catch(error){primary=error;throw error}
  finally{
   await browser?.close().catch(()=>{});await worker?.dispose().catch(()=>{});preview?.kill()
   rmSync(scratch,{recursive:true,force:true})
   try{if(!headMode)await cleanup()}catch(error){console.error('MAIN_PRIVATE_RUNNER_STAFF_CLEANUP_FAILED '+tag(error));if(!primary)throw error}
  }
 }
}catch(error){
 console.error('MAIN_PRIVATE_RUNNER_STAFF '+phase+' '+tag(error))
 process.exitCode=1
}
