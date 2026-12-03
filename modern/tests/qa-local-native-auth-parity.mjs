// Actual source Next HTTP vs generated native authentication source against
// the same disposable Supabase. Do not change the deployed runtime scope.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {createServerClient,parseCookieHeader} from '@supabase/ssr'
import {executeOriginalAuth} from '../src/api/native-auth.generated.mjs'
import {NextRequest,NextResponse,withNativeAuth,cookies} from '../src/api/native-auth-context.ts'
import {isNativeAuthProject,nativeRuntimeScope,MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
import app from '../src/api/worker.ts'
import {encode} from '../../lib/migration/wire.ts'
import {parseIdentity,isActive} from '../src/shared/identity.ts'
import {proveLocalSignupApproval} from './qa-local-signup-approval.mjs'
import {proveRecoveryCallback} from './qa-local-recovery-callback.mjs'
import {proveProviderConsent} from './qa-local-native-provider-consent.mjs'
const dbUrl='http://127.0.0.1:54321',source='http://127.0.0.1:3000',native='http://127.0.0.1:4176'
const key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY||'',password=process.env.BOT_TEST_PASSWORD||''
assert.equal(process.env.BOT_SUPABASE_URL,dbUrl)
assert.equal(process.env.BOT_DB_URL,'postgresql://postgres:postgres@127.0.0.1:54322/postgres')
assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL,dbUrl)
assert.equal(process.env.NEXT_PUBLIC_APP_URL,source)
assert.ok(key&&key!==process.env.BOT_SERVICE_ROLE_KEY&&password.length>=24)
assert.equal(isNativeAuthProject(native,dbUrl),false)
assert.equal(nativeRuntimeScope({SUPABASE_URL:dbUrl,UPT_MIGRATION_RUNTIME_TARGET:'main-standalone',UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true'}),null)
const roles=[
 ['head-admin','bot-01-admin-nl','admin',false],['responsible','bot-02-responsible-fr','responsible',false],
 ['staff','bot-03-staff-en','staff',false],['administration','bot-04-staff-de','administration',false],
 ['promotion','bot-05-staff-nl','promotion',false],['left-hand','bot-06-staff-fr','administration',false],
 ['right-hand','bot-07-staff-en','administration',false],['maker','bot-16-maker','admin',true]
]
const fetchBefore=globalThis.fetch
const fixturePublishable='sb_publishable_loopback_rehearsal_only'
const projectCookie='sb-'+new URL(MAIN_QA_DATABASE).hostname.split('.')[0]+'-auth-token'
const standaloneEnv={SUPABASE_URL:MAIN_QA_DATABASE,SUPABASE_ANON_KEY:fixturePublishable,
 UPT_MIGRATION_RUNTIME_TARGET:'main-standalone',UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true',
 UPT_MIGRATION_ALLOW_WRITES:'false'}
let remappedRequests=0
globalThis.fetch=(input,init)=>{
 const url=new URL(input instanceof Request?input.url:String(input))
 if(url.origin===MAIN_QA_DATABASE){
  // The actual Hono Worker sees the exact release origin/project. In this
  // test every project HTTP request is sent only to disposable Supabase.
  // Never authorize an external request or use a real Main credential.
  const req=new Request(input,init)
  const headers=new Headers(req.headers)
  assert.equal(headers.get('apikey'),fixturePublishable)
  headers.set('apikey',key)
  if(headers.get('authorization')==='Bearer '+fixturePublishable)headers.set('authorization','Bearer '+key)
  headers.delete('host')
  remappedRequests++
  return fetchBefore(new Request(dbUrl+url.pathname+url.search,{method:req.method,
   body:req.body,duplex:'half',headers,redirect:'error',
   signal:AbortSignal.any([req.signal,AbortSignal.timeout(10000)])}))
 }
 if(![source,dbUrl].includes(url.origin))throw Error('NONLOCAL_NETWORK_BLOCKED')
 return fetchBefore(input,{...init,redirect:'error',signal:init?.signal||AbortSignal.timeout(10000)})
}
const request=(origin,email,portal,requestOrigin=origin,site='same-origin')=>{
 const body=new FormData();body.set('email',email);body.set('password',password);body.set('portal',portal)
 return new Request(origin+'/api/auth/portal-login',{method:'POST',headers:{Origin:requestOrigin,'Sec-Fetch-Site':site},body})
}
async function nativeLogin(req){
 const env={NODE_ENV:'production',NEXT_PUBLIC_APP_URL:native,NEXT_PUBLIC_SUPABASE_URL:dbUrl,NEXT_PUBLIC_SUPABASE_ANON_KEY:key}
 return withNativeAuth(req,env,async()=>{
  const response=await executeOriginalAuth(new NextRequest(req))
  const headers=new Headers(response.headers)
  ;(await cookies()).appendTo(headers)
  if(response instanceof NextResponse)response.cookies.appendTo(headers)
  return new Response(response.body,{status:response.status,headers})
 })
}
async function verify(response,email,owner,{cookieName,checkSigned}={}){
 const body=await response.json()
 if(response.status!==200||body.success!==true)throw Error('AUTH_RESULT_'+(typeof body.code==='string'&&/^[a-z_]+$/.test(body.code)?body.code:'denied'))
 const cookieLines=response.headers.getSetCookie()
 const jar=new Map(cookieLines.flatMap(line=>parseCookieHeader(line.split(';',1)[0]).map(c=>[c.name,c.value||''])))
 assert.ok([...jar.keys()].some(name=>/^sb-[a-z0-9]+-auth-token(?:\.\d+)?$/i.test(name)))
 const db=createServerClient(dbUrl,key,{...(cookieName?{cookieOptions:{name:cookieName}}:{}),cookies:{getAll:()=>Array.from(jar,([name,value])=>({name,value})),setAll:changes=>{for(const c of changes)jar.set(c.name,c.value)}}})
 try{
  const {data:{user},error}=await db.auth.getUser()
  assert.ifError(error);assert.equal(user?.email,email)
  const ctx=await db.rpc('upt_current_session_context')
  assert.ifError(ctx.error)
  const identity=parseIdentity(ctx.data?.[0])
  assert.ok(identity&&identity.id===user.id&&isActive(identity))
  assert.equal(identity.is_owner,owner)
  const workspace=jar.get('uptilldawn-last-workspace')
  assert.ok(workspace?.startsWith(user.id+':'))
  if(checkSigned)await checkSigned({db,jar,user})
  return {redirect:body.redirectTo,role:identity.role,effectiveRole:identity.effective_role,owner:identity.is_owner,workspace:workspace.slice(user.id.length+1)}
 }finally{await db.auth.signOut({scope:'local'}).catch(()=>{})}
}
const cookieHeader=jar=>[...jar].map(([name,value])=>name+'='+encodeURIComponent(value)).join('; ')
function receiveCookies(jar,response){
 for(const line of response.headers.getSetCookie()){
  for(const entry of parseCookieHeader(line.split(';',1)[0]))jar.set(entry.name,entry.value||'')
 }
}
async function invokeStandalone(jar,id,args){
 const body=new FormData()
 body.set('_id',id)
 body.set('_args',JSON.stringify(encode(args,body)))
 const result=await app.request(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
  headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin',Cookie:cookieHeader(jar),'X-UpTillDawn-Action-Hint':id},body}),
  {},{...standaloneEnv,UPT_MIGRATION_ALLOW_WRITES:'true'})
 assert.equal(result.status,200,'STANDALONE_ACTION_'+id.split('#')[1])
 receiveCookies(jar,result)
 return result.json()
}
const skipExternalIntegrations=process.env.UPT_LOCAL_SKIP_EXTERNAL_INTEGRATIONS==='1'
const report={validatedSha:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),runId:process.env.GITHUB_RUN_ID||null,runAttempt:process.env.GITHUB_RUN_ATTEMPT||null,scope:'local-original-next-vs-generated-and-standalone-worker-auth',roles:[],standalone:{roles:[],draftSaved:false,godModeEnteredAndRevoked:false},recoveryCallbacks:[],signupApproval:[],providerConsent:[],denials:[],failures:[],deployedWorkerVerified:false}
async function verifyStandaloneSigned(role,{db,jar,user}){
 const scopedRead=await app.request(new Request(MAIN_ORIGIN+'/api/migration/view-data',{method:'POST',
  headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin',Cookie:cookieHeader(jar),'Content-Type':'application/json'},
  body:JSON.stringify({id:'portal-preference',args:[]})}),{},standaloneEnv)
 assert.equal(scopedRead.status,200,'STANDALONE_SIGNED_VIEW')
 assert.ok(Object.hasOwn((await scopedRead.json()).value,'lastPortal'))
 if(role==='administration'){
  const name='Standalone QA '+report.validatedSha.slice(0,12)+' '+(report.runId||'local')+'-'+(report.runAttempt||'0')
  const fields=new FormData()
  for(const [k,v] of Object.entries({name,venue:'Disposably isolated QA only',start_at:'2034-01-03T19:00:00Z',end_at:'2034-01-03T21:00:00Z'}))fields.set(k,v)
  const saved=await invokeStandalone(jar,'app/(app)/portals/administration/modules/[slug]/page.tsx#saveAdministrationEventDraft',[fields])
  assert.ok(saved.refresh===true||typeof saved.redirect==='string','STANDALONE_DRAFT_NOT_SAVED')
  const row=await db.from('events').select('name,created_by,status').eq('name',name).eq('created_by',user.id).single()
  assert.ifError(row.error);assert.deepEqual(row.data,{name,created_by:user.id,status:'draft'})
  // Existing CI always destroys this disposable local DB and its fixtures.
  report.standalone.draftSaved=true
  if(!skipExternalIntegrations){
   report.providerConsent=await proveProviderConsent({db,user,sessionCookie:cookieHeader(jar),
    dispatch:(request,settings)=>app.request(request,{}, {...standaloneEnv,...settings})})
   console.log('PASS isolated signed Administration consent, encrypted vault and disconnect for SumUp and Peppol; vendor responses synthetic')
  }
 }
 if(role==='maker'){
  const enter=await invokeStandalone(jar,'lib/actions/god-mode.ts#enterGodModeFromMakerSession',[])
  assert.equal(enter.redirect,'/god-mode')
  const token=jar.get('uptilldawn-god-session')
  assert.ok(token)
  const active=await db.rpc('upt_god_session_valid',{p_token:token})
  assert.ifError(active.error);assert.equal(active.data,true)
  const leave=await invokeStandalone(jar,'lib/actions/god-mode.ts#returnToNormalAppFromGodMode',[])
  assert.equal(leave.redirect,'/admin')
  const revoked=await db.rpc('upt_god_session_valid',{p_token:token})
  assert.ifError(revoked.error);assert.equal(revoked.data,false)
  report.standalone.godModeEnteredAndRevoked=true
 }
}
try{
 for(const [role,name,portal,owner] of roles){
  let stage='original-login'
  try{
   const email=name+'@bots.uptilldawn.test'
   const a=await verify(await fetch(request(source,email,portal)),email,owner)
   stage='generated-auth'
   const b=await verify(await nativeLogin(request(native,email,portal)),email,owner)
   assert.deepEqual(b,a)
   report.roles.push({role,outcome:'pass',owner,redirect:a.redirect})
   stage='standalone-auth'
   const response=await app.request(request(MAIN_ORIGIN,email,portal),{},standaloneEnv)
   assert.equal(response.headers.get('x-uptilldawn-auth-runtime'),'native-original-source')
   const direct=await verify(response,email,owner,{cookieName:projectCookie,checkSigned:signed=>{stage='standalone-signed-flow';return verifyStandaloneSigned(role,signed)}})
   // Office test action and Maker test change only disposable state AFTER
   // reading the same signed identity and redirect as the original.
   assert.deepEqual(direct,a)
   report.standalone.roles.push({role,outcome:'pass',owner,redirect:direct.redirect})
   console.log('PASS isolated standalone Worker authentication and signed view '+role)
   console.log('PASS local native authentication parity '+role)
  }catch(error){report.failures.push({role,stage,reason:/^AUTH_RESULT_[a-z_]+$/.test(error.message)?error.message:error.name});console.error('FAIL local native authentication parity '+role+' '+stage+' '+report.failures.at(-1).reason)}
 }
 for(const [label,email,portal,foreign,site] of [
  ['cross-origin','bot-03-staff-en','staff',true,'cross-site'],
  ['same-origin-cross-site','bot-03-staff-en','staff',false,'cross-site'],
  ['staff-admin','bot-03-staff-en','admin',false,'same-origin']
 ]){
  try{
   const address=email+'@bots.uptilldawn.test'
   const [a,b]=await Promise.all([fetch(request(source,address,portal,foreign?'https://foreign.invalid':source,site)),nativeLogin(request(native,address,portal,foreign?'https://foreign.invalid':native,site))])
   const [x,y]=await Promise.all([a.json(),b.json()])
   assert.equal(a.status,b.status)
   assert.equal(x.code,y.code)
   assert.notEqual(x.success,true);assert.notEqual(y.success,true)
   assert.equal(x.code,site==='cross-site'?'invalid_origin':'wrong_portal')
   report.denials.push({label,outcome:'pass'})
  }catch(error){report.failures.push({label,reason:error.name})}
 }
 for(const [backend,origin,dispatch,runtime] of [
  ['original',source,req=>fetchBefore(req,{redirect:'manual',signal:AbortSignal.timeout(10000)}),null],
  ['standalone',MAIN_ORIGIN,req=>app.request(req,{},standaloneEnv),'native-original-source']
 ]){
  try{
   report.recoveryCallbacks.push(await proveRecoveryCallback({origin,backend,dispatch,expectedRuntime:runtime}))
   console.log('PASS isolated recovery callback, password change and new login '+backend)
  }catch(error){
   const reason=/^RECOVERY_[A-Z_0-9]+$/.test(error?.message)?error.message:error.name
   report.failures.push({label:'recovery-'+backend,reason})
   console.error('FAIL isolated recovery callback '+backend+' '+reason)
  }
 }
 if(process.env.UPT_DISPOSABLE_SIGNUP_MAIL==='1'){
  for(const [backend,origin,dispatch,runtime] of [
   ['original',source,req=>fetchBefore(req,{redirect:'manual',signal:AbortSignal.timeout(10000)}),null],
   ['standalone',MAIN_ORIGIN,req=>app.request(req,{}, {...standaloneEnv,UPT_MIGRATION_EMAIL_CALLBACK_READY:'true'}),'native-original-source']
  ]){
   try{
    report.signupApproval.push(await proveLocalSignupApproval({origin,backend,dispatch,mailTransport:fetchBefore,expectedRuntime:runtime}))
    console.log('PASS isolated signup, local mail, email confirmation and approval gate '+backend)
   }catch(error){
    const reason=/^SIGNUP_QA_[A-Z_0-9]+$/.test(error?.message)?error.message:error.name
    report.failures.push({label:'signup-'+backend,reason})
    console.error('FAIL isolated signup '+backend+' '+reason)
   }
  }
 }
}finally{
 globalThis.fetch=fetchBefore
 const dir=resolve(import.meta.dirname,'../../test-results/phase-two-three-local-native');mkdirSync(dir,{recursive:true})
 report.standalone.loopbackProjectRequests=remappedRequests
 writeFileSync(resolve(dir,'native-auth-parity.json'),JSON.stringify(report,null,2)+'\n')
 if(report.failures.length||report.roles.length!==8||report.denials.length!==3||report.standalone.roles.length!==8||!report.standalone.draftSaved||!report.standalone.godModeEnteredAndRevoked||!remappedRequests||report.recoveryCallbacks.length!==2||!skipExternalIntegrations&&report.providerConsent.length!==2||
  process.env.UPT_DISPOSABLE_SIGNUP_MAIL==='1'&&report.signupApproval.length!==2)process.exitCode=1
}
