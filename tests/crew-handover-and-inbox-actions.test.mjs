import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const fixture=Symbol.for('uptilldawn.crew-action-fixture')
const state={db:null,effects:[]}
globalThis[fixture]=state
const stub=(source)=>'data:text/javascript,'+encodeURIComponent(source)
const scope="globalThis[Symbol.for('uptilldawn.crew-action-fixture')]"
const mocks={
 '@/lib/supabase/crew-server':stub('export const createClient=async()=>'+scope+'.connect?'+scope+'.connect():'+scope+'.db'),
 '@/lib/save-success':stub('export const revalidatePath=async path=>'+scope+'.effects.push(path); export const markSaveSuccess=async()=>{throw Error("Unexpected save banner")}'),
 '@/lib/actions/auth':stub('export const getCurrentUser=async()=>{throw Error("Unexpected profile lookup")}'),
 'next/navigation':stub('export const redirect=()=>{throw Error("Unexpected navigation")}'),
 'server-only':stub('export {}'),
}
const hook=registerHooks({resolve(specifier,context,next){
 if(Object.hasOwn(mocks,specifier))return {url:mocks[specifier],shortCircuit:true}
 if(specifier.startsWith('@/'))return next(new URL('../'+specifier.slice(2)+'.ts',import.meta.url).href,context)
 return next(specifier,context)
}})
let actions
try{actions=await import('../lib/actions/uptilldawn.ts')}finally{hook.deregister()}
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')
const form=values=>{
 const f=new FormData()
 for(const [key,value] of Object.entries(values))f.set(key,value)
 return f
}
const base={event_id:uuid(1),workplace_id:uuid(2)}
const routes=['/operations','/notifications']
const inboxRoutes=['/notifications','/portals/administration/modules/notifications','/portals/promotion/notifications']
const voidStockReceipts=new Set(['upt_set_inventory_asset_details','upt_cancel_inventory_settlement','upt_report_workplace_inventory_condition',
 'upt_restock_inventory_item','upt_restore_inventory_quantity','upt_settle_inventory_issue','upt_decide_inventory_settlement'])
const stockReceipts=new Set(['upt_create_inventory_item','upt_issue_inventory','upt_request_inventory_settlement',...voidStockReceipts])
function setup({actor=uuid(3),approved=true,blocked=false,role='responsible_lead',effective=role,error=null,from,profiles,inboxCount=0,confirmationData,shiftReceipt=[]}={}){
 state.effects=[]
 const calls=[]
 state.db={
  auth:{getUser:async()=>({data:{user:actor?{id:actor}:null}})},
  rpc:(name,args)=>{
   if(name==='upt_is_approved')return Promise.resolve({data:approved,error:null})
   if(name==='upt_is_admin')return Promise.resolve({data:role==='admin',error:null})
   if(name==='upt_admin_profiles'&&profiles)return profiles
   if(name==='upt_current_profile')return {data:[{approved,role,account_blocked:blocked}],error:null}
   if(name==='upt_current_effective_role')return {data:effective,error:null}
   calls.push([name,args])
   if(name==='upt_shift_change_requests'){
    const pending=Promise.resolve({error:null,data:shiftReceipt})
    return Object.assign(pending,{
     select(fields){assert.equal(fields,'id,status,replacement_response,replacement_user_id,requester_id,decision_reason');return this},
     eq(field,id){assert.deepEqual([field,id],['id',requestId]);return this},
     retry(value){assert.equal(value,false);return this},
     abortSignal(signal){assert.ok(signal instanceof AbortSignal);return this},
    })
   }
   if(['upt_respond_shift_change','upt_cancel_shift_change','upt_decide_shift_change'].includes(name)){
    const pending=Promise.resolve({error,data:null})
    return Object.assign(pending,{retry(value){assert.equal(value,false);return this},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return this}})
   }
   if(['upt_mark_notification_read','upt_acknowledge_briefing','upt_acknowledge_personal_instruction'].includes(name)){
    const data=confirmationData===undefined?(name==='upt_acknowledge_personal_instruction'?uuid(70):null):confirmationData
    const pending=Promise.resolve({error,data})
    return Object.assign(pending,{retry(value){assert.equal(value,false);return this},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return this}})
   }
   if(['upt_confirm_shift','upt_respond_shift','upt_reassign_shift','upt_cancel_shift'].includes(name)){
    return Object.assign(Promise.resolve({error,data:confirmationData===undefined?null:confirmationData}),{
     retry(value){assert.equal(value,false);return this},
     abortSignal(signal){assert.ok(signal instanceof AbortSignal);return this},
    })
   }
   if(['upt_assign_available_crew_shift','upt_create_shift','upt_update_shift'].includes(name)){
    const data=confirmationData===undefined?(error||name==='upt_update_shift'?null:uuid(70)):confirmationData
    return Object.assign(Promise.resolve({error,data}),{
     retry(value){assert.equal(value,false);return this},
     abortSignal(signal){assert.ok(signal instanceof AbortSignal);return this},
    })
   }
   if(stockReceipts.has(name)||name==='upt_save_shift_handover'||name==='upt_accept_shift_handover'||name==='upt_request_shift_change'){
    const data=confirmationData===undefined?(error||name==='upt_accept_shift_handover'||voidStockReceipts.has(name)?null:uuid(70)):confirmationData
    const pending=Promise.resolve({error,data})
    return Object.assign(pending,{retry(value){assert.equal(value,false);return this},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return this}})
   }
   return {error,data:name==='upt_manage_own_notification_inbox'?inboxCount:undefined}
  },
  from(table){if(from)return from(table);throw Error('Unexpected unrestricted write')},
 }
 return calls
}
test('Next handover draft is limited to one signed scope and allows no incoming selection',async()=>{
 const calls=setup({role:'staff',effective:'responsible_lead'})
 await actions.saveShiftHandover(form({...base,equipment_notes:'   abc  ',notes:' '}))
 assert.deepEqual(calls,[['upt_save_shift_handover',{
  p_event:base.event_id,p_workplace:base.workplace_id,p_incoming:undefined,p_equipment_notes:'abc',p_notes:undefined,p_mark_ready:false,
 }]])
 assert.deepEqual(state.effects,routes)
})
test('Next handover readiness requires the incoming colleague and bounds notes before saving',async()=>{
 const calls=setup()
 await assert.rejects(actions.saveShiftHandover(form({...base,mark_ready:'true'})),/inkomende verantwoordelijke/)
 await assert.rejects(actions.saveShiftHandover(form({...base,mark_ready:'true',incoming_user_id:'not selected'})))
 assert.deepEqual(calls,[])
 assert.deepEqual(state.effects,[])
 await actions.saveShiftHandover(form({...base,mark_ready:'true',incoming_user_id:' '+uuid(4)+' ',equipment_notes:'a'.repeat(2001),notes:'b'.repeat(4001)}))
 assert.deepEqual(calls,[['upt_save_shift_handover',{
  p_event:base.event_id,p_workplace:base.workplace_id,p_incoming:uuid(4),p_equipment_notes:'a'.repeat(2000),p_notes:'b'.repeat(4000),p_mark_ready:true,
 }]])
 assert.deepEqual(state.effects,routes)
})
test('Next handover acceptance requires a signed approved responsible; rejected writes do not refresh',async()=>{
 for(const account of [{actor:null},{approved:false},{blocked:true},{role:'staff'},{effective:'staff'},{effective:null}]){
  const calls=setup(account)
  await assert.rejects(actions.acceptShiftHandover(form({handover_id:uuid(5)})))
  assert.deepEqual(calls,[])
  assert.deepEqual(state.effects,[])
 }
 const command=['upt_accept_shift_handover',{p_handover:uuid(5)}]
 for(const [code,message] of [['P0001',/Opslaan mislukt/],['PGRST000',/Wijziging niet bevestigd/]]){
  const failed=setup({error:{code}})
  await assert.rejects(actions.acceptShiftHandover(form({handover_id:uuid(5)})),message)
  assert.deepEqual(failed,[command])
  assert.deepEqual(state.effects,[])
 }
 const success=setup()
 await actions.acceptShiftHandover(form({handover_id:uuid(5)}))
 assert.deepEqual(success,[command])
 assert.deepEqual(state.effects,routes)
})
test('Next inbox uses one distinct scoped action for reading, removal and bulk; failed writes do not refresh',async()=>{
 for(const [method,input,expected] of [
  ['markNotificationRead',{notification_id:uuid(5)},['upt_mark_notification_read',{p_notification:uuid(5)}]],
  ['markAllNotificationsRead',{},['upt_manage_own_notification_inbox',{p_action:'read_all'}]],
  ['markAllNotificationsRead',{notification_action:'dismiss_all',confirm:'yes'},['upt_manage_own_notification_inbox',{p_action:'dismiss_all'}]],
  ['markAllNotificationsRead',{notification_action:'dismiss_one',notification_id:uuid(5),confirm:'yes'},['upt_manage_own_notification_inbox',{p_action:'dismiss_one',p_notification:uuid(5)}]],
 ]){
  const failed=setup({error:{code:'PGRST000'}})
  await assert.rejects(actions[method](form(input)),method==='markNotificationRead'?/Wijziging niet bevestigd/:/Opslaan mislukt/)
  assert.deepEqual(failed,[expected])
  assert.deepEqual(state.effects,[])
  const success=setup()
  await actions[method](form(input))
  assert.deepEqual(success,[expected])
  assert.deepEqual(state.effects,inboxRoutes)
 }
 const forbidden=setup()
 await assert.rejects(actions.markAllNotificationsRead(form({notification_action:'dismiss_all'})),/confirmation required/)
 assert.deepEqual(forbidden,[])
 assert.deepEqual(state.effects,[])
})

