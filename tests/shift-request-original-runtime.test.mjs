import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const context='globalThis.shiftRequestOriginalFixture'
const stubs={
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+context+'.db',
 '@/lib/save-success':'export const revalidatePath=async path=>'+context+'.effects.push(path);export const markSaveSuccess=async()=>{}',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>{throw Error("unexpected lookup")}',
 '@/lib/geoapify':'export const geocodeGeoapify=async()=>{throw Error("no real provider")};export const drivingRouteGeoapify=geocodeGeoapify',
 'next/navigation':'export const redirect=()=>{throw Error("unexpected navigation")}',
 'server-only':'export {}',
}
const hook=registerHooks({resolve(id,ctx,next){
 if(stubs[id])return {url:'data:text/javascript,'+encodeURIComponent(stubs[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 return next(id,ctx)
}})
const {requestShiftReplacement,requestShiftSwap,claimOpenShift}=await import('../lib/actions/uptilldawn.ts').finally(()=>hook.deregister())
const {confirmShiftRequest}=await import('../lib/crew/shift-change-request-receipt.ts')
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,shift,replacement,target,receipt]=[1,2,3,4,5].map(id)
const form=(overrides={})=>{
 const f=new FormData()
 for(const [name,value] of Object.entries({shift_id:shift,replacement_user_id:replacement,target_shift_id:target,
  reason:'  Crew swap  ',...overrides}))f.set(name,value)
 return f
}
const values={p_shift:shift,p_reason:'Crew swap'}
const cases=[
 ['replacement',requestShiftReplacement,{p_type:'replacement',...values,p_replacement:replacement}],
 ['swap',requestShiftSwap,{p_type:'swap',...values,p_replacement:replacement,p_target_shift:target}],
 ['claim-open-shift',claimOpenShift,{p_type:'claim-open-shift',...values}],
]
function fixture(t,{reply={data:receipt,error:null},approved=true}={}){
 const effects=[],writes=[]
 globalThis.shiftRequestOriginalFixture={effects,db:{
  auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
  rpc(name,args){
   if(name==='upt_current_profile')return Promise.resolve({data:[{role:'staff',approved,account_blocked:false}],error:null})
   if(name==='upt_current_effective_role')return Promise.resolve({data:'staff',error:null})
   assert.equal(name,'upt_request_shift_change')
   return {retry(enabled){assert.equal(enabled,false);return this},abortSignal(signal){
    assert.ok(signal instanceof AbortSignal)
    writes.push(args)
    return reply instanceof Error?Promise.reject(reply):Promise.resolve(reply)
   }}
  },
 }}
 t.after(()=>delete globalThis.shiftRequestOriginalFixture)
 return {effects,writes}
}
for(const [name,run,args] of cases){
 test('original '+name+' refreshes only after a confirmed request UUID',async t=>{
  const f=fixture(t)
  await run(form())
  assert.deepEqual(f.writes,[args])
  assert.deepEqual(f.effects,['/shifts','/notifications'])
 })
 test('original '+name+' does not send again or show success for a missing receipt',async t=>{
  for(const reply of [{data:null,error:null},{data:'bad-id',error:null},{data:receipt},new Error('fixture unavailable')]){
   const f=fixture(t,{reply})
   await assert.rejects(run(form()),/Aanvraag niet bevestigd/)
   assert.deepEqual(f.writes,[args])
   assert.deepEqual(f.effects,[])
  }
 })
 test('original '+name+' rejects before writing with invalid input or unapproved profile',async t=>{
  const malformed=fixture(t)
  await assert.rejects(run(form({reason:'  '})))
  assert.deepEqual(malformed.writes,[])
  const unapproved=fixture(t,{approved:false})
  await assert.rejects(run(form()),/NIET GOEDGEKEURD/)
  assert.deepEqual(unapproved.writes,[])
 })
}
test('a stalled request is bounded, aborts transport, and cannot be replayed',async()=>{
 let calls=0,transport
 await assert.rejects(confirmShiftRequest(signal=>{
  calls+=1;transport=signal;return new Promise(()=>{})
 },{budget:5}),/Aanvraag niet bevestigd/)
 assert.equal(calls,1)
 assert.equal(transport.aborted,true)
 await assert.rejects(confirmShiftRequest(()=>{calls+=1;return Promise.resolve({data:receipt,error:null})},
  {signal:AbortSignal.abort()}),/Aanvraag niet bevestigd/)
 assert.equal(calls,1)
})
