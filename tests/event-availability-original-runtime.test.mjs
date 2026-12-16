import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const context='globalThis.eventAvailabilityFixture'
const stubs={
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+context+'.db',
 '@/lib/save-success':'export const revalidatePath=async path=>'+context+'.effects.push(path);export const markSaveSuccess=async()=>{}',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>{throw Error("unexpected lookup")}',
 '@/lib/geoapify':'export const geocodeGeoapify=async()=>{throw Error("no real provider")};export const drivingRouteGeoapify=geocodeGeoapify',
 'next/navigation':'export const redirect=()=>{throw Error("unexpected navigation")}',
 'server-only':'export {}',
}
const hook=registerHooks({resolve(id,s,next){
 if(stubs[id])return {url:'data:text/javascript,'+encodeURIComponent(stubs[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,s)
 return next(id,s)
}})
const {setEventAvailability}=await import('../lib/actions/uptilldawn.ts').finally(()=>hook.deregister())


const actor='10000000-0000-4000-8000-000000000001'
const event='10000000-0000-4000-8000-000000000002'
const ok=data=>({data,error:null})
const form=(response,reason)=>{
 const fd=new FormData()
 for(const [k,v] of Object.entries({event_id:event,response,setup_available:'no',breakdown_available:'yes',reason}))if(v!==undefined)fd.set(k,v)
 return fd
}
function fixture(t,{signed=true,approved=true,blocked=false,failure=null}={}){
 const effects=[],writes=[]
 globalThis.eventAvailabilityFixture={effects,db:{
  auth:{getUser:async()=>ok({user:signed?{id:actor}:null})},
  rpc:async(name,args)=>{
   if(name==='upt_current_profile')return ok([{approved,account_blocked:blocked,role:'employee'}])
   if(name==='upt_current_effective_role')return ok('employee')
   writes.push([name,args])
   return {data:null,error:failure}
  },
 }}
 t.after(()=>delete globalThis.eventAvailabilityFixture)
 return {effects,writes}
}
test('availability sends an optional trimmed explanation for the selected event and refreshes only after acknowledgement',async t=>{
 for(const [response,reason,sent] of [['cannot',' Reason ','Reason'],['cannot',undefined,undefined],['can','  ',undefined]]){
  const {effects,writes}=fixture(t)
  await setEventAvailability(form(response,reason))
  assert.deepEqual(writes,[['upt_set_event_availability_with_reason',{
   p_event:event,p_response:response,p_setup:false,p_breakdown:true,p_reason:sent,
  }]])
  assert.deepEqual(effects,['/events'])
 }
})
test('availability displays the existing reason validation without claiming a save or replaying',async t=>{
 const {effects,writes}=fixture(t,{failure:{code:'P0001',message:'Geef een reden waarom je niet meer kunt deelnemen.'}})
 await assert.rejects(setEventAvailability(form('cannot')),/Geef een reden/)
 assert.equal(writes.length,1)
 assert.deepEqual(effects,[])
})
test('availability cannot be changed by a signed-out, pending, or blocked account',async t=>{
 for(const options of [{signed:false},{approved:false},{blocked:true}]){
  const {effects,writes}=fixture(t,options)
  await assert.rejects(setEventAvailability(form('can')),/Aanmelden vereist|NIET GOEDGEKEURD/)
  assert.deepEqual(writes,[])
  assert.deepEqual(effects,[])
 }
})
