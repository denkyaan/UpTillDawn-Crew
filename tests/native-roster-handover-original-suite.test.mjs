import test from 'node:test'
import assert from 'node:assert/strict'
import {decode,encode} from '../lib/migration/wire.ts'
import {nativeRosterActionResponse} from '../modern/src/api/native-roster-handover-actions.ts'

const key=n=>'d6200000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,event,workplace,recipient,shift,handover]=[1,2,3,4,5,6].map(key)
const base='https://crew.fixture.invalid'
const plan={start:'2030-07-14T22:00:00+02:00',end:'2030-07-15T02:00:00+02:00'}
const ok=data=>({data,error:null})
const refusal={data:null,error:{code:'23514'}}
const capacity={data:null,error:{code:'P0001',message:'Maximumbezetting van deze werkplek wordt overschreden.'}}

function fixture({role='admin',write=ok(null),profileAnswer=ok([{approved:true,account_blocked:false}]),adminAnswer=ok(true)}={}){
 const sends=[],checks=[],transports=[]
 const auth={getUser:async()=>ok({user:{id:actor}})}
 const db={auth,rpc(name,args){
  const read={
   upt_is_approved:()=>ok(true),
   upt_is_admin:()=>{assert.deepEqual(args,{uid:actor});return adminAnswer},
   upt_current_profile:()=>profileAnswer,
   upt_current_effective_role:()=>ok(role),
  }[name]
  if(read)checks.push(name);else sends.push([name,args])
  return {
   retry(enabled){assert.equal(enabled,false);return this},
   abortSignal(signal){
    assert.ok(signal instanceof AbortSignal)
    if(read)return Promise.resolve(read())
    transports.push(signal)
    return typeof write==='function'?write(signal):Promise.resolve(write)
   },
  }
 }}
 return {db,sends,checks,transports}
}

async function submit(desk,name,values,{locale='en',cookie,signal}={}){
 const action='lib/actions/uptilldawn.ts#'+name
 const form=new FormData(),body=new FormData()
 for(const [key,value] of Object.entries(values))for(const item of Array.isArray(value)?value:[value])form.append(key,item)
 body.set('_id',action)
 body.set('_args',JSON.stringify(encode([form],body)))
 const result=await nativeRosterActionResponse(new Request(base+'/api/migration/actions',{
  method:'POST',headers:{Origin:base,'Sec-Fetch-Site':'same-origin','Accept-Language':locale,
   ...(cookie?{Cookie:cookie}:{})},body,signal,
 }),desk.db,action)
 assert.equal(result.headers.get('cache-control'),'private, no-store')
 const json=await result.json()
 return {status:result.status,refresh:json.refresh,code:json.code,error:json.error,value:json.value?decode(json.value,new FormData()):undefined}
}

test('Original native shift plan honors midnight, overlap, disabled defaults and trustworthy scheduling receipts',async()=>{
 for(const [name,fields,rpc,args,receipt] of [
  ['createShift',{...plan,workplace_id:workplace,user_id:recipient},'upt_create_shift',{
   p_workplace:workplace,p_user:recipient,p_role_name:'Personeel',p_start:plan.start,p_end:plan.end,p_overlap_allowed:false,p_shift_kind:'event',
  },ok(shift)],
  ['updateShift',{...plan,shift_id:shift,role_name:' Stage lead ',overlap_allowed:'on',shift_kind:'setup'},'upt_update_shift',{
   p_shift:shift,p_role_name:'Stage lead',p_start:plan.start,p_end:plan.end,p_overlap_allowed:true,p_shift_kind:'setup',
  },ok(null)],
 ]){
  const desk=fixture({write:receipt})
  const result=await submit(desk,name,fields)
  assert.deepEqual([result.status,result.refresh,result.value],[200,true,{saved:true}])
  assert.deepEqual(desk.sends,[[rpc,args]])
  assert.deepEqual(desk.checks,['upt_is_approved','upt_is_admin'])
 }
 const creation={...plan,workplace_id:workplace,user_id:recipient}
 for(const [fields,write,status,code,count] of [
  [{...creation,end:plan.start},ok(shift),422,'action_failed',0],
  [{...creation,shift_kind:'unknown'},ok(shift),422,'action_failed',0],
  [creation,capacity,422,'workplace_capacity_exceeded',1],
  [creation,refusal,422,'action_failed',1],
  [creation,ok(null),409,'shift_plan_unconfirmed',1],
  [creation,()=>Promise.reject(Error('Synthetic lost connection')),409,'shift_plan_unconfirmed',1],
 ]){
  const desk=fixture({write})
  const result=await submit(desk,'createShift',fields)
  assert.deepEqual([result.status,result.code,result.refresh],[status,code,undefined])
  assert.equal(desk.sends.length,count)
 }
})

