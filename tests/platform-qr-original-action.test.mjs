import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const context='globalThis.platformQrActionFixture'
const imports={
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+context+'.db',
 '@/lib/save-success':'export const revalidatePath=async path=>'+context+'.revalidated.push(path)',
 'next/navigation':'export const redirect=()=>{throw Error("unexpected portal redirect")}',
}
const hook=registerHooks({resolve(id,s,next){
 if(imports[id])return {url:'data:text/javascript,'+encodeURIComponent(imports[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,s)
 return next(id,s)
}})
const {createQrResource}=await import('../lib/actions/platform.ts').finally(()=>hook.deregister())

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,event,workplace]=[1,2,3].map(id)
const ok=data=>({data,error:null})
function data(workplaceId=workplace){
 const fd=new FormData()
 for(const [key,value] of Object.entries({title:'Fixture QR',resource_type:'inventory',route:'/inventory',workplace_id:workplaceId}))
  fd.set(key,value)
 return fd
}
function fixture(t,{receipt=ok('a'.repeat(20)),admin=true}={}){
 const revalidated=[],writes=[],reads=[]
 globalThis.platformQrActionFixture={revalidated,db:{
  auth:{getUser:async()=>ok({user:{id:actor}})},
  rpc(name,args){
   if(name==='upt_is_approved'||name==='upt_is_admin')return {retry(enabled){
    assert.equal(enabled,false)
    return {abortSignal(signal){assert.equal(signal.aborted,false);return Promise.resolve(ok(name==='upt_is_approved'||admin))}}
   }}
   writes.push([name,args])
   return {retry(enabled){
    assert.equal(enabled,false)
    return {abortSignal(signal){
     assert.ok(signal instanceof AbortSignal)
     assert.equal(signal.aborted,false)
     return Promise.resolve(receipt)
    }}
   }}
  },
  from(table){
   assert.equal(table,'workplaces')
   const q={select:()=>q,eq:(key,value)=>{reads.push([key,value]);return q},
    retry:enabled=>{assert.equal(enabled,false);return q},
    abortSignal:signal=>{assert.equal(signal.aborted,false);return q},
    maybeSingle:async()=>ok({id:workplace,event_id:event})}
   return q
  },
 }}
 t.after(()=>delete globalThis.platformQrActionFixture)
 return {revalidated,writes,reads}
}
test('original Platform QR uses one signed workspace-matched creation and never leaves the portal',async t=>{
 const f=fixture(t)
 assert.deepEqual(await createQrResource(data()),{saved:true})
 assert.deepEqual(f.reads,[['id',workplace]])
 assert.deepEqual(f.writes,[['upt_create_qr_resource',{p_event:event,p_workplace:workplace,p_resource_id:null,
  p_title:'Fixture QR',p_route:'/inventory',p_resource_type:'inventory'}]])
 assert.ok(f.revalidated.includes('/admin/platform'))
})
test('unconfirmed and unauthorized original Platform QR requests do not refresh as success',async t=>{
 const f=fixture(t,{receipt:ok('not a valid code')})
 assert.deepEqual(await createQrResource(data('')),{code:'qr_registration_unknown'})
 assert.equal(f.writes.length,1)
 assert.deepEqual(f.revalidated,[])
 const denied=fixture(t,{admin:false})
 await assert.rejects(createQrResource(data()),/Geen toegang/)
 assert.deepEqual(denied.writes,[])
 assert.deepEqual(denied.reads,[])
})

test('a malformed QR write error stays unconfirmed and never retries or refreshes',async t=>{
 const f=fixture(t,{receipt:{error:{code:{toString:null}}}})
 assert.deepEqual(await createQrResource(data('')),{code:'qr_registration_unknown'})
 assert.equal(f.writes.length,1)
 assert.deepEqual(f.revalidated,[])
})
