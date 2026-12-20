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
const {requestShiftReplacement,requestShiftSwap,claimOpenShift,respondShiftChange,cancelShiftChange,decideShiftChange}=await import('../lib/actions/uptilldawn.ts').finally(()=>hook.deregister())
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
  for(const reply of [{data:null,error:null},{data:'bad-id',error:null},{data:'00000000-0000-0000-0000-000000000000',error:null},{data:receipt},new Error('fixture unavailable')]){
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

for(const [run,method,fields,exact] of [
 [respondShiftChange,'upt_respond_shift_change',{response:'accepted'},{status:'pending',replacement_response:'accepted'}],
 [respondShiftChange,'upt_respond_shift_change',{response:'declined'},{status:'rejected',replacement_response:'declined'}],
 [cancelShiftChange,'upt_cancel_shift_change',{},{status:'cancelled'}],
 [decideShiftChange,'upt_decide_shift_change',{decision:'approved'},{status:'approved'}],
 [decideShiftChange,'upt_decide_shift_change',{decision:'rejected',reason:'No availability'},{status:'rejected',decision_reason:'No availability'}],
]){
 test('Next '+method+' confirms requested state on the exact signed request',async t=>{
  const id=receipt
  for(const [name,rows] of [
   ['absent',[]],['unrelated',[{...exact,id:target,replacement_user_id:actor,requester_id:actor}]],
   ['stale',[{id,status:'rejected',replacement_response:'pending',requester_id:actor,replacement_user_id:actor,decision_reason:'Planning gewijzigd; aanvraag vervallen.'}]],
   ['confirmed',[{...exact,id,replacement_user_id:actor,requester_id:actor}]],
  ]){
   const f=fixture(t)
   const old=globalThis.shiftRequestOriginalFixture.db.rpc
   globalThis.shiftRequestOriginalFixture.db.rpc=(key,args)=>{
    if(key==='upt_is_approved'||key==='upt_is_admin')return Promise.resolve({data:true,error:null})
    if(key===method)return {retry(enabled){assert.equal(enabled,false);return this},abortSignal(signal){
     assert.ok(signal instanceof AbortSignal)
     f.writes.push(args);return Promise.resolve({data:null,error:null})
    }}
    if(key==='upt_shift_change_requests')return {
     select(value){assert.equal(value,'id,status,replacement_response,replacement_user_id,requester_id,decision_reason');return this},
     eq(key,value){assert.deepEqual([key,value],['id',id]);return this},
     retry(enabled){assert.equal(enabled,false);return this},
     abortSignal(signal){assert.ok(signal instanceof AbortSignal);return Promise.resolve({data:rows,error:null})},
    }
    return old(key,args)
   }
   if(name==='confirmed'){await run(form({request_id:id,...fields}));assert.ok(f.effects.includes('/shifts'))}
   else{await assert.rejects(run(form({request_id:id,...fields})),/Aanvraag niet bevestigd/);assert.deepEqual(f.effects,[])}
   assert.equal(f.writes.length,1)
  }
 })
}

for(const [name,run,args] of cases){
 test('original '+name+' treats a definite refusal differently from an unverified receipt',async t=>{
  const f=fixture(t,{reply:{data:null,error:{code:'23514'}}})
  await assert.rejects(run(form()),/Opslaan mislukt/)
  assert.deepEqual(f.writes,[args])
  assert.deepEqual(f.effects,[])
 })
}

test('original shift approval can be submitted without an optional note',async t=>{
 const f=fixture(t)
 const old=globalThis.shiftRequestOriginalFixture.db.rpc
 globalThis.shiftRequestOriginalFixture.db.rpc=(name,args)=>{
  if(name==='upt_is_approved'||name==='upt_is_admin')return Promise.resolve({data:true,error:null})
  if(name==='upt_decide_shift_change')return {retry(enabled){assert.equal(enabled,false);return this},abortSignal(signal){
   assert.ok(signal instanceof AbortSignal)
   f.writes.push(args);return Promise.resolve({data:null,error:null})
  }}
  if(name==='upt_shift_change_requests')return {
   select(){return this},eq(key,value){assert.deepEqual([key,value],['id',receipt]);return this},
   retry(enabled){assert.equal(enabled,false);return this},
   abortSignal(){return Promise.resolve({data:[{id:receipt,status:'approved'}],error:null})},
  }
  return old(name,args)
 }
 const request=form({request_id:receipt,decision:'approved'})
 request.delete('reason')
 await decideShiftChange(request)
 assert.deepEqual(f.writes,[{p_request:receipt,p_decision:'approved'}])
 assert.deepEqual(f.effects,['/shifts','/workplaces','/operations','/notifications'])
})

test('Original shift-request forms do not submit the first value of stale editor controls',async t=>{
 const update=[
  [requestShiftReplacement,{},['shift_id','replacement_user_id','reason']],
  [requestShiftSwap,{},['shift_id','target_shift_id','replacement_user_id','reason']],
  [claimOpenShift,{},['shift_id','reason']],
  [respondShiftChange,{request_id:receipt,response:'accepted'},['request_id','response']],
  [cancelShiftChange,{request_id:receipt},['request_id']],
  [decideShiftChange,{request_id:receipt,decision:'approved'},['request_id','decision','reason']],
 ]
 const newValue={shift_id:target,target_shift_id:shift,replacement_user_id:actor,reason:'Alternate planning',
  request_id:target,response:'declined',decision:'rejected'}
 for(const [run,values,fields] of update)for(const field of fields)for(const type of ['stale','attachment']){
  const f=fixture(t)
  const db=globalThis.shiftRequestOriginalFixture.db
  const rpc=db.rpc
  db.rpc=(key,args)=>{
   if(key==='upt_is_approved'||key==='upt_is_admin')return Promise.resolve({data:true,error:null})
   if(key==='upt_shift_change_requests')return {select(){return this},eq(){return this},retry(){return this},
    abortSignal(){return Promise.resolve({data:[{id:receipt,status:'approved'}],error:null})},
   }
   if(['upt_respond_shift_change','upt_cancel_shift_change','upt_decide_shift_change'].includes(key))
    return {retry(){return this},abortSignal(){f.writes.push(args);return Promise.resolve({data:null,error:null})}}
   return rpc(key,args)
  }
  const input=form(values)
  if(type==='attachment')input.set(field,new File(['Planning memo'],'planning.txt',{type:'text/plain'}))
  else input.append(field,newValue[field])
  const prior=[...input]
  await assert.rejects(run(input),/Controleer de ingevulde roostervelden/,run.name+' '+field+' '+type)
  assert.deepEqual(f.writes,[],run.name+' '+field)
  assert.deepEqual(f.effects,[])
  assert.deepEqual([...input],prior)
 }
})
