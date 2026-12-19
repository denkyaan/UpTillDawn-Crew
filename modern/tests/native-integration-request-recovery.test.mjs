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
 assert.equal(calls,0)
})
