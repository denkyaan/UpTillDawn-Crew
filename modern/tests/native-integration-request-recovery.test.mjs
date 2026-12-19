import test from 'node:test'
import assert from 'node:assert/strict'
import app from '../src/api/worker.ts'

const origin='https://crew.fixture.invalid'
const database='https://database.fixture.invalid'
const actor='44111111-2222-4333-8444-555555555555'
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const token=encode({alg:'HS256',typ:'JWT'})+'.'+encode({sub:actor,exp:Math.floor(Date.now()/1000)+3600})+'.Zml4dHVyZQ'
const env={UPT_MIGRATION_ALLOW_WRITES:'true',UPT_MIGRATION_SCANNING_ENABLED:'true',UPT_SCANNER_ORIGIN:origin,
 UPT_INTEGRATION_ENCRYPTION_KEY:Buffer.alloc(32,42).toString('base64'),UPT_MIGRATION_OAUTH_ENABLED:'true',
 SUPABASE_URL:database,SUPABASE_ANON_KEY:'synthetic'}

test('opened camera request releases an unfinished upload when operator closes the operation',async t=>{
 const prior=globalThis.fetch
 t.after(()=>{globalThis.fetch=prior})
 let calls=0
 globalThis.fetch=async()=>{calls++;throw new Error('an unfinished upload must not contact a service')}
 let started,released=false
 const reading=new Promise(resolve=>{started=resolve})
 const client=new AbortController()
 const stream=new ReadableStream({
  start(controller){controller.enqueue(new TextEncoder().encode('{"eventId":'))},
  pull(){started()},
  cancel(){released=true},
 },{highWaterMark:0})
 const posted=app.request(origin+'/api/v1/tickets/weeztix/scan',{method:'POST',headers:{
  Authorization:'Bearer '+token,'Content-Type':'application/json',Origin:origin,
 },duplex:'half',signal:client.signal,body:stream},env)
 await reading
 client.abort()
 const response=await Promise.race([posted,new Promise(resolve=>setTimeout(()=>resolve(null),300))])
 assert.ok(response,'closing the operation must release the unfinished request')
 assert.equal(response.status,422)
 assert.deepEqual(await response.json(),{ok:false,code:'invalid_request'})
 assert.equal(released,true)
 assert.equal(calls,0)
})

for(const endpoint of ['start','complete']){
 test('closing the OAuth form aborts its pending permission read: '+endpoint,async t=>{
  const prior=globalThis.fetch,calls=[]
  t.after(()=>{globalThis.fetch=prior})
  let ready,finish
  const started=new Promise(resolve=>{ready=resolve})
  globalThis.fetch=async (input,init)=>{
   const request=new Request(input,init)
   const url=new URL(request.url)
   assert.equal(url.origin,database)
   const name=url.pathname.split('/').at(-1)
   calls.push(name)
   if(name==='user')return Response.json({id:actor,app_metadata:{},user_metadata:{}})
   if(name==='upt_current_session_context')return Response.json([{id:actor,role:'admin',approved:true,account_blocked:false,is_owner:false}])
   assert.equal(name,'upt_can_manage_integrations')
   return new Promise(resolve=>{finish=resolve;ready(request.signal)})
  }
  const client=new AbortController()
  const posted=app.request(origin+'/api/v1/integrations/oauth/'+endpoint,{method:'POST',headers:{
   Authorization:'Bearer '+token,'Content-Type':'application/json',Origin:origin,
  },signal:client.signal,body:JSON.stringify({provider:'sumup'})},env)
  const permissionSignal=await started
  client.abort()
  const response=await Promise.race([posted,new Promise(resolve=>setTimeout(()=>resolve(null),300))])
  try{
   assert.ok(response,'closing the form must release the permission wait')
   assert.equal(response.status,503)
   assert.deepEqual(await response.json(),{error:'integration_permission_unavailable'})
   assert.equal(permissionSignal.aborted,true)
  }finally{finish(Response.json(true));await posted}
  assert.deepEqual(calls,['user','upt_current_session_context','upt_can_manage_integrations'])
 })
}

test('the camera input distinguishes incomplete scans from a complete scan with unavailable storage',async t=>{
 const prior=globalThis.fetch
 let calls=0
 globalThis.fetch=async()=>{calls++;throw new Error('test has no live integration access')}
 t.after(()=>{globalThis.fetch=prior})
 const {SUPABASE_URL,...withoutStorage}=env
 assert.equal(SUPABASE_URL,database)
 const scan=(body,extra={})=>app.request(origin+'/api/v1/tickets/weeztix/scan',{method:'POST',headers:{
  Authorization:'Bearer '+token,'Content-Type':'application/json',Origin:origin,...extra,
 },body},withoutStorage)
 for(const [body,headers] of [[undefined],['[1,2,3]'],['{"eventId":'],[' '.repeat(1025)],['{}',{'Content-Length':'1025'}]]){
  const response=await scan(body,headers)
  assert.equal(response.status,422)
  assert.deepEqual(await response.json(),{ok:false,code:'invalid_request'})
 }
 const response=await scan(JSON.stringify({eventId:'11111111-1111-4111-8111-111111111111',
  workplaceId:'22222222-2222-4222-8222-222222222222',barcode:'FIXTURE_123456'}))
 assert.equal(response.status,503)
 assert.deepEqual(await response.json(),{ok:false,code:'authorization_unavailable'})
 assert.equal(calls,0)
})