test('Original native crew availability preserves setup/breakdown preferences and no disposition is reported after an unknown receipt',async()=>{
 for(const [write,status,refresh,value] of [
  [ok(null),200,true,{saved:true}],[ok(false),200,false,{code:'availability_unconfirmed'}],[refusal,422,undefined,undefined],
 ]){
  const f=fixture({role:'staff',write})
  const result=await submit(f,'setEventAvailability',{event_id:event,response:'can',
   setup_available:'yes',breakdown_available:'no',reason:' Travel after the show '})
  assert.deepEqual([result.status,result.refresh,result.value],[status,refresh,value])
  assert.deepEqual(f.sends,[['upt_set_event_availability_with_reason',{
   p_event:event,p_response:'can',p_setup:true,p_breakdown:false,p_reason:'Travel after the show',
  }]])
  assert.deepEqual(f.checks,['upt_current_profile'])
 }
 const ready=fixture({role:'staff'})
 const declined=await submit(ready,'declineShift',{shift_id:shift,reason:' No lift available '})
 assert.deepEqual([declined.status,declined.refresh],[200,true])
 assert.deepEqual(ready.sends,[['upt_respond_shift',{p_shift:shift,p_response:'declined',p_reason:'No lift available'}]])
 const noReason=fixture({role:'staff'})
 assert.equal((await submit(noReason,'declineShift',{shift_id:shift,reason:' '})).status,422)
 assert.deepEqual(noReason.sends,[])
})

test('Original native responsible handover keeps draft and acknowledgement separate and does not infer a lost save',async()=>{
 for(const [name,fields,receipt,expected,status,code] of [
  ['saveShiftHandover',{event_id:event,workplace_id:workplace,notes:' Worklights still on '},ok(handover),
   ['upt_save_shift_handover',{p_event:event,p_workplace:workplace,p_incoming:undefined,p_mark_ready:false,
    p_equipment_notes:undefined,p_notes:'Worklights still on'}],200,undefined],
  ['saveShiftHandover',{event_id:event,workplace_id:workplace,mark_ready:'true'},ok(handover),null,422,'action_failed'],
  ['acceptShiftHandover',{handover_id:handover},ok(null),['upt_accept_shift_handover',{p_handover:handover}],200,undefined],
  ['acceptShiftHandover',{handover_id:handover},{error:null},['upt_accept_shift_handover',{p_handover:handover}],409,'handover_write_unconfirmed'],
  ['acceptShiftHandover',{handover_id:handover},refusal,['upt_accept_shift_handover',{p_handover:handover}],422,'action_failed'],
 ]){
  const desk=fixture({role:'responsible_lead',write:receipt})
  const result=await submit(desk,name,fields,{cookie:'uptilldawn-language=de','locale':'en'})
  assert.deepEqual([result.status,result.code,result.refresh],[status,code,status===200?true:undefined])
  if(status===409)assert.match(result.error,/Schichtübergabe/)
  assert.deepEqual(desk.sends,expected?[expected]:[])
  assert.deepEqual(desk.checks,['upt_current_profile','upt_current_effective_role'])
 }
})

test('Original native ordinary emergency detail edit preserves the exact event and never repeats an uncertain notification write',async()=>{
 const fields={event_id:event,emergency_number:'112',assembly_point:' Hall exit '}
 for(const [options,patch,status,code,count] of [
  [{},{},200,undefined,1],
  [{write:refusal},{},422,'emergency_save_rejected',1],
  [{write:ok(false)},{},409,'emergency_save_unconfirmed',1],
  [{},{emergency_number:''},422,'action_failed',0],
  [{adminAnswer:{data:null,error:{message:'Local read not confirmed'}}},{},503,'action_unavailable',0],
 ]){
  const f=fixture(options)
  const result=await submit(f,'updateEventEmergencyInformation',{...fields,...patch},{locale:'fr'})
  assert.equal(result.status,status)
  assert.equal(result.code,code)
  assert.equal(f.sends.length,count)
  if(count)assert.deepEqual(f.sends[0],['upt_upsert_event_emergency_information',{
   p_event:event,p_emergency_number:'112',p_first_aid_contact:undefined,p_security_contact:undefined,
   p_assembly_point:'Hall exit',p_procedure:undefined,
  }])
 }
})
