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

function fixture(t,{held,allowed=true}={}){
 const calls=[]
 const started=Promise.withResolvers(),release=Promise.withResolvers()
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  const req=new Request(input,init),url=new URL(req.url)
  assert.equal(url.origin,database.origin,'no external provider or live database requests')
  assert.equal(req.headers.get('authorization'),'Bearer '+token)
  const name=url.pathname.split('/').at(-1)
  const args=await req.json()
  const step=name==='upt_integration_credentials'?(args.p_provider??args.p_action):name
  calls.push(step)
  if(held===step){started.resolve(req.signal);await release.promise}
  switch(step){
   case 'upt_current_session_context':return Response.json([{id,role:'staff',approved:true,account_blocked:false,is_owner:false}])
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
