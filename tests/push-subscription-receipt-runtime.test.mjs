import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {nativePushSubscription as main} from '../modern/src/api/native-push-translation.ts'

const source=new URL('../app/api/push/subscription/route.ts',import.meta.url).href
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===source){
  if(id==='@/lib/supabase/crew-server')return {url:'data:text/javascript,export const createClient=async()=>{if(globalThis.__pushReceiptFixture.clientThrows)throw Error("fixture-private"); return globalThis.__pushReceiptFixture.db}',shortCircuit:true}
  if(id==='@/lib/actions/auth')return {url:'data:text/javascript,export const getCurrentUser=async()=>{if(globalThis.__pushReceiptFixture.authThrows)throw Error("fixture-private"); return globalThis.__pushReceiptFixture.actor}',shortCircuit:true}
  if(id.startsWith('@/lib/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 }
 return next(id,ctx)
}})
const {POST:next,DELETE:removeNext}=await import(source).finally(()=>hook.deregister())

const id='1943397b-a8c0-496c-9e44-2051a3303341'
const fixture={endpoint:'https://push.example.invalid/fixture-only',keys:{p256dh:'A'.repeat(32),auth:'B'.repeat(16)}}
async function request(runtime,{data=id,error=null,body={...fixture,locale:'fr'},actor={id},method='POST',authThrows=false,clientThrows=false,rpcThrows=false,receipt}={}){
 const calls=[]
 const db={rpc(name,args){calls.push([name,args]);if(rpcThrows)throw Error('fixture-private')
  return {retry(enabled){assert.equal(enabled,false);return this},abortSignal(signal){
   assert.ok(signal instanceof AbortSignal)
   return Promise.resolve(receipt??{data,error})
  }}
 }}
 const req=new Request('http://127.0.0.1/api/push/subscription',{
  method,headers:{'Content-Type':'application/json','User-Agent':'Fixture '+('x'.repeat(520))},body:JSON.stringify(body),
 })
 globalThis.__pushReceiptFixture={db,actor,authThrows,clientThrows}
 try{
  return {res:runtime==='Main'?await main(db,req,method):await (method==='POST'?next:removeNext)(req),calls}
 }finally{delete globalThis.__pushReceiptFixture}
}

for(const runtime of ['Main','Next']){
 test(runtime+' does not confirm registration without an exact saved-subscription identifier',async t=>{
  t.mock.method(console,'error',()=>{})
  for(const [data,error] of [[null,null],[true,null],['not-a-receipt',null],[{id},null],[[id],null],[id,{code:'FIXTURE_UNAVAILABLE'}]]){
   const {res,calls}=await request(runtime,{data,error})
   assert.equal(res.status,500)
   assert.deepEqual(await res.json(),{error:'Push-subscriptie opslaan mislukt.'})
   assert.equal(calls.length,1,'no replay after an unconfirmed save')
  }
 })
 test(runtime+' keeps the exact authorized receipt and the selected notification language',async()=>{
  for(const locale of ['nl','fr','en','de','unknown']){
   const {res,calls}=await request(runtime,{body:{...fixture,locale}})
   assert.equal(res.status,200)
   assert.deepEqual(await res.json(),{ok:true,id})
   assert.deepEqual(calls,[['upt_save_push_subscription',{
    p_endpoint:fixture.endpoint,p_p256dh:fixture.keys.p256dh,p_auth:fixture.keys.auth,
    p_user_agent:('Fixture '+('x'.repeat(520))).slice(0,500),p_locale:locale==='unknown'?'nl':locale,
   }]])
  }
 })
}
for(const runtime of ['Main','Next']){
 for(const method of ['POST','DELETE']){
  test(runtime+' '+method+' abandons a stalled browser registration receipt without replay',async t=>{
   t.mock.timers.enable({apis:['setTimeout']})
   const request=new Request('http://127.0.0.1/api/push/subscription',{
    method,headers:{'Content-Type':'application/json'},body:JSON.stringify(method==='POST'?fixture:{endpoint:fixture.endpoint}),
   })
   const receipt=Promise.withResolvers()
   let calls=0,signal
   const db={rpc(){
    calls++
    const query={then:receipt.promise.then.bind(receipt.promise),retry(enabled){assert.equal(enabled,false);return query},
     abortSignal(value){signal=value;return query}}
    return query
   }}
   globalThis.__pushReceiptFixture={db,actor:{id}}
   t.after(()=>delete globalThis.__pushReceiptFixture)
   const pending=runtime==='Main'?main(db,request,method):(method==='POST'?next:removeNext)(request)
   let result
   void pending.then(response=>{result=response})
   await new Promise(setImmediate)
   assert.equal(calls,1)
   t.mock.timers.tick(4500)
   await new Promise(setImmediate)
   receipt.resolve({data:method==='POST'?id:null,error:null})
   await pending
   assert.equal(signal?.aborted,true)
   assert.equal(result?.status,500)
   assert.equal((await result.json()).ok,undefined)
   assert.equal(calls,1)
  })
 }
}

