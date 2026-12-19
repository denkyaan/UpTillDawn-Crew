import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'
import {confirmChecklistLifecycle} from '../lib/crew/checklist-lifecycle-receipt.ts'

const f='globalThis.__fixtureChecklistLifecycle'
const stubs={
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+f+'.db',
 '@/lib/save-success':'export const revalidatePath=async path=>'+f+'.paths.push(path);export const markSaveSuccess=async()=>{}',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>{throw Error("unexpected lookup")}',
 '@/lib/geoapify':'export const geocodeGeoapify=async()=>{throw Error("unexpected provider")};export const drivingRouteGeoapify=geocodeGeoapify',
 'next/navigation':'export const redirect=()=>{throw Error("unexpected navigation")}',
 'server-only':'export {}',
}
const hook=registerHooks({resolve(id,ctx,next){
 if(Object.hasOwn(stubs,id))return {url:'data:text/javascript,'+encodeURIComponent(stubs[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 return next(id,ctx)
}})
const {closeOperationalChecklist,reopenOperationalChecklist}=await import('../lib/actions/uptilldawn.ts').finally(()=>hook.deregister())
const actor='01234567-89ab-4cde-89ab-012345678951'
const checklist='01234567-89ab-4cde-89ab-012345678952'
const ok=data=>({data,error:null})
function fixture(t,{role='responsible_lead',reply=ok(null)}={}){
 const paths=[],calls=[]
 t.mock.method(console,'error',()=>{})
 t.mock.method(globalThis,'fetch',()=>{throw Error('Network forbidden in this fixture')})
 globalThis.__fixtureChecklistLifecycle={paths,db:{
  auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
  rpc(name,args){
   if(name==='upt_current_profile')return Promise.resolve(ok([{approved:true,account_blocked:false,role}]))
   if(name==='upt_current_effective_role')return Promise.resolve(ok(role))
   calls.push([name,args])
   return {retry(value){assert.equal(value,false);return this},async abortSignal(signal){
    assert.equal(signal.aborted,false)
    if(reply instanceof Error)throw reply
    return reply
   }}
  },
 }}
 t.after(()=>delete globalThis.__fixtureChecklistLifecycle)
 const fd=new FormData();fd.set('checklist_id',checklist)
 return {paths,calls,fd}
}
for(const [name,action] of [['close',closeOperationalChecklist],['reopen',reopenOperationalChecklist]]){
 test('original checklist '+name+' refreshes only after canonical void result',async t=>{
  const fixtureResult=fixture(t)
  await action(fixtureResult.fd)
  assert.deepEqual(fixtureResult.calls,[['upt_'+name+'_operational_checklist',{p_checklist:checklist}]])
  assert.deepEqual(fixtureResult.paths,['/tasks','/workplaces','/inventory'])
 })
 test('original checklist '+name+' does not write as ordinary staff',async t=>{
  const result=fixture(t,{role:'staff'})
  await assert.rejects(action(result.fd),/Geen toegang/)
  assert.deepEqual(result.calls,[]);assert.deepEqual(result.paths,[])
 })
 for(const [label,reply,message] of [
  ['rejection',{data:null,error:{code:'P0001'}},/Opslaan mislukt/],
  ['unexpected body',ok({success:true}),/checkliststatus is niet bevestigd/],
  ['unreadable response',{data:null},/checkliststatus is niet bevestigd/],
  ['interruption',new Error('fixture transport interruption'),/checkliststatus is niet bevestigd/],
 ]){
  test('original checklist '+name+' does not replay or refresh after '+label,async t=>{
   const result=fixture(t,{reply})
   await assert.rejects(action(result.fd),message)
   assert.equal(result.calls.length,1);assert.deepEqual(result.paths,[])
  })
 }
}
test('checklist lifecycle deadline aborts and does not retry',async()=>{
 let calls=0, observed
 await assert.rejects(confirmChecklistLifecycle(signal=>{
  calls++;observed=signal;return new Promise(()=>{})
 },{budget:10}),{cause:'checklist_lifecycle_unconfirmed'})
 assert.equal(calls,1);assert.equal(observed.aborted,true)
})