test('Next inbox does not refresh or retry when the write count is unconfirmed',async()=>{
 for(const inboxCount of [null,'0',-1,1.25,2]){
  const calls=setup({inboxCount})
  const fields=form({notification_action:'dismiss_one',notification_id:uuid(5),confirm:'yes'})
  await assert.rejects(actions.markAllNotificationsRead(fields),{cause:'notification_inbox_write_unconfirmed'})
  assert.deepEqual(calls,[['upt_manage_own_notification_inbox',{p_action:'dismiss_one',p_notification:uuid(5)}]])
  assert.deepEqual(state.effects,[])
 }
})

test('Next inbox stops waiting for a stalled receipt and does not refresh or replay',async()=>{
 setup()
 const calls=[]
 let signal
 const timer=globalThis.setTimeout
 globalThis.setTimeout=(fn,ms,...args)=>timer(fn,ms===8000?10:ms,...args)
 try{
  state.db.rpc=(name,args)=>{
   calls.push([name,args])
   const hold=new Promise(()=>{})
   return Object.assign(hold,{
    retry(enabled){assert.equal(enabled,false);return this},
    abortSignal(value){signal=value;return this},
   })
  }
  await assert.rejects(actions.markAllNotificationsRead(form({notification_action:'dismiss_all',confirm:'yes'})),/Controleer je inbox/)
  assert.deepEqual(calls,[['upt_manage_own_notification_inbox',{p_action:'dismiss_all'}]])
  assert.equal(signal?.aborted,true)
  assert.deepEqual(state.effects,[])
 }finally{globalThis.setTimeout=timer}
})

