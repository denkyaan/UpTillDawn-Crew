import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {nativePushSubscription as main} from '../modern/src/api/native-push-translation.ts'

const source=new URL('../app/api/push/subscription/route.ts',import.meta.url).href
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===source){
  if(id==='@/lib/supabase/crew-server')return {url:'data:text/javascript,export const createClient=async()=>globalThis.__pushReceiptFixture.db',shortCircuit:true}
  if(id==='@/lib/actions/auth')return {url:'data:text/javascript,export const getCurrentUser=async()=>globalThis.__pushReceiptFixture.actor',shortCircuit:true}
  if(id.startsWith('@/lib/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 }
 return next(id,ctx)
}})
const {POST:next}=await import(source).finally(()=>hook.deregister())

const id='1943397b-a8c0-496c-9e44-2051a3303341'
const fixture={endpoint:'https://push.example.invalid/fixture-only',keys:{p256dh:'A'.repeat(32),auth:'B'.repeat(16)}}
async function request(runtime,{data=id,error=null,body={...fixture,locale:'fr'},actor={id}}={}){
 const calls=[]
 const db={async rpc(name,args){calls.push([name,args]);return {data,error}}}
 const req=new Request('http://127.0.0.1/api/push/subscription',{
  method:'POST',headers:{'Content-Type':'application/json','User-Agent':'Fixture '+('x'.repeat(520))},body:JSON.stringify(body),
 })
 globalThis.__pushReceiptFixture={db,actor}
 try{
  return {res:runtime==='Main'?await main(db,req,'POST'):await next(req),calls}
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
test('expired Next session never attempts to save notification registration',async()=>{
 const {res,calls}=await request('Next',{actor:null})
 assert.equal(res.status,401)
 assert.deepEqual(calls,[])
})
