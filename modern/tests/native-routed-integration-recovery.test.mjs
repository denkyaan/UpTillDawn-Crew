import test from 'node:test'
import assert from 'node:assert/strict'
import app from '../src/api/worker.ts'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

const id='68331623-7af2-47a3-b7cd-ea8af2ff0631'
const database=new URL(MAIN_QA_DATABASE)
const env={SUPABASE_URL:database.origin,SUPABASE_ANON_KEY:'sb_publishable_integration_fixture',
 UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true',UPT_MIGRATION_RUNTIME_TARGET:'main-standalone',
 UPT_MIGRATION_ALLOW_WRITES:'false'}
const exp=Math.floor(Date.now()/1000)+3600
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const token=encode({alg:'HS256'})+'.'+encode({sub:id,exp})+'.synthetic'
const cookie='sb-'+database.hostname.split('.')[0]+'-auth-token=base64-'+encode({
 access_token:token,refresh_token:'fixture-refresh',expires_at:exp,
 user:{id,app_metadata:{},user_metadata:{}},
})
const prefix='/api/administration/integrations'
const read=(path,signal)=>app.request(new Request(MAIN_ORIGIN+prefix+path,{headers:{Cookie:cookie},signal}),{},env)

function fixture(t,{held,allowed=true,failedStep,role='staff',eventId}={}){
 const calls=[]
 const started=Promise.withResolvers(),release=Promise.withResolvers()
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  const req=new Request(input,init),url=new URL(req.url)
  assert.equal(url.origin,database.origin,'no external provider or live database requests')
  assert.equal(req.headers.get('authorization'),'Bearer '+token)
  const name=url.pathname.split('/').at(-1)
  if(name==='events'){
   assert.equal(req.method,'GET')
   assert.equal(url.searchParams.get('id'),'eq.'+eventId,'only the selected event may be read')
   calls.push(name)
   return Response.json([{id:eventId}])
  }
  const args=await req.json()
  const step=name==='upt_integration_credentials'?(args.p_provider??args.p_action):name
  calls.push(step)
  if(held===step){started.resolve(req.signal);await release.promise}
  if(failedStep===step)return Response.json({code:"PGRST000",message:"Synthetic read failure"},{status:503})
  switch(step){
   case 'upt_current_session_context':return Response.json([{id,role,approved:true,account_blocked:false,is_owner:false}])
   case 'upt_can_manage_integrations':return Response.json(allowed)
   case 'list':return Response.json([])
   case 'upt_integration_audit_recent':return Response.json([])
   case 'weeztix':
   case 'banking':return Response.json({configured:false})
   default:throw Error('Unexpected mocked route '+step)
  }
 })
 return {calls,started,release}
}
for(const [path,status,error] of [['',200,null],['/ponto',409,'ponto_not_configured']]){
 test('Main integration '+(path||'summary')+' returns exact confirmed status',async t=>{
  const f=fixture(t)
  const r=await read(path)
  assert.equal(r.status,status)
  assert.equal(r.headers.get('location'),null)
  assert.match(r.headers.get('cache-control'),/no-store/)
  const body=await r.json()
  assert.deepEqual(body,error?{error}:{integrations:[],audit:[],weeztixOauthReady:false,
   weeztixOauthCallbackUrl:null,secureStoreAvailable:false})
  assert.equal(f.calls[0],'upt_current_session_context')
  assert.equal(f.calls[1],'upt_can_manage_integrations')
 })
 test('Main integration '+(path||'summary')+' does not read settings without the required grant',async t=>{
  const f=fixture(t,{allowed:false})
  const r=await read(path)
  assert.equal(r.status,403)
  assert.match(r.headers.get('cache-control'),/no-store/)
  assert.deepEqual(f.calls,['upt_current_session_context','upt_can_manage_integrations'])
 })
}
for(const [path,held,error] of [
 ['', 'upt_can_manage_integrations','forbidden'],
 ['', 'upt_integration_audit_recent','integration_storage_unavailable'],
 ['/ponto','upt_can_manage_integrations','access_denied'],
 ['/ponto','banking','ponto_unavailable'],
]){
 test('Main '+(path||'integration summary')+' releases a pending '+held+' read without replay', {timeout:1400},async t=>{
  const f=fixture(t,{held})
  t.mock.timers.enable({apis:['setTimeout']})
  try{
   const pending=read(path)
   const transport=await f.started.promise
   t.mock.timers.tick(7000)
   const r=await pending
   assert.equal(r.status,503)
   assert.equal(r.headers.get('location'),null)
   assert.match(r.headers.get('cache-control'),/no-store/)
   assert.deepEqual(await r.json(),{error})
   assert.equal(transport.aborted,true)
   f.release.resolve()
   await new Promise(resolve=>setImmediate(resolve))
   assert.equal(f.calls.filter(step=>step===held).length,1)
  }finally{f.release.resolve();t.mock.timers.reset()}
 })
}
for(const path of ['', '/ponto']){
 test('Main '+(path||'integration summary')+' cancels a closed screen before reading configuration',async t=>{
  const held='upt_can_manage_integrations'
  const f=fixture(t,{held})
  const controller=new AbortController()
  try{
   const pending=read(path,controller.signal)
   const transport=await f.started.promise
   controller.abort()
   const r=await pending
   assert.equal(r.status,503)
   assert.equal(transport.aborted,true)
   f.release.resolve()
   await new Promise(resolve=>setImmediate(resolve))
   assert.deepEqual(f.calls,['upt_current_session_context',held])
  }finally{f.release.resolve()}
 })
}