const start='2026-12-19T20:00:00+01:00',end='2026-12-20T05:30:00+01:00'
const eventForm={...base,name:' Event with crew ',start_at:start,end_at:end,radius:'100',venue:' Stage ',address:' Fixture road ',latitude:'0',longitude:'4.52',max_joiners:'12'}
const workplaceForm={...base,name:' Entrance ',default_shift_start:start,default_shift_end:end,minimum_staff:'1',target_staff:'2',maximum_staff:'4'}
const assertNoWrite=()=>{throw Error('Unexpected database write')}
function updateDb(table,id,receipt,calls){
 return requested=>{
  assert.equal(requested,table)
  const result={data:receipt,error:null}
  const chain={
   select(fields){
    calls.push(['select',fields])
    return chain
   },
   eq(column,value){
    assert.deepEqual([column,value],column==='event_id'&&table==='workplaces'?['event_id',base.event_id]:['id',id])
    return chain
   },
   retry(enabled){assert.equal(enabled,false);return chain},
   abortSignal(signal){assert.ok(signal instanceof AbortSignal);return chain},
   single:async()=>({data:{event_id:base.event_id},error:null}),
   maybeSingle:async()=>result,
   then(resolve,reject){return Promise.resolve(result).then(resolve,reject)},
   update(row){calls.push(['update',row]);return chain},
  }
  return chain
 }
}
test('Next event creation keeps a verified zero coordinate and writes explicit staff limit and cutoff',async()=>{
 const rows=[]
 setup({role:'admin',from:table=>{
  assert.equal(table,'events')
  return {insert:async row=>{rows.push(row);return {error:null}}}
 }})
 await actions.createEvent(form(eventForm))
 assert.deepEqual(rows,[{name:'Event with crew',venue:'Stage',address:'Fixture road',latitude:0,longitude:4.52,
  start_at:start,end_at:end,start_date:start,end_date:end,registration_deadline:start,max_joiners:12,
  facebook_event_url:null,checkin_radius_m:100,created_by:uuid(3)}])
 assert.deepEqual(state.effects,['/events'])
})
test('Next event create/update reject incomplete positions, past-end times and invalid participant limits before writing',async()=>{
 for(const [fields,code] of [
  [{longitude:''},'event_edit_invalid'],[{latitude:'91'},'event_edit_invalid'],
  [{registration_deadline:end},'event_edit_deadline'],[{end_at:start},'event_edit_dates'],[{max_joiners:'0'},'event_edit_invalid'],
 ]){
  setup({role:'admin',from:assertNoWrite})
  await assert.rejects(actions.createEvent(form({...eventForm,...fields})),error=>error.message!=='Unexpected database write')
  assert.deepEqual(await actions.updateEvent(form({...eventForm,...fields})),{code})
  assert.deepEqual(state.effects,[])
 }
})
test('Next event update only confirms when the exact edited record is returned',async()=>{
 for(const receipt of [null,{id:uuid(99)},{id:base.event_id}]){
  const writes=[]
  const from=updateDb('events',base.event_id,receipt,writes)
  let retries=0,signals=0
  setup({role:'admin',from:table=>Object.assign(from(table),{
   retry(value){assert.equal(value,false);retries++;return this},
   abortSignal(signal){assert.ok(signal instanceof AbortSignal);signals++;return this},
  })})
  const pending=actions.updateEvent(form(eventForm))
  if(receipt?.id===base.event_id){
   assert.deepEqual(await pending,{saved:true})
   assert.deepEqual(state.effects,['/events','/portals/administration/modules/events'])
  }else{
   await assert.rejects(pending,{cause:'platform_operation_unknown'})
   assert.deepEqual(state.effects,[])
  }
  assert.equal(writes.length,2)
  assert.equal(retries,1)
  assert.equal(signals,1)
  assert.deepEqual(writes[1],['select','id'])
  assert.deepEqual([writes[0][1].latitude,writes[0][1].longitude],[0,4.52])
 }
})
test('Next workplace creation derives scoped order and confirms only the new row',async()=>{
 for(const receipt of ['matched','missing','rejected']){
  const writes=[]
  const from=table=>{
   assert.equal(table,'workplaces')
   let draft
   const query={select(fields){assert.equal(fields,draft?'id':'sort_order');return query},
    eq(key,value){assert.deepEqual([key,value],['event_id',base.event_id]);return query},
    order(key,options){assert.deepEqual([key,options],['sort_order',{ascending:false}]);return query},
    limit(n){assert.equal(n,1);return query},retry(enabled){assert.equal(enabled,false);return query},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return query},
    maybeSingle:async()=>draft?{data:receipt==='matched'?{id:draft.id}:null,error:receipt==='rejected'?{code:'23505'}:null}:
     {data:{sort_order:30},error:null},
    insert(row){draft=row;writes.push(row);return query}}
   return query
  }
  setup({role:'admin',from})
  assert.deepEqual(await actions.addWorkplace(form({...workplaceForm,minimum_staff:'5'})),{code:'workplace_edit_capacity'})
  assert.deepEqual(writes,[])
  const pending=actions.addWorkplace(form(workplaceForm))
  if(receipt==='matched')assert.deepEqual(await pending,{saved:true})
  else if(receipt==='rejected')assert.deepEqual(await pending,{code:'workplace_edit_rejected'})
  else await assert.rejects(pending,{cause:'platform_operation_unknown'})
  assert.equal(writes.length,1)
  const {id,...row}=writes[0]
  assert.match(id,/^[a-f0-9-]{36}$/)
  assert.deepEqual(row,{event_id:base.event_id,name:'Entrance',description:null,sort_order:40,default_shift_start:start,default_shift_end:end,
   is_active:true,minimum_staff:1,target_staff:2,maximum_staff:4})
  assert.deepEqual(state.effects,receipt==='matched'?['/events','/workplaces','/shifts']:[])
 }
})
test('Next workplace edit must confirm the same row, even when the preliminary lookup found it',async()=>{
 for(const receipt of [null,{id:base.workplace_id}]){
  const writes=[]
  setup({role:'admin',from:updateDb('workplaces',base.workplace_id,receipt,writes)})
  const pending=actions.updateWorkplace(form({...workplaceForm,is_active:'on'}))
  if(receipt){
   assert.deepEqual(await pending,{saved:true})
   assert.deepEqual(state.effects,['/workplaces','/shifts'])
  }else{
   await assert.rejects(pending,{cause:'platform_operation_unknown'})
   assert.deepEqual(state.effects,[])
  }
  assert.equal(writes[0][1],'event_id')
  assert.deepEqual(writes[2],['select','id'])
 }
})
test('Next event participation is all-or-nothing for stale selections, deduplicates current choices and preserves roles',async()=>{
 const ids=[uuid(8),uuid(9)]
 function selection(result){
  return {select:()=>selection(result),eq:()=>selection(result),in:async()=>({data:result,error:null})}
 }
 const f=form({event_id:base.event_id})
 for(const id of [ids[0],...ids])f.append('user_id',id)
 for(const stale of [true,false]){
  const writes=[]
  setup({role:'admin',profiles:selection(ids.map((id,i)=>({id,role:i===0?'responsible_lead':'staff'}))),
   from:table=>table==='event_availability'?selection((stale?ids.slice(0,1):ids).map(user_id=>({user_id}))):
    {upsert(rows,opts){
     assert.equal(table,'event_members');writes.push([rows,opts])
     const q={select(fields){assert.equal(fields,'event_id,user_id,event_role');return q},
      retry(value){assert.equal(value,false);return q},
      abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
      then(ok,bad){return Promise.resolve({data:rows,error:null}).then(ok,bad)}}
     return q
    }}})
  const pending=actions.addAvailableEventMembers(f)
  if(stale){
   await assert.rejects(pending,/niet langer beschikbaar/)
   assert.deepEqual(writes,[])
   assert.deepEqual(state.effects,[])
  }else{
   await pending
   assert.deepEqual(writes,[[ids.map((user_id,i)=>({event_id:base.event_id,user_id,event_role:i===0?'responsible_lead':'employee'})),
    {onConflict:'event_id,user_id'}]])
   assert.deepEqual(state.effects,['/events','/tasks','/briefings','/shifts','/workplaces'])
  }
 }
})

