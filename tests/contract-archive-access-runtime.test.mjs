import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../lib/administration/contract-archive-access.ts',import.meta.url).href
const hooks=registerHooks({resolve(id,context,next){
 if(context.parentURL!==source)return next(id,context)
 const modules={
  'server-only':'export {}',
  '@/lib/supabase/crew-server':'export const createClient=()=>globalThis.archiveAccessFixture.client()',
  '@/lib/actions/auth':'export const getCurrentUser=()=>globalThis.archiveAccessFixture.actor()',
 }
 if(id==='@/lib/portal-access')return next(new URL('../lib/portal-access.ts',import.meta.url).href,context)
 if(id in modules)return {url:'data:text/javascript,'+encodeURIComponent(modules[id]),shortCircuit:true}
 return next(id,context)
}})
const {authorizedContractStorage}=await import(source).finally(()=>hooks.deregister())

const actor={approved:true,isOwner:false,isAdmin:false,account_blocked:false}
const allowed={portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}
async function check({user=actor,rows=[allowed],error=null,signal},verify){
 const steps=[]
 const db={rpc(name){
  assert.equal(name,'upt_my_portal_assignments')
  steps.push('assignment')
  const query={
   retry(enabled){assert.equal(enabled,false);steps.push('no-retry');return query},
   abortSignal(active){assert.equal(active,signal);steps.push('observe-signal');return query},
   then(resolve,reject){return Promise.resolve({data:rows,error}).then(resolve,reject)},
  }
  return query
 }}
 globalThis.archiveAccessFixture={actor:async()=>{steps.push('actor');return user},client:async()=>{steps.push('client');return db}}
 try{await verify(authorizedContractStorage(signal),db,steps)}finally{delete globalThis.archiveAccessFixture}
}

test('Original archive and signing use the signed office role and only the user session',async()=>{
 const signal=new AbortController().signal
 await check({signal},async(result,db,steps)=>{
  assert.equal(await result,db)
  assert.deepEqual(steps,['actor','client','assignment','no-retry','observe-signal'])
 })
 for(const user of [{...actor,isAdmin:true},{...actor,isOwner:true,approved:false,account_blocked:true}])
  await check({user},async(result,db,steps)=>{
   assert.equal(await result,db)
   assert.deepEqual(steps,['actor','client'])
  })
})

test('Original archive and signing finish without data reads if access is absent, revoked, or unavailable',async()=>{
 for(const user of [null,{...actor,approved:false},{...actor,account_blocked:true}])
  await check({user},async(result,_db,steps)=>{
   await assert.rejects(result,{message:'Contract archive access denied'})
   assert.deepEqual(steps,['actor'])
  })
 for(const cfg of [{rows:[]},{rows:[{...allowed,revoked_at:'2026-01-02T00:00:00Z'}]},{error:new Error('fixture outage')}])
  await check(cfg,async(result,_db,steps)=>{
   await assert.rejects(result,{message:'Contract archive access denied'})
   assert.deepEqual(steps,['actor','client','assignment'])
  })
 const expired=new AbortController()
 expired.abort()
 await check({signal:expired.signal},async(result,_db,steps)=>{
  await assert.rejects(result,{name:'AbortError'})
  assert.deepEqual(steps,[])
 })
})