const postProbe=(signal)=>app.request(new Request(MAIN_ORIGIN+'/api/admin/provider-connection-check',{
 method:'POST',headers:{Cookie:cookie,Origin:MAIN_ORIGIN,'Content-Type':'application/json'},
 body:JSON.stringify({provider:'banking'}),signal,
}),{},{...env,UPT_MIGRATION_ALLOW_WRITES:'true'})

test('managed connection probe verifies an unconfigured provider without any provider requests',async t=>{
 const f=fixture(t)
 const r=await postProbe()
 assert.equal(r.status,200)
 assert.match(r.headers.get('cache-control'),/no-store/)
 assert.deepEqual(await r.json(),{status:'not_configured',scope:'bank_accounts_read_only'})
 assert.deepEqual(f.calls,['upt_current_session_context','upt_can_manage_integrations','banking'])
})


test('managed connection probe separates denied access and unavailable policy',async t=>{
 const denied=fixture(t,{allowed:false})
 const first=await postProbe()
 assert.equal(first.status,403)
 assert.deepEqual(await first.json(),{status:'unavailable',error:'forbidden'})
 assert.deepEqual(denied.calls,['upt_current_session_context','upt_can_manage_integrations'])
})

for(const [failedStep,error] of [
 ['upt_can_manage_integrations','authorization_unavailable'],['banking','integration_storage_unavailable'],
])test('managed connection probe returns exact transient code without automatic retry for '+failedStep,async t=>{
 const f=fixture(t,{failedStep})
 const result=await postProbe()
 assert.equal(result.status,503)
 assert.match(result.headers.get('cache-control'),/no-store/)
 assert.deepEqual(await result.json(),{status:'unavailable',error})
 const expected=['upt_current_session_context','upt_can_manage_integrations']
 if(failedStep==='banking')expected.push('banking')
 assert.deepEqual(f.calls,expected)
})

for(const [held,error,expected] of [
 ['upt_can_manage_integrations','authorization_unavailable',['upt_current_session_context','upt_can_manage_integrations']],
 ['banking','integration_storage_unavailable',['upt_current_session_context','upt_can_manage_integrations','banking']],
])for(const interrupted of [false,true]){
 test('managed connection probe '+(interrupted?'cancels ':'bounds ')+held,{timeout:1300},async t=>{
  const f=fixture(t,{held}),controller=new AbortController()
  t.mock.timers.enable({apis:['setTimeout']})
  try{
   const pending=postProbe(controller.signal)
   const transport=await f.started.promise
   if(interrupted)controller.abort()
   else t.mock.timers.tick(5000)
   const result=await pending
   assert.equal(result.status,503)
   assert.match(result.headers.get('cache-control'),/no-store/)
   assert.deepEqual(await result.json(),{status:'unavailable',error})
   assert.equal(transport.aborted,true)
   f.release.resolve()
   await new Promise(resolve=>setImmediate(resolve))
   assert.deepEqual(f.calls,expected)
  }finally{f.release.resolve();t.mock.timers.reset()}
 })
}

const oauthEnv={...env,UPT_MIGRATION_ALLOW_WRITES:'true',UPT_MIGRATION_OAUTH_ENABLED:'true',
 UPT_PROVIDER_OAUTH_ORIGIN:MAIN_ORIGIN,UPT_WEEZTIX_OAUTH_ORIGIN:MAIN_ORIGIN,
 UPT_INTEGRATION_ENCRYPTION_KEY:btoa('a'.repeat(32)),
 UPT_SUMUP_OAUTH_CLIENT_ID:'fixture-sumup',UPT_SUMUP_OAUTH_CLIENT_SECRET:'fixture-secret',
 UPT_BILLIT_OAUTH_CLIENT_ID:'fixture-peppol',UPT_BILLIT_OAUTH_CLIENT_SECRET:'fixture-secret',
 UPT_WEEZTIX_OAUTH_CLIENT_ID:'fixture-weeztix',UPT_WEEZTIX_OAUTH_CLIENT_SECRET:'fixture-secret',
}
const oauthRequest=(path,{session=cookie,bindings=oauthEnv}={})=>app.request(
 new Request(MAIN_ORIGIN+prefix+path,{headers:session?{Cookie:session}:{}}),{},bindings)