const shiftId=uuid(21),requestId=uuid(22),candidate=uuid(23),otherShift=uuid(24)
const rosterForm={...base,shift_id:shiftId,request_id:requestId,user_id:candidate,replacement_user_id:candidate,target_shift_id:otherShift,
 start,end,reason:'  Fixture scheduling reason  '}
const shiftRoutes=['/shifts','/workplaces','/operations']
const notifiedRoutes=[...shiftRoutes,'/notifications']
const requestRoutes=['/shifts','/notifications']
test('Next shift planning uses the intended signed command and preserves overlap and kind',async()=>{
 const props={p_role_name:'Personeel',p_start:start,p_end:end,p_overlap_allowed:true,p_shift_kind:'setup'}
 for(const [method,rpc,args,routes] of [
  ['createShift','upt_create_shift',{p_workplace:base.workplace_id,p_user:candidate,...props},shiftRoutes],
  ['updateShift','upt_update_shift',{p_shift:shiftId,...props},shiftRoutes],
  ['assignAvailableCrewShift','upt_assign_available_crew_shift',{p_event:base.event_id,p_workplace:base.workplace_id,p_user:candidate,...props},
   ['/events','/shifts','/workplaces','/operations','/tasks','/briefings']],
  ['reassignShift','upt_reassign_shift',{p_shift:shiftId,p_user:candidate,p_reason:'Fixture scheduling reason'},notifiedRoutes],
  ['cancelShift','upt_cancel_shift',{p_shift:shiftId},shiftRoutes],
 ]){
  const calls=setup({role:'admin'})
  await actions[method](form({...rosterForm,shift_kind:'setup',overlap_allowed:'on',...(method==='cancelShift'?{reason:' '}: {})}))
  assert.deepEqual(calls,[[rpc,args]],method)
  assert.deepEqual(state.effects,routes,method)
 }
})
test('Next create and edit shift distinguish valid receipts, uncertainty, and capacity', async()=>{
 const fd=form(rosterForm)
 for(const [method,rpc,receipt,invalid] of [
  ['createShift','upt_create_shift',shiftId,[null,'','00000000-0000-0000-0000-000000000000',{id:shiftId}]],
  ['updateShift','upt_update_shift',null,[shiftId,{},false]],
 ]){
  const confirmed=setup({role:'admin',confirmationData:receipt})
  assert.deepEqual(await actions[method](fd),{saved:true})
  assert.equal(confirmed.length,1)
  assert.deepEqual(state.effects,shiftRoutes)
  for(const confirmationData of invalid){
   const unknown=setup({role:'admin',confirmationData})
   await assert.rejects(actions[method](fd),{cause:'shift_plan_unconfirmed'})
   assert.deepEqual(unknown.map(call=>call[0]),[rpc])
   assert.deepEqual(state.effects,[])
  }
  for(const [message,code] of [['Maximumbezetting van deze werkplek wordt overschreden.','workplace_capacity_exceeded'],['Private fixture detail','action_failed']]){
   const rejected=setup({role:'admin',error:{code:'P0001',message}})
   assert.deepEqual(await actions[method](fd),{code})
   assert.deepEqual(rejected.map(call=>call[0]),[rpc])
   assert.deepEqual(state.effects,[])
  }
 }
})
test('Next available crew assignment refreshes only after an authoritative new shift receipt',async()=>{
 const fd=form({...rosterForm,shift_kind:'setup',overlap_allowed:'on'})
 const saved=setup({role:'admin',confirmationData:shiftId})
 assert.deepEqual(await actions.assignAvailableCrewShift(fd),{saved:true})
 assert.deepEqual(state.effects,['/events','/shifts','/workplaces','/operations','/tasks','/briefings'])
 assert.equal(saved.length,1)
 for(const confirmationData of [null,'','00000000-0000-0000-0000-000000000000',{id:shiftId}]){
  const unknown=setup({role:'admin',confirmationData})
  await assert.rejects(actions.assignAvailableCrewShift(fd),{cause:'shift_plan_unconfirmed'})
  assert.equal(unknown.length,1)
  assert.deepEqual(state.effects,[])
 }
 const blocked=setup({role:'admin',error:{code:'P0001',message:'Maximumbezetting van deze werkplek wordt overschreden.'}})
 assert.deepEqual(await actions.assignAvailableCrewShift(fd),{code:'workplace_capacity_exceeded'})
 assert.equal(blocked.length,1)
 assert.deepEqual(state.effects,[])
})
test('Next shift responses and change requests send distinct commands and never replay on error',async()=>{
 const why='Fixture scheduling reason'
 for(const [method,extra,rpc,args,routes] of [
  ['confirmShift',{},'upt_confirm_shift',{p_shift:shiftId},shiftRoutes],
  ['declineShift',{},'upt_respond_shift',{p_shift:shiftId,p_response:'declined',p_reason:why},notifiedRoutes],
  ['requestShiftReplacement',{},'upt_request_shift_change',{p_type:'replacement',p_shift:shiftId,p_replacement:candidate,p_reason:why},requestRoutes],
  ['requestShiftSwap',{},'upt_request_shift_change',{p_type:'swap',p_shift:shiftId,p_replacement:candidate,p_target_shift:otherShift,p_reason:why},requestRoutes],
  ['claimOpenShift',{},'upt_request_shift_change',{p_type:'claim-open-shift',p_shift:shiftId,p_reason:why},requestRoutes],
  ['respondShiftChange',{response:'accepted'},'upt_respond_shift_change',{p_request:requestId,p_response:'accepted'},requestRoutes],
  ['cancelShiftChange',{},'upt_cancel_shift_change',{p_request:requestId},requestRoutes],
  ['decideShiftChange',{decision:'rejected'},'upt_decide_shift_change',{p_request:requestId,p_decision:'rejected',p_reason:why},notifiedRoutes],
 ]){
  const options={role:method==='decideShiftChange'?'admin':'staff'}
  const fields={...rosterForm,...extra}
  const decisionReceipt=method==='respondShiftChange'?{id:requestId,status:'pending',replacement_response:'accepted',replacement_user_id:uuid(3)}
   :method==='cancelShiftChange'?{id:requestId,status:'cancelled',requester_id:uuid(3)}
   :method==='decideShiftChange'?{id:requestId,status:'rejected',decision_reason:why}:null
  const expected=[[rpc,args],...(decisionReceipt?[['upt_shift_change_requests',undefined]]:[])]
  const failed=setup({...options,error:{code:'PGRST000'}})
  await assert.rejects(actions[method](form(fields)),decisionReceipt||rpc==='upt_request_shift_change'?/Aanvraag niet bevestigd/:/Wijziging niet bevestigd/,method)
  assert.deepEqual(failed,expected,method)
  assert.deepEqual(state.effects,[],method)
  if(decisionReceipt){
   const rejected=setup({...options,error:{code:'P0001'}})
   await assert.rejects(actions[method](form(fields)),/Opslaan mislukt/,method)
   assert.deepEqual(rejected,[[rpc,args]],method)
   assert.deepEqual(state.effects,[],method)
  }
  const success=setup({...options,shiftReceipt:decisionReceipt?[decisionReceipt]:[]})
  await actions[method](form(fields))
  assert.deepEqual(success,expected,method)
  assert.deepEqual(state.effects,routes,method)
 }
})
test('Next shift operations refresh only after a confirmed write and never replay an uncertain write',async()=>{
 for(const [method,rpc,role] of [
  ['confirmShift','upt_confirm_shift','staff'],['declineShift','upt_respond_shift','staff'],
  ['reassignShift','upt_reassign_shift','admin'],['cancelShift','upt_cancel_shift','admin'],
 ]){
  for(const confirmationData of [[],false,{id:shiftId}]){
   const calls=setup({role,confirmationData})
   await assert.rejects(actions[method](form(rosterForm)),{name:'ShiftPlanUnconfirmed'},method)
   assert.deepEqual(calls.map(([name])=>name),[rpc],method)
   assert.deepEqual(state.effects,[],method)
  }
  const confirmed=setup({role})
  await actions[method](form(rosterForm))
  assert.deepEqual(confirmed.map(([name])=>name),[rpc],method)
  assert.deepEqual(state.effects,['declineShift','reassignShift'].includes(method)?notifiedRoutes:shiftRoutes,method)
 }
})
test('Next roster validation blocks invalid schedules and empty reasons before mutation',async()=>{
 for(const [method,role,extra] of [
  ['createShift','admin',{end:start}],
  ['declineShift','staff',{reason:' '}],
  ['requestShiftSwap','staff',{target_shift_id:''}],
  ['claimOpenShift','staff',{reason:'  x  '}],
  ['respondShiftChange','staff',{response:'changed'}],
  ['decideShiftChange','admin',{decision:'rejected',reason:' '}],
  ['reassignShift','staff',{}],
 ]){
  const calls=setup({role})
  await assert.rejects(actions[method](form({...rosterForm,...extra})),undefined,method)
  assert.deepEqual(calls,[],method)
  assert.deepEqual(state.effects,[],method)
 }
})
test('Next capacity rejection uses fixed translated copy for only the two known SQL messages',async()=>{
 const fixed='Maximumbezetting van deze werkplek wordt overschreden.'
 for(const [error,expected] of [
  [{code:'P0001',message:fixed},fixed],
  [{code:'P0001',message:'Maximumbezetting wordt door de ruil overschreden.'},fixed],
  [{code:'P0001',message:'Maximumbezetting met interne diagnose'},'Opslaan mislukt. Controleer je invoer en probeer opnieuw.'],
  [{code:'PGRST000',message:fixed},'Wijziging niet bevestigd. Controleer de planning voordat je opnieuw probeert.'],
 ]){
  const calls=setup({role:'staff',error})
  await assert.rejects(actions.confirmShift(form(rosterForm)),{message:expected})
  assert.deepEqual(calls,[['upt_confirm_shift',{p_shift:shiftId}]])
  assert.deepEqual(state.effects,[])
 }
 const {translateActionUi}=await import('../lib/ui-translation-catalog-actions.ts')
 assert.deepEqual(['nl','fr','en','de'].map(locale=>translateActionUi(fixed,locale)),[
  fixed,'L’effectif maximal de ce poste est dépassé.',
  'The maximum staffing for this workplace would be exceeded.','Die maximale Besetzung dieses Arbeitsplatzes wird überschritten.',
 ])
})