test('expired Next session never attempts to save notification registration',async()=>{
 const {res,calls}=await request('Next',{actor:null})
 assert.equal(res.status,401)
 assert.deepEqual(calls,[])
})

for(const method of ['POST','DELETE']){
 test('Next '+method+' returns a bounded JSON failure on authentication, client or RPC transport errors',async()=>{
  for(const [failure,status,attempts] of [['authThrows',503,0],['clientThrows',500,0],['rpcThrows',500,1]]){
   const {res,calls}=await request('Next',{method,[failure]:true})
   assert.equal(res.status,status)
   assert.match(res.headers.get('content-type'),/^application\/json/)
   const body=await res.json()
   assert.equal(typeof body.error,'string')
   assert.doesNotMatch(body.error,/fixture-private/)
   assert.equal(calls.length,attempts)
  }
 })
}
for(const runtime of ['Main','Next']){
 test(runtime+' only removes the supplied subscription and handles retry safely',async t=>{
  t.mock.method(console,'error',()=>{})
  for(const [error,status] of [[null,200],[{code:'FIXTURE_UNAVAILABLE'},500]]){
   const {res,calls}=await request(runtime,{method:'DELETE',body:{endpoint:fixture.endpoint},data:null,error})
   assert.equal(res.status,status)
   assert.deepEqual(calls,[['upt_remove_push_subscription',{p_endpoint:fixture.endpoint}]])
   assert.deepEqual(await res.json(),error?{error:'Push-subscriptie verwijderen mislukt.'}:{ok:true})
  }
 })
}

test('leaving Next notification settings stops both signed subscription actions before reading or writing',async()=>{
 for(const [method,handler] of [['POST',next],['DELETE',removeNext]]){
  const cancellation=new AbortController(),identity=Promise.withResolvers(),lookups=[]
  const req=new Request('http://127.0.0.1/api/push/subscription',{
   method,headers:{'Content-Type':'application/json'},body:JSON.stringify(fixture),signal:cancellation.signal,
  })
  globalThis.__pushReceiptFixture={actor:identity.promise,db:{async rpc(name){lookups.push(name);return {data:id,error:null}}}}
  const pending=handler(req)
  let observed
  void pending.then(response=>{observed=response})
  try{
   await new Promise(setImmediate)
   cancellation.abort()
   await new Promise(setImmediate)
   assert.equal(observed?.status,503)
   assert.equal(observed.headers.get('cache-control'),'no-store')
   assert.equal(req.bodyUsed,false)
  }finally{
   identity.resolve({id:'synthetic'})
   await pending
   delete globalThis.__pushReceiptFixture
  }
  assert.deepEqual(lookups,[])
 }
})

test('both runtimes decline an oversized notification form without signing any subscription',async()=>{
 for(const runtime of ['Main','Next']){
  for(const method of ['POST','DELETE']){
   const {res,calls}=await request(runtime,{method,body:{...fixture,description:'a'.repeat(8200)}})
   assert.equal(res.status,413)
   assert.deepEqual(await res.json(),{error:'Ongeldige push-subscriptie.'})
   assert.deepEqual(calls,[])
  }
 }
})

for(const runtime of ['Main','Next']){
 test(runtime+' does not report notifications disabled after an incomplete removal acknowledgement',async t=>{
  t.mock.method(console,'error',()=>{})
  const form={method:'DELETE',body:{endpoint:fixture.endpoint}}
  for(const [data,error] of [[undefined,null],[false,null],[{removed:false},null],[null,undefined]]){
   const {res,calls}=await request(runtime,{...form,receipt:{data,error}})
   assert.equal(res.status,500)
   assert.deepEqual(await res.json(),{error:'Push-subscriptie verwijderen mislukt.'})
   assert.deepEqual(calls,[['upt_remove_push_subscription',{p_endpoint:fixture.endpoint}]])
  }
 })
}
