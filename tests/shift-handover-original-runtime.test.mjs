import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const context='globalThis.handoverOriginalFixture'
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
const {saveShiftHandover,acceptShiftHandover}=await import('../lib/actions/uptilldawn.ts').finally(()=>hook.deregister())



const actor='10000000-0000-4000-8000-000000000001'
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [event,workplace,incoming,handover]=[2,3,4,5].map(id)
const save='upt_save_shift_handover',accept='upt_accept_shift_handover'
const ok=(data=null)=>({data,error:null})
const form=(values={})=>{const fd=new FormData();for(const [k,v] of Object.entries({
 event_id:event,workplace_id:workplace,incoming_user_id:incoming,handover_id:handover,
 mark_ready:'true',equipment_notes:' Ready ',notes:' Notes ',...values
}))fd.set(k,v);return fd}
function setup(t,{reply,role='responsible_lead',approved=true}={}){
 const effects=[],writes=[]
 globalThis.handoverOriginalFixture={effects,db:{
  auth:{getUser:async()=>ok({user:{id:actor}})},
  rpc(name,args){
   if(name==='upt_current_profile')return Promise.resolve(ok([{role,approved}]))
   if(name==='upt_current_effective_role')return Promise.resolve(ok(role))
   return {retry(enabled){assert.equal(enabled,false);return this},abortSignal(signal){
    assert.ok(signal instanceof AbortSignal)
    writes.push([name,args])
    return reply instanceof Error?Promise.reject(reply):Promise.resolve(reply??ok(name===save?handover:null))
   }}
  }
 }}
 t.after(()=>delete globalThis.handoverOriginalFixture)
 return {effects,writes}
}
test('original shift handover confirms the saved ID and explicit acceptance before refreshing',async t=>{
 const f=setup(t)
 await saveShiftHandover(form())
 await acceptShiftHandover(form())
 assert.deepEqual(f.writes,[
  [save,{p_event:event,p_workplace:workplace,p_incoming:incoming,p_equipment_notes:'Ready',p_notes:'Notes',p_mark_ready:true}],
  [accept,{p_handover:handover}],
 ])
 assert.deepEqual(f.effects,['/operations','/notifications','/operations','/notifications'])
})
test('original shift handover cannot treat interrupted or malformed acknowledgements as saved',async t=>{
 for(const [run,reply] of [
  [saveShiftHandover,ok(null)],[saveShiftHandover,ok('bad-id')],
  [saveShiftHandover,{data:handover}],[acceptShiftHandover,{data:null}],
  [saveShiftHandover,ok('00000000-0000-0000-0000-000000000000')],
  [acceptShiftHandover,{data:undefined,error:null}],
  [acceptShiftHandover,ok(handover)],[acceptShiftHandover,new Error('fixture connection lost')]
 ]){
  const f=setup(t,{reply})
  await assert.rejects(run(form()),/Wijziging niet bevestigd/)
  assert.equal(f.writes.length,1)
  assert.deepEqual(f.effects,[])
 }
})
test('known database rejections are distinct, and unauthorized, invalid or incomplete forms do not write',async t=>{
 const f=setup(t,{reply:{data:null,error:{code:'P0001'}}})
 await assert.rejects(saveShiftHandover(form()),/Opslaan mislukt/)
 assert.equal(f.writes.length,1)
 assert.deepEqual(f.effects,[])
 const invalid=setup(t)
 await assert.rejects(saveShiftHandover(form({incoming_user_id:''})),/Selecteer eerst/)
 await assert.rejects(acceptShiftHandover(form({handover_id:'bad'})))
 assert.deepEqual(invalid.writes,[])
 for(const [options,error] of [[{role:'staff'},/Alleen een verantwoordelijke/],[{approved:false},/NIET GOEDGEKEURD/]]){
  const fixture=setup(t,options)
  await assert.rejects(saveShiftHandover(form()),error)
  await assert.rejects(acceptShiftHandover(form()),error)
  assert.deepEqual(fixture.writes,[])
 }
})

test('a stalled handover stops waiting after its deadline and never starts a second write',async()=>{
 const {confirmHandoverWrite}=await import('../lib/operations/handover-save-receipt.ts')
 let calls=0,transport
 const result=await confirmHandoverWrite('save',signal=>{
  calls++;transport=signal
  return new Promise(()=>{})
 },{budget:5})
 assert.equal(result,'unconfirmed')
 assert.equal(calls,1)
 assert.equal(transport.aborted,true)
 const cancelled=AbortSignal.abort()
 assert.equal(await confirmHandoverWrite('accept',()=>{calls++;return Promise.resolve(ok())},{signal:cancelled}),'unconfirmed')
 assert.equal(calls,1)
})

test('original never overwrites a handover draft with incomplete or ambiguous form values',async t=>{
 const f=setup(t)
 for(const [field,value,duplicate] of [
  ['notes',new File(['fixture'],'notes.txt'),false],
  ['equipment_notes',new File(['fixture'],'inventory.txt'),false],
  ['mark_ready','maybe',false],
  ['incoming_user_id',incoming,true],
  ['notes','conflicting handover',true],
  ['event_id',event,true],
  ['workplace_id',workplace,true],
 ]){
  const payload=form()
  if(duplicate)payload.append(field,value)
  else payload.set(field,value)
  await assert.rejects(saveShiftHandover(payload))
 }
 const acceptance=form()
 acceptance.append('handover_id',handover)
 await assert.rejects(acceptShiftHandover(acceptance))
 assert.deepEqual(f.writes,[])
 assert.deepEqual(f.effects,[])
 const draft=form({incoming_user_id:'',notes:' Tail ',equipment_notes:'  '})
 draft.delete('mark_ready')
 await saveShiftHandover(draft)
 assert.deepEqual(f.writes,[[save,{p_event:event,p_workplace:workplace,p_incoming:undefined,
  p_equipment_notes:undefined,p_notes:'Tail',p_mark_ready:false}]])
})