const inventoryItem=uuid(61),inventoryIssue=uuid(62),inventoryRequest=uuid(63),inventoryWorker=uuid(64)
const inventoryWorkspaceRoutes=['/workplaces','/tasks','/operations']
const inventoryNoticeRoutes=[...inventoryWorkspaceRoutes,'/notifications']
const inventoryCases=[
 ['createInventoryItem','upt_create_inventory_item','responsible_lead',
  {workplace_id:base.workplace_id,name:'  Krat water  ',category:'  Drank  ',quantity:'12'},
  {p_workplace:base.workplace_id,p_name:'Krat water',p_category:'Drank',p_quantity:12,p_item_kind:'consumable'},
  [...inventoryWorkspaceRoutes,'/inventory']],
 ['updateInventoryAssetDetails','upt_set_inventory_asset_details','admin',
  {item_id:inventoryItem,item_kind:'asset',asset_code:'  K-17  ',barcode:'  ',serial_number:'  SN-32  '},
  {p_item:inventoryItem,p_kind:'asset',p_asset_code:'K-17',p_barcode:undefined,p_serial_number:'SN-32'},
  ['/inventory','/workplaces']],
 ['reportWorkplaceInventoryCondition','upt_report_workplace_inventory_condition','responsible_lead',
  {item_id:inventoryItem,phase:'closing',condition:'damaged',quantity:'2',notes:'  Foto volgt  '},
  {p_item:inventoryItem,p_phase:'closing',p_condition:'damaged',p_quantity:2,p_notes:'Foto volgt'},
  ['/inventory','/workplaces','/notifications']],
 ['restockInventoryItem','upt_restock_inventory_item','admin',
  {item_id:inventoryItem,quantity:'100000',notes:'  Levering  '},
  {p_item:inventoryItem,p_quantity:100000,p_notes:'Levering'},[...inventoryWorkspaceRoutes,'/inventory']],
 ['issueInventoryItem','upt_issue_inventory','responsible_lead',
  {item_id:inventoryItem,user_id:inventoryWorker,quantity:'1'},
  {p_item:inventoryItem,p_user:inventoryWorker,p_quantity:1,p_notes:undefined},inventoryNoticeRoutes],
 ['settleInventoryIssue','upt_settle_inventory_issue','staff',
  {issue_id:inventoryIssue,condition:'returned',quantity:'3'},
  {p_issue:inventoryIssue,p_condition:'returned',p_quantity:3,p_notes:undefined},inventoryNoticeRoutes],
 ['requestInventorySettlement','upt_request_inventory_settlement','staff',
  {issue_id:inventoryIssue,condition:'missing',quantity:'2',notes:'  Niet meegeleverd  '},
  {p_issue:inventoryIssue,p_condition:'missing',p_quantity:2,p_notes:'Niet meegeleverd'},inventoryNoticeRoutes],
 ['cancelInventorySettlement','upt_cancel_inventory_settlement','staff',
  {request_id:inventoryRequest},{p_request:inventoryRequest},inventoryWorkspaceRoutes],
 ['decideInventorySettlement','upt_decide_inventory_settlement','admin',
  {request_id:inventoryRequest,decision:'approved',note:'  '},
  {p_request:inventoryRequest,p_decision:'approved'},[...inventoryNoticeRoutes,'/inventory']],
 ['decideInventorySettlement','upt_decide_inventory_settlement','responsible_lead',
  {request_id:inventoryRequest,decision:'rejected',note:'  Nog niet binnen  '},
  {p_request:inventoryRequest,p_decision:'rejected',p_note:'Nog niet binnen'},[...inventoryNoticeRoutes,'/inventory']],
 ['restoreInventoryQuantity','upt_restore_inventory_quantity','responsible_lead',
  {item_id:inventoryItem,condition:'damaged',quantity:'4',notes:'  Gerepareerd  '},
  {p_item:inventoryItem,p_condition:'damaged',p_quantity:4,p_notes:'Gerepareerd'},[...inventoryWorkspaceRoutes,'/inventory']],
]
test('Next inventory actions submit exact warehouse commands and refresh only the affected views',async()=>{
 for(const [method,rpc,role,fields,args,expectedViews] of inventoryCases){
  const calls=setup({role})
  const result=await actions[method](form(fields))
  if(method==='updateInventoryAssetDetails'||method==='decideInventorySettlement')assert.deepEqual(result,{saved:true})
  assert.deepEqual(calls,[[rpc,args]],method)
  assert.deepEqual(state.effects,expectedViews,method)
 }
})
test('Next inventory write failures do not refresh, replay or disclose diagnostics',async()=>{
 for(const [method,rpc,role,fields,args] of inventoryCases){
  const calls=setup({role,error:{code:'PGRST000',message:'Unverified storage status'}})
  const message=stockReceipts.has(rpc)?'Opslaan is niet bevestigd. Controleer de inventaris voordat je opnieuw opslaat.':'Opslaan mislukt. Controleer je invoer en probeer opnieuw.'
  await assert.rejects(actions[method](form(fields)),{message},method)
  assert.deepEqual(calls,[[rpc,args]],method)
  assert.deepEqual(state.effects,[],method)
 }
})
test('Next stock corrections never refresh without a confirmed receipt and distinguish a definitive rejection',async()=>{
 for(const [method,rpc,role,fields,args] of inventoryCases.filter(([,name])=>voidStockReceipts.has(name))){
  const ambiguous=setup({role,confirmationData:[]})
  await assert.rejects(actions[method](form(fields)),{name:'InventoryWriteUnconfirmed'},method)
  assert.deepEqual(ambiguous,[[rpc,args]],method)
  assert.deepEqual(state.effects,[],method)
  const rejected=setup({role,error:{code:'P0001',message:'Untrusted internal details'}})
  await assert.rejects(actions[method](form(fields)),{message:'Opslaan mislukt. Controleer je invoer en probeer opnieuw.'},method)
  assert.deepEqual(rejected,[[rpc,args]],method)
  assert.deepEqual(state.effects,[],method)
 }
})
test('Next inventory holds manager controls to effective roles and signed approved accounts',async()=>{
 for(const [method,,role,fields] of inventoryCases){
  const denied=[{actor:null,role},{approved:false,role},{blocked:true,role}]
  if(role!=='staff')denied.push({role:'admin',effective:'staff'})
  for(const options of denied){
   const calls=setup(options)
   await assert.rejects(actions[method](form(fields)),/Aanmelden|GOEDGEKEURD|toegang|verantwoordelijke/,method)
   assert.deepEqual(calls,[],method)
   assert.deepEqual(state.effects,[],method)
  }
 }
})
test('Next inventory rejects invalid condition, quantity, unselected recipient and empty rejection reason',async()=>{
 for(const [method,role,fields] of [
  ['createInventoryItem','admin',{workplace_id:base.workplace_id,name:' ',quantity:'12'}],
  ['updateInventoryAssetDetails','admin',{item_id:inventoryItem,item_kind:'other'}],
  ['reportWorkplaceInventoryCondition','admin',{item_id:inventoryItem,phase:'opening',condition:'returned',quantity:'1'}],
  ['restockInventoryItem','admin',{item_id:inventoryItem,quantity:'100001'}],
  ['issueInventoryItem','admin',{item_id:inventoryItem,user_id:'',quantity:'1'}],
  ['settleInventoryIssue','staff',{issue_id:inventoryIssue,condition:'damaged',quantity:'1.5'}],
  ['requestInventorySettlement','staff',{issue_id:inventoryIssue,condition:'missing',quantity:'0'}],
  ['cancelInventorySettlement','staff',{request_id:''}],
  ['decideInventorySettlement','admin',{request_id:inventoryRequest,decision:'rejected',note:'  a  '}],
  ['restoreInventoryQuantity','admin',{item_id:inventoryItem,condition:'returned',quantity:'1'}],
 ]){
  const calls=setup({role})
  await assert.rejects(actions[method](form(fields)),undefined,method)
  assert.deepEqual(calls,[],method)
  assert.deepEqual(state.effects,[],method)
 }
})