test('closing a complete entrance scan stops the pending identity lookup without checking in a ticket',async t=>{
 const prior=globalThis.fetch,calls=[]
 t.after(()=>{globalThis.fetch=prior})
 let ready,finish
 const started=new Promise(resolve=>{ready=resolve})
 globalThis.fetch=async (input,init)=>{
  const request=new Request(input,init)
  const url=new URL(request.url)
  assert.equal(url.origin,database)
  const name=url.pathname.split('/').at(-1)
  calls.push(name)
  if(name==='user')return Response.json({id:actor,app_metadata:{},user_metadata:{}})
  assert.equal(name,'upt_current_session_context')
  return new Promise(resolve=>{finish=resolve;ready(request.signal)})
 }
 const client=new AbortController()
 const posted=app.request(origin+'/api/v1/tickets/weeztix/scan',{method:'POST',headers:{
  Authorization:'Bearer '+token,'Content-Type':'application/json',Origin:origin,
 },signal:client.signal,body:JSON.stringify({eventId:'11111111-1111-4111-8111-111111111111',
  workplaceId:'22222222-2222-4222-8222-222222222222',barcode:'FIXTURE_123456'})},env)
 const identitySignal=await started
 client.abort()
 const response=await Promise.race([posted,new Promise(resolve=>setTimeout(()=>resolve(null),300))])
 try{
  assert.ok(response,'closing the scanner must release the identity wait')
  assert.equal(response.status,503)
  assert.deepEqual(await response.json(),{ok:false,code:'authorization_unavailable'})
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  assert.equal(identitySignal.aborted,true)
 }finally{finish(Response.json([{id:actor,role:'staff',approved:true,account_blocked:false,is_owner:false}]));await posted}
 assert.deepEqual(calls,['user','upt_current_session_context'])
})

test('a configured scanner distinguishes real workplace refusal, unset configuration and unavailable vault',async t=>{
 const prior=globalThis.fetch
 t.after(()=>{globalThis.fetch=prior})
 let calls=[],vaultResult
 globalThis.fetch=async (input,init)=>{
  const request=new Request(input,init)
  const url=new URL(request.url)
  assert.equal(url.origin,database)
  const name=url.pathname.split('/').at(-1)
  calls.push(name)
  if(name==='user')return Response.json({id:actor,app_metadata:{},user_metadata:{}})
  if(name==='upt_current_session_context')return Response.json([{id:actor,role:'staff',approved:true,account_blocked:false,is_owner:false}])
  assert.equal(name,'upt_weeztix_scan_secrets')
  assert.deepEqual(await request.json(),{p_event_id:'11111111-1111-4111-8111-111111111111',p_workplace_id:'22222222-2222-4222-8222-222222222222'})
  return vaultResult()
 }
 for(const [vault,status,code] of [
  [()=>Response.json({code:'42501',message:'fixture refused'},{status:403}),403,'forbidden'],
  [()=>Response.json({configured:false}),503,'not_configured'],
  [()=>Response.json(null),503,'authorization_unavailable'],
 ]){
  calls=[]
  vaultResult=vault
  const response=await app.request(origin+'/api/v1/tickets/weeztix/scan',{method:'POST',headers:{
   Authorization:'Bearer '+token,'Content-Type':'application/json',Origin:origin,
  },body:JSON.stringify({eventId:'11111111-1111-4111-8111-111111111111',
   workplaceId:'22222222-2222-4222-8222-222222222222',barcode:'FIXTURE_123456'})},env)
  assert.equal(response.status,status)
  assert.deepEqual(await response.json(),{ok:false,code})
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  assert.deepEqual(calls,['user','upt_current_session_context','upt_weeztix_scan_secrets'])
 }
})

test('entrance does not treat an inconsistent identity response as valid or an explicit refusal',async t=>{
 let responseBody,calls=[]
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  const request=new Request(input,init)
  const url=new URL(request.url)
  assert.equal(url.origin,database)
  const name=url.pathname.split('/').at(-1)
  calls.push(name)
  if(name==='user')return Response.json({id:actor,app_metadata:{},user_metadata:{}})
  if(name==='upt_current_session_context')return Response.json(responseBody)
  if(name==='upt_weeztix_scan_secrets')return Response.json({configured:false})
  throw Error('Unexpected non-fixture request')
 })
 const identity={id:actor,role:'staff',approved:true,account_blocked:false,is_owner:false}
 for(const [sample,status,code] of [
  [[identity,identity],503,'authorization_unavailable'],
  [{single:identity},503,'authorization_unavailable'],
  [[{...identity,approved:null}],503,'authorization_unavailable'],
  [[],403,'forbidden'],
  [[{...identity,account_blocked:true}],403,'forbidden'],
 ]){
  responseBody=sample
  calls=[]
  const result=await app.request(origin+'/api/v1/tickets/weeztix/scan',{method:'POST',headers:{
   Authorization:'Bearer '+token,'Content-Type':'application/json',Origin:origin,
  },body:JSON.stringify({eventId:'11111111-1111-4111-8111-111111111111',
   workplaceId:'22222222-2222-4222-8222-222222222222',barcode:'FIXTURE_123456'})},env)
  assert.equal(result.status,status)
  assert.deepEqual(await result.json(),{ok:false,code})
  assert.deepEqual(calls,['user','upt_current_session_context'])
 }
})
