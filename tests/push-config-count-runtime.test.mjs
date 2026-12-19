import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {pushConfigResponse as main} from '../modern/src/api/native-main-reads.ts'
const source=new URL('../app/api/push/config/route.ts',import.meta.url).href
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===source){
  if(id==='@/lib/supabase/crew-server')return {url:'data:text/javascript,export const createClient=async()=>globalThis.__pushCountFixture.db',shortCircuit:true}
  if(id==='@/lib/actions/auth')return {url:'data:text/javascript,export const getCurrentUser=async()=>globalThis.__pushCountFixture.actor',shortCircuit:true}
  if(id.startsWith('@/lib/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 }
 return next(id,ctx)
}})
const {GET:next}=await import(source).finally(()=>hook.deregister())

const publicKey='FixturePublicKey'
const reportedData=data=>({data,error:null})
async function request(runtime,{key=reportedData(publicKey),count=reportedData(7),actor={id:'fixture-actor'}}={}){
 const calls=[]
 const db={async rpc(name){
  calls.push(name)
  assert.ok(['upt_push_public_key','upt_notification_badge_count'].includes(name))
  return name==='upt_push_public_key'?key:count
 }}
 globalThis.__pushCountFixture={db,actor}
 try{return {res:runtime==='Main'?await main(db):await next(new Request("https://fixture.invalid/api/push/config")),calls}}
 finally{delete globalThis.__pushCountFixture}
}

for(const runtime of ['Main','Next']){
 test(runtime+' keeps push usable without treating an unknown unread count as zero',async t=>{
  t.mock.method(console,'error',()=>{})
  const fixtures=[reportedData(null), reportedData(-1),reportedData('0'), reportedData(2.5),reportedData({count:0}),{data:0,error:{code:'FIXTURE_UNAVAILABLE'}}]
  for(const count of fixtures){
   const {res,calls}=await request(runtime,{count})
   assert.equal(res.status,200)
   assert.equal(res.headers.get('cache-control'),'no-store')
   assert.deepEqual(await res.json(),{publicKey,unreadCount:null})
   assert.deepEqual(calls,['upt_push_public_key','upt_notification_badge_count'])
  }
 })
 test(runtime+' still exposes confirmed zero and a positive unread count',async()=>{
  for(const unreadCount of [0,7]){
   const {res}=await request(runtime,{count:reportedData(unreadCount)})
   assert.deepEqual(await res.json(),{publicKey,unreadCount})
  }
  const {res}=await request(runtime,{key:reportedData(null)})
  assert.equal(res.status,503)
  assert.deepEqual(await res.json(),{error:'Push is nog niet geconfigureerd.'})
 })
}
test('without an active Next session there are no key or unread-count lookups',async()=>{
 const {res,calls}=await request('Next',{actor:null})
 assert.equal(res.status,401)
 assert.deepEqual(calls,[])
})

for(const runtime of ['Main','Next']){
 test(runtime+' delivers a confirmed push key even if the badge read never completes',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const begun=Promise.withResolvers(),reply=Promise.withResolvers()
  const controller=new AbortController(),calls=[]
  let signal
  const db={rpc(name){
   calls.push(name)
   if(name==='upt_push_public_key')return Promise.resolve(reportedData(publicKey))
   return Object.assign(reply.promise,{
    retry(enabled){assert.equal(enabled,false);return this},
    abortSignal(connection){signal=connection;begun.resolve();return this},
   })
  }}
  globalThis.__pushCountFixture={db,actor:{id:'fixture-actor'}}
  try{
   const pending=runtime==='Main'?main(db,controller.signal):next(new Request("https://fixture.invalid/api/push/config",{signal:controller.signal}))
   await begun.promise
   t.mock.timers.tick(2_200)
   const result=await pending
   assert.equal(signal.aborted,true)
   assert.equal(result.status,200)
   assert.deepEqual(await result.json(),{publicKey,unreadCount:null})
   reply.resolve(reportedData(17))
   await Promise.resolve()
   assert.deepEqual(calls,['upt_push_public_key','upt_notification_badge_count'])
  }finally{delete globalThis.__pushCountFixture}
 })
 test(runtime+' rejects a stalled or malformed push key without retrying',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  for(const key of [reportedData({value:'unexpected'}),reportedData(' \t'),new Promise(()=>{})]){
   const begun=Promise.withResolvers(),calls=[]
   const db={rpc(name){
    calls.push(name)
    if(name==='upt_notification_badge_count')return Promise.resolve(reportedData(0))
    begun.resolve()
    return Promise.resolve(key)
   }}
   globalThis.__pushCountFixture={db,actor:{id:'fixture-actor'}}
   try{
    const pending=runtime==='Main'?main(db):next(new Request("https://fixture.invalid/api/push/config"))
    await begun.promise
    t.mock.timers.tick(4_000)
    const result=await pending
    assert.equal(result.status,503)
    assert.equal(result.headers.get('cache-control'),'no-store')
    assert.deepEqual(await result.json(),{error:'Push is nog niet geconfigureerd.'})
    assert.deepEqual(calls,['upt_push_public_key','upt_notification_badge_count'])
   }finally{delete globalThis.__pushCountFixture}
  }
 })
}

test('cancelled push configuration cannot return a late key or a fake zero',async()=>{
 const controller=new AbortController(),reply=Promise.withResolvers(),pendingReads=Promise.withResolvers()
 const requests=[]
 const result=main({rpc(name){
  return Object.assign(reply.promise,{
   retry(value){assert.equal(value,false);return this},
   abortSignal(signal){
    requests.push({name,signal})
    if(requests.length===2)pendingReads.resolve()
    return this
   },
  })
 }},controller.signal)
 await pendingReads.promise
 controller.abort()
 assert.equal((await result).status,503)
 assert.deepEqual(requests.map(r=>[r.name,r.signal.aborted]),[
  ['upt_push_public_key',true],['upt_notification_badge_count',true],
 ])
 reply.resolve(reportedData(publicKey))
 await Promise.resolve()
 assert.equal(requests.length,2)
})

test('Next push config recovers when the signed session stalls, without reading key or badge',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const identity=Promise.withResolvers(),lookups=[]
 const request=new Request("https://fixture.invalid/api/push/config")
 globalThis.__pushCountFixture={actor:identity.promise,db:{async rpc(name){lookups.push(name);return reportedData(null)}}}
 const pending=next(request)
 let observed
 void pending.then(response=>{observed=response})
 try{
  await new Promise(setImmediate)
  t.mock.timers.tick(4500)
  await new Promise(setImmediate)
  assert.equal(observed?.status,503)
  assert.equal(observed.headers.get('cache-control'),'no-store')
 }finally{
  identity.resolve({id:'synthetic'})
  await pending
  delete globalThis.__pushCountFixture
 }
 assert.deepEqual(lookups,[])
})