test('Next requires an explicit receipt for reading messages and acknowledging briefings or instructions',async()=>{
 for(const [name,fields,rpc,args,invalid,paths] of [
  ['markNotificationRead',{notification_id:uuid(5)},'upt_mark_notification_read',{p_notification:uuid(5)},true,inboxRoutes],
  ['acknowledgeBriefing',{id:uuid(5)},'upt_acknowledge_briefing',{p_briefing:uuid(5)},[],['/briefings']],
  ['acknowledgeInstruction',{id:uuid(5)},'upt_acknowledge_personal_instruction',{p_instruction:uuid(5)},null,['/briefings']],
 ]){
  const calls=setup({confirmationData:invalid})
  await assert.rejects(actions[name](form(fields)),{name:'CrewConfirmationUnconfirmed'})
  assert.deepEqual(calls,[[rpc,args]])
  assert.deepEqual(state.effects,[])
  const confirmed=setup()
  await actions[name](form(fields))
  assert.deepEqual(confirmed,[[rpc,args]])
  assert.deepEqual(state.effects,paths)
 }
})

test('Next cannot mark a notification as read after signed client acquisition timed out',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const calls=setup(),db=state.db
 let resume
 state.db=new Promise(resolve=>{resume=resolve})
 const pending=actions.markNotificationRead(form({notification_id:uuid(5)}))
 await new Promise(setImmediate)
 t.mock.timers.tick(7000)
 await assert.rejects(pending,{name:'CrewConfirmationUnconfirmed'})
 resume(db)
 await new Promise(setImmediate)
 assert.deepEqual(calls,[])
 assert.deepEqual(state.effects,[])
})