const oauthEvent='22222222-2222-4222-8222-222222222222'
for(const [kind,module] of [['sumup','banking'],['peppol','invoices'],['weeztix','ticketing']]){
 const route=kind==='weeztix'?'/weeztix':'/oauth/'+kind
 const stateName=kind==='weeztix'?'upt_weeztix_oauth_state':'upt_provider_oauth_'+kind+'_state'
 for(const phase of ['start','callback']){
  test('routed '+kind+' '+phase+' checks its runtime and session before reading integration configuration',async t=>{
   const f=fixture(t)
   for(const flag of ['UPT_MIGRATION_ALLOW_WRITES','UPT_MIGRATION_OAUTH_ENABLED']){
    const disabled=await oauthRequest(route+'/'+phase,{bindings:{...oauthEnv,[flag]:'false'}})
    assert.equal(disabled.status,503)
    assert.deepEqual(await disabled.json(),{error:'migration_writes_disabled'})
   }
   const signedOut=await oauthRequest(route+'/'+phase,{session:''})
   assert.equal(signedOut.status,401)
   assert.deepEqual(await signedOut.json(),{error:'forbidden'})
   assert.equal(signedOut.headers.get('location'),null)
   assert.deepEqual(f.calls,[])
  })
 }
 for(const [allowed,failedStep,status] of [[false,undefined,403],[true,'upt_can_manage_integrations',503]]){
  test('routed '+kind+' start reports '+status+' without provider consent or vault access',async t=>{
   const f=fixture(t,{allowed,failedStep})
   const result=await oauthRequest(route+'/start')
   assert.equal(result.status,status)
   assert.deepEqual(await result.json(),{error:'forbidden'})
   assert.equal(result.headers.get('location'),null)
   assert.deepEqual(f.calls,['upt_current_session_context','upt_can_manage_integrations'])
  })
 }
 test('routed '+kind+' start prepares consent for the exact workspace without following it',async t=>{
  const f=fixture(t,{role:'admin',eventId:oauthEvent})
  const result=await oauthRequest(route+'/start?workspace=admin'+(kind==='weeztix'?'&eventId='+oauthEvent:''))
  assert.equal(result.status,303)
  const location=new URL(result.headers.get('location'))
  assert.equal(location.protocol,'https:')
  assert.notEqual(location.origin,MAIN_ORIGIN)
  assert.equal(location.searchParams.get('redirect_uri'),MAIN_ORIGIN+prefix+route+'/callback')
  const state=location.searchParams.get('state')
  assert.match(state,/^[0-9a-f]{64}$/)
  const payload=[state,id,...(kind==='weeztix'?[oauthEvent]:[]),'admin'].join(':')
  assert.ok(result.headers.getSetCookie().some(value=>value.startsWith(stateName+'='+payload+'; Path='+prefix+route+';')&&value.includes('HttpOnly; Secure; SameSite=Lax; Max-Age=600')))
  assert.deepEqual(f.calls,['upt_current_session_context','upt_can_manage_integrations',
   ...(kind==='weeztix'?['weeztix','events']:[]),'upt_current_session_context'])
 })
 for(const outcome of ['expired','denied']){
  test('routed '+kind+' callback returns '+outcome+' to the correct workspace without a provider request',async t=>{
   const f=fixture(t,{role:'admin'})
   const state='1'.repeat(64)
   const payload=[state,id,...(kind==='weeztix'?[oauthEvent]:[]),'admin'].join(':')
   const result=await oauthRequest(route+'/callback?error=access_denied&state='+state,{
    session:outcome==='expired'?cookie:cookie+'; '+stateName+'='+payload,
   })
   assert.equal(result.status,303)
   assert.match(result.headers.get('cache-control'),/no-store/)
   const location=new URL(result.headers.get('location'))
   assert.equal(location.origin,MAIN_ORIGIN)
   assert.equal(location.pathname,(outcome==='expired'?'/portals/administration/modules/':'/admin/management/')+module)
   assert.equal(location.searchParams.get(kind+'_oauth'),outcome)
   assert.ok(result.headers.getSetCookie().some(value=>value.startsWith(stateName+'=; Path='+prefix+route+';')&&value.includes('Max-Age=0')))
   assert.deepEqual(f.calls,['upt_current_session_context','upt_can_manage_integrations',
    ...(outcome==='denied'?['upt_current_session_context']:[])])
  })
 }
}
