import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const global='globalThis.promoRemovalFixture'
const imports={
 'next/cache':'export const revalidatePath=path=>'+global+'.paths.push(path)',
 'next/navigation':'export const redirect=path=>{throw new Error("local redirect",{cause:path})}',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>'+global+'.actor',
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+global+'.db',
}
const hook=registerHooks({resolve(id,s,next){
 if(imports[id])return {url:'data:text/javascript,'+encodeURIComponent(imports[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,s)
 return next(id,s)
}})
const {removeGeneralPromotionAssignment}=await import('../lib/actions/promotion-tasks.ts').finally(()=>hook.deregister())

const id='44111111-2222-4333-8444-555555555555'
const good={id,tasks:{promotion_only:true,event_id:null}}
const ok=data=>({data,error:null})
function fixture(t,opts){
 const writes=[],reads=[],paths=[],bindings=[]
 function signed(reply,tag){
  return {retry(enabled){
   assert.equal(enabled,false)
   return {abortSignal(signal){
    assert.ok(signal instanceof AbortSignal)
    assert.equal(signal.aborted,false)
    bindings.push(tag)
    return reply instanceof Error?Promise.reject(reply):Promise.resolve(reply)
   }}
  }}
 }
 globalThis.promoRemovalFixture={paths,actor:opts.actor??{approved:true,realIsAdmin:true},db:{
  from(table){
   reads.push(table)
   const query={select(fields){
    assert.equal(fields,'id,tasks(promotion_only,event_id)');return query
   },eq(key,value){assert.equal(key,'id');assert.equal(value,id);return query},
   maybeSingle(){return signed(opts.lookup??ok(good),'lookup')}}
   return query
  },
  rpc(name,args){writes.push([name,args]);return signed(opts.result??ok(null),'write')},
 }}
 t.after(()=>delete globalThis.promoRemovalFixture)
 return {writes,reads,paths,bindings}
}
function action(fields={}){
 const form=new FormData()
 for(const [key,value] of Object.entries({assignment_id:id,return_scope:'general',return_q:'Artist',return_page:'2',...fields}))form.set(key,value)
 return removeGeneralPromotionAssignment(form)
}
function redirectTo(base,feedback){
 return e=>e.message==='local redirect'&&e.cause===base+'?q=Artist&scope=general&page=2&'+feedback
}
for(const [title,options,expected,writes] of [
 ['exact void',{},'saved=1',1],
 ['non-void',{result:ok(true)},'action_error=unconfirmed',1],
 ['unknown transport reply',{result:{data:null,error:{message:'unavailable'}}},'action_error=unconfirmed',1],
 ['definite rejection',{result:{data:null,error:{code:'P0001'}}},'action_error=save',1],
 ['incomplete lookup',{lookup:{error:null}},'action_error=invalid',0],
 ['temporary lookup outage',{lookup:new Error('fixture read offline')},'action_error=unconfirmed',0],
 ['wrong assignment',{lookup:ok({...good,id:'55111111-2222-4333-8444-555555555555'})},'action_error=invalid',0],
 ['an event-linked assignment',{lookup:ok({...good,tasks:{...good.tasks,event_id:id}})},'action_error=invalid',0],
]){
 test('Next keeps promotion removal in its portal after '+title,async t=>{
  const f=fixture(t,options)
  const base=writes?'/admin/management/promotion-tasks':'/portals/administration/promotion-tasks'
  await assert.rejects(action(writes?{admin_view:'1'}:{}),redirectTo(base,expected))
  assert.deepEqual(f.reads,['task_assignments'])
  assert.deepEqual(f.writes,writes?[['upt_remove_task_assignment',{p_assignment:id}]]:[])
  assert.deepEqual(f.bindings,writes?['lookup','write']:['lookup'])
  assert.ok(f.paths.includes(base))
 })
}
test('Next does not read or remove a promotion assignment for an unauthorized user',async t=>{
 const f=fixture(t,{actor:{approved:true,realIsAdmin:false,isOwner:false}})
 await assert.rejects(action(),/Geen toegang/)
 assert.deepEqual(f.reads,[])
 assert.deepEqual(f.writes,[])
})