test('original inbox validates the intent before connection and ignores a late client after timeout',async t=>{
 setup()
 t.mock.timers.enable({apis:['setTimeout']})
 let release, connections=0
 const calls=[]
 state.connect=()=>{
  connections++
  return new Promise(resolve=>{release=resolve})
 }
 try{
  await assert.rejects(actions.markAllNotificationsRead(form({notification_action:'dismiss_all'})),/confirmation required/)
  assert.equal(connections,0)
  const pending=actions.markAllNotificationsRead(form({notification_action:'dismiss_all',confirm:'yes'}))
  const rejection=assert.rejects(pending,/Controleer je inbox/)
  await Promise.resolve()
  assert.equal(connections,1)
  t.mock.timers.tick(7000)
  await rejection
  release({rpc:(...args)=>{calls.push(args);return {data:0,error:null}}})
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(calls,[])
  assert.deepEqual(state.effects,[])
 }finally{delete state.connect}
})

test('explicit rejection of a single read or acknowledgement keeps its view unrefreshed and a confirmed retry refreshes only that view',async()=>{
 for(const [operation,fields,revalidated,rpc] of [
  ['markNotificationRead',{notification_id:uuid(5)},inboxRoutes,'upt_mark_notification_read'],
  ['acknowledgeBriefing',{id:uuid(5)},['/briefings'],'upt_acknowledge_briefing'],
  ['acknowledgeInstruction',{id:uuid(5)},['/briefings'],'upt_acknowledge_personal_instruction'],
 ]){
  const failed=setup({error:{code:'P0001'}})
  await assert.rejects(actions[operation](form(fields)),{message:'Opslaan mislukt. Controleer je invoer en probeer opnieuw.'})
  assert.deepEqual(failed.map(([name])=>name),[rpc])
  assert.deepEqual(state.effects,[])
  const confirmed=setup()
  await actions[operation](form(fields))
  assert.deepEqual(confirmed.map(([name])=>name),[rpc])
  assert.deepEqual(state.effects,revalidated)
 }
})

