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
 try{return {res:runtime==='Main'?await main(db):await next(),calls}}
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