test('Original workplace setup validates unfinished shifts, then saves a deliberate inactive workplace without resetting its dates',async()=>{
 for(const patch of [
  {default_shift_start:''},{default_shift_end:''},{sort_order:'-1'},
  {minimum_staff:'1.5'},{maximum_staff:'10001'},
 ]){
  setup({role:'admin',from:assertNoWrite})
  assert.deepEqual(await actions.addWorkplace(form({...workplaceForm,...patch})),{code:'workplace_edit_invalid'})
  assert.deepEqual(await actions.updateWorkplace(form({...workplaceForm,...patch})),{code:'workplace_edit_invalid'})
  assert.deepEqual(state.effects,[])
 }
 setup({role:'admin',from:assertNoWrite})
 assert.deepEqual(await actions.addWorkplace(form({...workplaceForm,default_shift_end:start})),{code:'workplace_edit_dates'})
 assert.deepEqual(await actions.updateWorkplace(form({...workplaceForm,default_shift_end:start})),{code:'workplace_edit_dates'})
 assert.deepEqual(await actions.updateWorkplace(form({...workplaceForm,maximum_staff:'1'})),{code:'workplace_edit_capacity'})
 const writes=[]
 setup({role:'admin',from:updateDb('workplaces',base.workplace_id,{id:base.workplace_id},writes)})
 assert.deepEqual(await actions.updateWorkplace(form({...workplaceForm,sort_order:'',description:' Event notes ',is_active:'',
  maximum_staff:'',minimum_staff:'',target_staff:''})),{saved:true})
 assert.deepEqual(writes.find(([name])=>name==='update')?.[1],{
  name:'Entrance',description:'Event notes',sort_order:0,default_shift_start:start,default_shift_end:end,
  minimum_staff:0,target_staff:0,maximum_staff:null,is_active:false,
 })
 assert.deepEqual(state.effects,['/workplaces','/shifts'])
})

test('Next roster forms reject ambiguous ordinary inputs before saving any shift or availability',async()=>{
 const availability={event_id:base.event_id,response:'can',setup_available:'yes',breakdown_available:'no',reason:'Transport'}
 for(const [name,role,fields,key,extra] of [
  ['createShift','admin',rosterForm,'workplace_id',uuid(24)],
  ['createShift','admin',rosterForm,'start',end],
  ['updateShift','admin',rosterForm,'overlap_allowed',new File(['Fixture'],'notes.txt')],
  ['declineShift','staff',rosterForm,'reason','Different proposal'],
  ['setEventAvailability','staff',availability,'response','cannot'],
  ['setEventAvailability','staff',availability,'breakdown_available','yes'],
 ]){
  const payload=form(fields)
  if(extra instanceof File)payload.set(key,extra)
  else payload.append(key,extra)
  const calls=setup({role})
  await assert.rejects(actions[name](payload),/Controleer de ingevulde roostervelden/,name)
  assert.deepEqual(calls,[],name)
  assert.deepEqual(state.effects,[],name)
 }
})

test('Original shift-request decisions refresh the correct views only after the exact changed assignment is observed',async()=>{
 const reason='No second closing shift available'
 const actor=uuid(3),other=uuid(81)
 const seen={id:requestId}
 for(const [name,method,fields,observed,status] of [
  ['replacement accepted while admin review pending','respondShiftChange',{response:'accepted'},{...seen,status:'pending',replacement_response:'accepted',replacement_user_id:actor},true],
  ['replacement accepted and immediately approved','respondShiftChange',{response:'accepted'},{...seen,status:'approved',replacement_response:'accepted',replacement_user_id:actor},true],
  ['accepted alternate belongs to another colleague','respondShiftChange',{response:'accepted'},{...seen,status:'approved',replacement_response:'accepted',replacement_user_id:other},false],
  ['request was approved but replacement did not accept','respondShiftChange',{response:'accepted'},{...seen,status:'approved',replacement_response:'declined',replacement_user_id:actor},false],
  ['assignment acceptance never happened','respondShiftChange',{response:'accepted'},{...seen,status:'rejected',replacement_response:'accepted',replacement_user_id:actor},false],
  ['known decline was confirmed','respondShiftChange',{response:'declined'},{...seen,status:'rejected',replacement_response:'declined',replacement_user_id:actor},true],
  ['pending after decline is not confirmed','respondShiftChange',{response:'declined'},{...seen,status:'pending',replacement_response:'declined',replacement_user_id:actor},false],
  ['another colleague declining is not our decision','respondShiftChange',{response:'declined'},{...seen,status:'rejected',replacement_response:'declined',replacement_user_id:other},false],
  ['a different request is rejected','respondShiftChange',{response:'declined'},{id:other,status:'rejected',replacement_response:'declined',replacement_user_id:actor},false],
  ['nothing returned after write','respondShiftChange',{response:'accepted'},null,false],
  ['requester cancelled own request','cancelShiftChange',{},{...seen,status:'cancelled',requester_id:actor},true],
  ['another request was cancelled','cancelShiftChange',{},{id:other,status:'cancelled',requester_id:actor},false],
  ['cancellation belongs to another person','cancelShiftChange',{},{...seen,status:'cancelled',requester_id:other},false],
  ['still pending after attempted cancellation','cancelShiftChange',{},{...seen,status:'pending',requester_id:actor},false],
  ['store explicitly approved decision without rejection reason','decideShiftChange',{decision:'approved',reason:''},{...seen,status:'approved'},true],
  ['approval edited independently before first save','decideShiftChange',{decision:'approved',reason:''},{...seen,status:'rejected',decision_reason:reason},false],
  ['same exact reason on rejection','decideShiftChange',{decision:'rejected',reason:' '+reason+' '},{...seen,status:'rejected',decision_reason:reason},true],
  ['someone else supplied a different rejection reason','decideShiftChange',{decision:'rejected',reason},{...seen,status:'rejected',decision_reason:'Other corrections'},false],
  ['blank audit note cannot verify the submitted reason','decideShiftChange',{decision:'rejected',reason},{...seen,status:'rejected',decision_reason:null},false],
 ]){
  for(const error of [null,{code:'PGRST000'}]){
   const admin=method==='decideShiftChange'
   const calls=setup({role:admin?'admin':'staff',shiftReceipt:observed?[observed]:[],error})
   const result=actions[method](form({...rosterForm,...fields}))
   if(status)await result
   else await assert.rejects(result,{cause:'shift_request_unconfirmed'},name)
   const command=method==='respondShiftChange'?['upt_respond_shift_change',{p_request:requestId,p_response:fields.response}]
    :method==='cancelShiftChange'?['upt_cancel_shift_change',{p_request:requestId}]
     :['upt_decide_shift_change',{p_request:requestId,p_decision:fields.decision,...fields.reason?{p_reason:fields.reason.trim()}: {}}]
   assert.deepEqual(calls,[command,['upt_shift_change_requests',undefined]],name)
   assert.deepEqual(state.effects,status?(admin?notifiedRoutes:requestRoutes):[],name)
  }
 }
})
