import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'
import {renderToStaticMarkup} from 'react-dom/server'

const file=new URL('../app/(app)/operations/operations-workspace.tsx',import.meta.url).href
const slot=Symbol.for('upt.operations.observed.fixture')
const state='globalThis[Symbol.for("upt.operations.observed.fixture")]'
const fixtures={
 'next/navigation':'export const redirect=path=>{throw Error("REDIRECT:"+path)}',
 'next/link':'import {createElement} from '+JSON.stringify(import.meta.resolve('react'))+';export default props=>createElement("a",props)',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>'+state+'.actor',
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+state+'.db',
 '@/lib/server-locale':'export const requestUiLocale=async()=>'+state+'.locale',
 '@/components/responsible/shift-handover-panel':'export const ShiftHandoverPanel=props=>{'+state+'.handover=props;return null}',
 './operations-client':'export default props=>{'+state+'.operational=props;return null}',
}
const hook=registerHooks({
 resolve(id,context,next){
  if(context.parentURL===file&&Object.hasOwn(fixtures,id))return {url:'data:text/javascript,'+encodeURIComponent(fixtures[id]),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
  return next(id,context)
 },
 load(url,context,next){
  if(url!==file)return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:{
   jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
  }}).outputText}
 },
})
const {OperationsWorkspace}=await import(file).finally(()=>hook.deregister())

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,event,workplace,shift]=[1,2,3,4].map(id)
const acknowledged=data=>({data,error:null,count:Array.isArray(data)?data.length:null})
const liveShift=(n,eventId=event)=>({session_id:id(n),event_id:eventId,user_id:id(n+100),workplace_id:workplace,workplace_name:'Merch',shift_id:shift,started_at:'2030-01-04T20:01:00Z'})
const ops={events:[{id:event,name:'Event fixture'}],shifts:[{id:shift,event_id:event,user_id:actor,workplace_id:workplace,status:'scheduled'}],
 'responsible_assignments:event_id':[{event_id:event}],'responsible_assignments:event_id,workplace_id':[{event_id:event,workplace_id:workplace}],
 work_sessions:null,workplaces:[{id:workplace,event_id:event,name:'Merch'}],break_sessions:null,
 check_ins:[],check_outs:[],upt_driver_dashboard:[],upt_operational_alerts:[],upt_manager_live_sessions:[],
 upt_responsible_crew_directory:[],upt_shift_handovers:[],upt_shift_handover_inventory_snapshots:[],upt_handover_candidates:[],
}
async function render(overrides={},role='responsible_lead',locale='en',options={}){
 const ctx={actor:role===null?null:{id:actor,role,isEditMode:options.isEditMode},locale,reads:[],scopes:[],operational:null,handover:null}
 const responses={...Object.fromEntries(Object.entries(ops).map(([name,value])=>[name,acknowledged(value)])),...overrides}
 const session=responses.work_sessions?.data
 const originalShift=responses.shifts?.data?.find?.(row=>row.id===session?.shift_id)??responses['shifts:exact']?.data
 if(!Object.hasOwn(overrides,'upt_current_work_context'))responses.upt_current_work_context=acknowledged(session&&originalShift?[{
  session_id:session.id,event_id:session.event_id,workplace_id:originalShift.workplace_id,
 }]:[])

 ctx.db={from(table){
  let from,to,fields,sessionIds,liveBreaks=false,exactShift=false,exactTask=false,endedRide=false,pending=false
  const settle=(from,to)=>{
   const key=pending&&Object.hasOwn(responses,table+':pending')?table+':pending':table==='responsible_assignments'?table+':'+fields:table==='break_sessions'&&liveBreaks?'live_breaks':
    table==='shifts'&&exactShift?'shifts:exact':table==='task_assignments'&&exactTask?'task_assignments:exact':
    table==='driver_sessions'&&endedRide?'driver_sessions:ended':table
   assert.ok(Object.hasOwn(responses,key),key)
   ctx.reads.push(key)
   const reply=responses[key]
   return Promise.resolve(typeof reply==='function'?reply(from,to,sessionIds):reply)
  }
  const q={select(value){fields=value;return q},eq(column,value){ctx.scopes.push([table,column,value]);if(column==='status'&&value==='pending')pending=true;if(column==='id')exactShift=true;if(column==='task_id')exactTask=true;return q},not(column){if(column==='ended_at')endedRide=true;return q},neq(){return q},lte(){return q},gte(){return q},order(){return q},
   is(column,value){ctx.scopes.push([table,column,value]);return q},in(column,values){ctx.scopes.push([table,column,values]);if(column==='work_session_id'){liveBreaks=true;sessionIds=values};return q},or(){return q},limit(){return q},retry(value){assert.equal(value,false);return q},
   abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
   maybeSingle:()=>settle(),range(start,end){from=start;to=end;return q},then(resolve,reject){return settle(from,to).then(resolve,reject)},
  }
  return q
 },rpc(name,args){
  const id=name==='upt_driver_dashboard'?args?.p_event:args?.p_workplace
  const scoped=Object.hasOwn(responses,name+':'+id)?name+':'+id:name
  return this.from(scoped)
 }}
 globalThis[slot]=ctx
 try{
  ctx.html=renderToStaticMarkup(await OperationsWorkspace({searchParams:options.noSearch?undefined:Promise.resolve({event,workplace,...options.params}),workspace:options.workspace}))
  return ctx
 }finally{delete globalThis[slot]}
}

test('Original work and handover controls wait for explicit acknowledgement of the current event, shift and workplace',async()=>{
 for(const [table,part] of [
  ['events','operations'],['shifts','operations'],['responsible_assignments:event_id','scope'],
  ['workplaces','operations'],['check_ins','operations'],
  ['responsible_assignments:event_id,workplace_id','scope'],
 ])for(const error of [undefined,false,0,'']){
  const activeForPause=table==='break_sessions'?{work_sessions:acknowledged({id:sessionId,event_id:event,user_id:actor,shift_id:shift,started_at:mark,ended_at:null})}:{}
  const f=await render({...activeForPause,[table]:{data:ops[table],error}})
  assert.match(f.html,new RegExp('data-operations-read-retry="'+part+'"'),table)
  assert.match(f.html,/href=""/,table)
  assert.equal(f.operational,null,table)
  assert.ok(!f.reads.includes('upt_shift_handovers'),table)
 }
 const confirmed=await render()
 assert.doesNotMatch(confirmed.html,/data-operations-read-retry=/)
 assert.equal(confirmed.operational.shifts[0].id,shift)
 assert.equal(confirmed.operational.workplaces[0].id,workplace)
 assert.ok(confirmed.reads.includes('upt_shift_handovers'))
})

test('an unacknowledged empty selection never redirects from Operations, while confirmed absence still does',async()=>{
 for(const role of ['staff','responsible_lead']){
  const uncertain=await render({events:{data:[]}},role)
  assert.match(uncertain.html,/data-operations-read-retry="operations"/)
  assert.deepEqual(uncertain.reads.sort(),['events','work_sessions'])
  await assert.rejects(render({events:acknowledged([])},role),/REDIRECT:\/events/)
 }
})

test('Original Operations keeps the active-session controls hidden when the check-out queue could not be confirmed',async()=>{
 const active={id:id(5),user_id:actor,event_id:event,shift_id:shift,started_at:'2030-01-04T20:01:00Z',ended_at:null}
 for(const error of [undefined,false,0,'']){
  const f=await render({work_sessions:acknowledged(active),check_outs:{data:[],error}},'staff')
  assert.match(f.html,/data-operations-read-retry="operations"/)
  assert.equal(f.operational,null)
  assert.ok(f.reads.includes('check_outs'))
 }
 const fresh=await render({work_sessions:acknowledged(active),upt_work_session_time_summary:acknowledged([])},'staff')
 assert.doesNotMatch(fresh.html,/data-operations-read-retry=/)
 assert.deepEqual(fresh.operational.activeSession,active)
 assert.equal(fresh.operational.personalWork,true)
})

test('Admin Operations distinguishes an unavailable early-start queue, live status, alerts and directory without hiding confirmed siblings',async()=>{
 const good={id:id(6),user_id:id(7),shift_id:shift,work_session_id:id(8),
  status:'pending',adjusted_start:null,reason:'Opened the venue',
  requested_start:'2030-01-04T20:01:00Z',scheduled_start:'2030-01-04T20:01:00.000001Z'}
 const healthy={time_review_requests:acknowledged([good]),upt_visible_operational_profiles:acknowledged([])}
 for(const [table,part,data] of [
  ['time_review_requests','early-reviews',[good]],
  ['upt_manager_live_sessions','manager',[]],
  ['upt_operational_alerts','alerts',[]],
  ['upt_visible_operational_profiles','directory',[]],
 ])for(const error of [undefined,false,0,'']){
  const f=await render({...healthy,[table]:{data,error}},'admin')
  assert.match(f.html,new RegExp('data-operations-read-retry="'+part+'"'),table)
  assert.ok(f.operational,table)
  assert.deepEqual(f.operational.timeReviews,table==='time_review_requests'?null:[good],table)
  assert.equal(f.operational.liveSessions===null,table==='upt_manager_live_sessions',table)
  assert.equal(f.operational.crewDirectoryUnavailable,table==='upt_visible_operational_profiles',table)
 }
 const notEarly=await render({...healthy,time_review_requests:acknowledged([{...good,requested_start:good.scheduled_start}])},'admin')
 assert.match(notEarly.html,/data-operations-read-retry="early-reviews"/)
 assert.equal(notEarly.operational.timeReviews,null)
 const fresh=await render(healthy,'admin')
 assert.doesNotMatch(fresh.html,/data-operations-read-retry=/)
 assert.deepEqual(fresh.operational.timeReviews,[good])
 assert.deepEqual(fresh.operational.liveSessions,[])
})


test('Admin keeps verified live shifts while retrying their unconfirmed pause list',async()=>{
 const live=liveShift(6)
 for(const error of [undefined,false,0,'']){
  const f=await render({time_review_requests:acknowledged([]),upt_visible_operational_profiles:acknowledged([]),
   upt_manager_live_sessions:acknowledged([live]),live_breaks:{data:[],error}},'admin')
  assert.match(f.html,/data-operations-read-retry="breaks"/)
  assert.deepEqual(f.operational.liveSessions,[live])
  assert.equal(f.operational.liveBreaks,null)
 }
 const fresh=await render({time_review_requests:acknowledged([]),upt_visible_operational_profiles:acknowledged([]),
  upt_manager_live_sessions:acknowledged([live]),live_breaks:acknowledged([])},'admin')
 assert.doesNotMatch(fresh.html,/data-operations-read-retry=/)
 assert.deepEqual(fresh.operational.liveBreaks,[])
})

const handoverId=id(20),incoming=id(21),otherWorkplace=id(22)
const mark='2030-01-04T20:01:00Z'
const readyHandover={id:handoverId,event_id:event,workplace_id:workplace,outgoing_responsible_id:actor,
 outgoing_name:'Van Dijk',incoming_responsible_id:incoming,incoming_name:'Van Oord',status:'ready',
 open_task_ids:[id(23)],open_incident_ids:[],equipment_notes:null,notes:'Fixture shift notes',
 created_at:mark,updated_at:mark,ready_at:mark,accepted_at:null}
const materials={item_count:2,total_quantity:9,available_quantity:6,issued_quantity:2,damaged_quantity:1,missing_quantity:0,low_stock_count:0,captured_at:mark}
const ticket={handover_id:handoverId,inventory_snapshot:materials}
const eligible={user_id:incoming,full_name:'Van Oord'}
const handoverTable='upt_shift_handovers',materialTable='upt_shift_handover_inventory_snapshots',candidateTable='upt_handover_candidates'
const confirmedHandover={[handoverTable]:acknowledged([readyHandover]),[materialTable]:acknowledged([ticket]),[candidateTable]:acknowledged([eligible])}

test('Original Operations keeps the work view available during incomplete handover, candidate or inventory snapshot reads',async()=>{
 for(const [table,part,rows] of [
  [handoverTable,'handover',[readyHandover]],
  [materialTable,'handover-materials',[ticket]],
  [candidateTable,'handover-candidates',[eligible]],
 ])for(const error of [undefined,false,0,'']){
  const f=await render({...confirmedHandover,[table]:{data:rows,error}})
  assert.match(f.html,new RegExp('data-operations-read-retry="'+part+'"'),table)
  assert.match(f.html,/href=""/,table)
  assert.ok(f.operational,table)
  if(table===handoverTable){assert.equal(f.handover,null);continue}
  assert.equal(f.handover.handovers[0].notes,'Fixture shift notes')
  assert.deepEqual(f.handover.handovers[0].inventorySnapshot,table===materialTable?null:materials)
  assert.equal(f.handover.candidates.length,table===candidateTable?0:1)
 }
 const confirmed=await render(confirmedHandover)
 assert.doesNotMatch(confirmed.html,/data-operations-read-retry=/)
 assert.equal(confirmed.handover.candidates[0].userId,incoming)
 assert.equal(confirmed.handover.handovers[0].status,'ready')
 assert.deepEqual(confirmed.handover.handovers[0].inventorySnapshot,materials)
 const draft={...readyHandover,status:'draft',ready_at:null,incoming_responsible_id:null,incoming_name:null}
 const prior=await render({[handoverTable]:acknowledged([draft]),[materialTable]:acknowledged([{handover_id:handoverId,inventory_snapshot:{}}])})
 assert.doesNotMatch(prior.html,/data-operations-read-retry=/)
 assert.equal(prior.handover.handovers[0].status,'draft')
})

test('malformed handover details cannot crash Operations or become blank drafts, empty materials or fake candidates',async()=>{
 const checks=[
  [handoverTable,'handover',[[null],[readyHandover,readyHandover],[{...readyHandover,status:'unknown'}],
   [{...readyHandover,open_task_ids:'missing'}],[{...readyHandover,ready_at:'not a date'}],
   [{...readyHandover,ready_at:null}],[{...readyHandover,status:'accepted',accepted_at:null}],
   [{...readyHandover,event_id:''}],[{...readyHandover,workplace_id:null}],[{...readyHandover,outgoing_responsible_id:' '}],
   [{...readyHandover,incoming_responsible_id:[] }],[{...readyHandover,notes:{}}],
   [{...readyHandover,open_task_ids:[null]}],[{...readyHandover,open_incident_ids:[5]}],
   [{...readyHandover,created_at:'unknown'}],[{...readyHandover,updated_at:null}],[{...readyHandover,accepted_at:'not a date'}]]],
  [materialTable,'handover-materials',[[null],[ticket,ticket],[{...ticket,inventory_snapshot:[]}],
   [{...ticket,inventory_snapshot:{...materials,item_count:-1}}],[{...ticket,inventory_snapshot:{...materials,captured_at:'unknown'}}],
   [{...ticket,inventory_snapshot:{...materials,issued_quantity:'2'}}],[{...ticket,inventory_snapshot:{...materials,issued_quantity:2.5}}],
   [{...ticket,inventory_snapshot:null}]]],
  [candidateTable,'handover-candidates',[[null],[eligible,eligible],[{user_id:'',full_name:'Unidentified'}],
   [{user_id:actor,full_name:'Current lead'}],[{...eligible,full_name:{name:'Malformed'}}]]],
 ]
 for(const [table,part,variants] of checks)for(const rows of variants){
  const f=await render({...confirmedHandover,[table]:acknowledged(rows)})
  assert.match(f.html,new RegExp('data-operations-read-retry="'+part+'"'),table)
  assert.ok(f.operational,table)
 }
})

test('an uncertain candidate list disables only its workplace and verified candidate lists at the other workplace stay available',async()=>{
 const f=await render({
  ...confirmedHandover,
  'responsible_assignments:event_id,workplace_id':acknowledged([...ops['responsible_assignments:event_id,workplace_id'],{event_id:event,workplace_id:otherWorkplace}]),
  workplaces:acknowledged([...ops.workplaces,{id:otherWorkplace,event_id:event,name:'Tokens'}]),
  [candidateTable+':'+workplace]:{data:[eligible]},
  [candidateTable+':'+otherWorkplace]:acknowledged([{...eligible,full_name:null}]),
 })
 assert.match(f.html,/data-operations-read-retry="handover-candidates"/)
 assert.equal(f.handover.scopes[0].candidatesUnavailable,true)
 assert.notEqual(f.handover.scopes[1].candidatesUnavailable,true)
 assert.deepEqual(f.handover.candidates,[{userId:incoming,eventId:event,workplaceId:otherWorkplace,fullName:'Verantwoordelijke'}])
 assert.equal(f.handover.handovers[0].id,handoverId)
})

test('an accepted historical handover remains visible when its former recipient was removed',async()=>{
 const accepted={...readyHandover,status:'accepted',incoming_responsible_id:null,incoming_name:null,accepted_at:mark}
 const f=await render({...confirmedHandover,[handoverTable]:acknowledged([accepted])})
 assert.doesNotMatch(f.html,/data-operations-read-retry=/)
 assert.equal(f.handover.handovers[0].status,'accepted')
 assert.equal(f.handover.handovers[0].incomingResponsibleId,null)
 assert.deepEqual(f.handover.handovers[0].inventorySnapshot,materials)
})

const [driveId,taskId,sessionId]=[31,32,33].map(id)
const driverSession={id:sessionId,event_id:event,user_id:actor,shift_id:shift,started_at:mark,ended_at:null}
const rideRow={id:driveId,task_id:taskId,user_id:actor,event_id:event,work_session_id:sessionId,started_at:mark,ended_at:null}
const taskRow={task_id:taskId,status:'returning',direction:'pickup',passenger_name:'Fixture rider',address:'Fixture street',scheduled_at:mark}
const driverReads={
 work_sessions:acknowledged(driverSession),workplaces:acknowledged([{id:workplace,event_id:event,name:'Driver'}]),
 driver_sessions:acknowledged(rideRow),task_assignments:acknowledged([{task_id:taskId}]),
 driver_task_details:acknowledged([taskRow]),upt_work_session_time_summary:acknowledged([]),upt_driver_time_summary:acknowledged([]),
}

test('Original Driver requires acknowledged active ride, assignment and trip details before offering confirmed controls',async()=>{
 for(const error of [undefined,false,0,'']){
  const ride=await render({...driverReads,driver_sessions:{data:rideRow,error}},'staff')
  assert.match(ride.html,/data-operations-read-retry="driver-trip"/)
  assert.equal(ride.operational.activeDriverSession,null)
  assert.equal(ride.operational.driverLoadFailed,true)

  const tasks=await render({...driverReads,driver_task_details:{data:[taskRow],error}},'staff')
  assert.match(tasks.html,/data-operations-read-retry="driver-trip"/)
  assert.deepEqual(tasks.operational.driverTasks,[])
  assert.deepEqual(tasks.operational.activeDriverSession,rideRow)

  const uncertain=await render({...driverReads,task_assignments:{data:[{task_id:taskId}],error},
   'task_assignments:exact':{data:{task_id:taskId},error}},'staff')
  assert.match(uncertain.html,/data-operations-read-retry="driver-trip"/)
  assert.ok(uncertain.reads.includes('task_assignments:exact'))
  assert.ok(!uncertain.reads.includes('driver_task_details'))
  assert.equal(uncertain.operational.driverLoadFailed,true)

  const recovered=await render({...driverReads,task_assignments:{data:null,error},
   'task_assignments:exact':acknowledged({task_id:taskId})},'staff')
  assert.match(recovered.html,/data-operations-read-retry="driver-trip"/)
  assert.equal(recovered.operational.driverLoadFailed,false)
  assert.deepEqual(recovered.operational.driverTasks,[taskRow])
 }
 const full=await render(driverReads,'staff')
 assert.doesNotMatch(full.html,/data-operations-read-retry=/)
 assert.equal(full.operational.driverLoadFailed,false)
 assert.deepEqual(full.operational.activeDriverSession,rideRow)
 assert.deepEqual(full.operational.driverTasks,[taskRow])
})

test('Original Driver recovery uses only valid, matching finished rides and no longer treats a missing selected shift as generic work',async()=>{
 const ended={...rideRow,ended_at:'2030-01-04T20:01:01Z'}
 const noOpen={...driverReads,driver_sessions:acknowledged(null)}
 for(const result of [
  {data:[ended]},acknowledged([null]),acknowledged([{...ended,user_id:id(90)}]),
  acknowledged([{...ended,task_id:id(90)}]),acknowledged([{...ended,ended_at:null}]),
  acknowledged([{...ended,ended_at:'2030-01-04T20:00:59Z'}]),acknowledged([ended,ended]),
 ]){
  const f=await render({...noOpen,'driver_sessions:ended':result},'staff')
  assert.match(f.html,/data-operations-read-retry="driver-trip"/)
  assert.deepEqual(f.operational.endedDriverRides,[])
  assert.deepEqual(f.operational.driverTasks,[taskRow])
 }
 const known=await render({...noOpen,'driver_sessions:ended':acknowledged([ended])},'staff')
 assert.doesNotMatch(known.html,/data-operations-read-retry=/)
 assert.equal(known.operational.activeDriverSession,null)
 assert.deepEqual(known.operational.endedDriverRides,[ended])
 const lookup={...driverReads,shifts:acknowledged([])}
 for(const receipt of [acknowledged(null),acknowledged({...ops.shifts[0],workplace_id:''}),{data:ops.shifts[0]}]){
  const missing=await render({...lookup,'shifts:exact':receipt},'staff')
  assert.match(missing.html,/data-operations-read-retry="driver-shift"/)
  assert.equal(missing.operational,null)
  assert.ok(!missing.reads.includes('driver_sessions'))
 }
 const resolved=await render({...lookup,'shifts:exact':acknowledged(ops.shifts[0])},'staff')
 assert.deepEqual(resolved.operational.activeDriverSession,rideRow)
})

test('Original Driver does not pass contradictory trip rows into active controls, and an exact task selection can be recovered',async()=>{
 for(const data of [
  [null],[taskRow,taskRow],[{...taskRow,task_id:id(90)}],[{...taskRow,status:'unknown'}],
 ]){
  const corrupt=await render({...driverReads,driver_task_details:acknowledged(data)},'staff')
  assert.match(corrupt.html,/data-operations-read-retry="driver-trip"/)
  assert.deepEqual(corrupt.operational.activeDriverSession,rideRow)
  assert.deepEqual(corrupt.operational.driverTasks,[])
 }
 for(const data of [[],{...rideRow,id:''},{...rideRow,task_id:null},{...rideRow,work_session_id:id(90)},
   {...rideRow,event_id:id(90)},{...rideRow,started_at:'unknown'},{...rideRow,ended_at:mark}]){
  const corrupt=await render({...driverReads,driver_sessions:acknowledged(data)},'staff')
  assert.match(corrupt.html,/data-operations-read-retry="driver-trip"/)
  assert.equal(corrupt.operational.activeDriverSession,null)
 }
 for(const data of [[null],[{task_id:''}],[{task_id:taskId},{task_id:taskId}]]){
  const recovered=await render({...driverReads,task_assignments:acknowledged(data),
   'task_assignments:exact':acknowledged({task_id:taskId})},'staff')
  assert.match(recovered.html,/data-operations-read-retry="driver-trip"/)
  assert.equal(recovered.operational.driverLoadFailed,false)
  assert.deepEqual(recovered.operational.driverTasks,[taskRow])
 }
})


test('Original Operations keeps unauthenticated and non-admin navigation within the selected workspace',async()=>{
 await assert.rejects(render({},null,'en',{workspace:'administration'}),/REDIRECT:\/login\/administration$/)
 await assert.rejects(render({},null),/REDIRECT:\/login$/)
 await assert.rejects(render({},'staff','en',{workspace:'administration'}),/REDIRECT:\/portals\/administration\/modules\/logistics$/)
})

test('verified empty Administration Operations has localized guidance without loading overview modules',async()=>{
 for(const [locale,expect] of Object.entries({nl:'geen actieve evenement',fr:'Aucun service',en:'no active event',de:'keine Veranstaltungs'})){
  const f=await render({events:acknowledged([])},'admin',locale,{workspace:'administration',noSearch:true})
  assert.match(f.html,/role="status"/)
  assert.ok(f.html.includes(expect),locale)
  assert.deepEqual(f.reads,['events'])
  assert.equal(f.operational,null)
 }
})

test('Administration Operations keeps event-specific filters, controls and navigation in the Administration workspace',async()=>{
 const alternate=id(63)
 const data={events:acknowledged([{id:event,name:'Event fixture'},{id:alternate,name:'Second event'}]),time_review_requests:acknowledged([]),upt_visible_operational_profiles:acknowledged([])}
 for(const [chosen,expected] of [[event,[event]],[alternate,[alternate]],[id(64),[event,alternate]],[undefined,[event,alternate]]]){
  const f=await render(data,'admin','en',{workspace:'administration',params:{event:chosen,user:actor,focus:'checklist-overdue'}})
  assert.deepEqual(f.operational.events.map(row=>row.id),expected)
  const eventFilters=f.scopes.filter(([table,column])=>['workplaces','check_ins','check_outs'].includes(table)&&column==='event_id')
  assert.ok(eventFilters.length>=3)
  for(const [,,ids] of eventFilters)assert.deepEqual(ids,expected)
  assert.equal(f.operational.focusUserId,actor)
  assert.equal(f.operational.focusKind,'checklist-overdue')
  assert.equal(f.operational.personalWork,false)
  assert.equal(f.operational.workspace,'administration')
  for(const href of f.html.matchAll(/href="([^"]+)"/g))assert.match(href[1],/^\/portals\/administration\//)
  assert.match(f.html,/href="\/portals\/administration\/timesheets\?mode=corrections"/)
 }
})

test('an unrelated past personal shift cannot block the active event overview for an administrator',async()=>{
 const past={id:id(70),user_id:actor,event_id:id(71),shift_id:id(72),started_at:mark,ended_at:null}
 const f=await render({
  work_sessions:acknowledged(past),'shifts:exact':{data:null,error:{message:'unavailable'}},
  time_review_requests:acknowledged([]),upt_visible_operational_profiles:acknowledged([]),
 },'admin','en',{workspace:'administration'})
 assert.doesNotMatch(f.html,/data-operations-read-retry=/)
 assert.equal(f.operational.personalWork,false)
 assert.equal(f.operational.activeSession,null)
 assert.deepEqual(f.operational.events.map(row=>row.id),[event])
 assert.ok(!f.reads.includes('shifts:exact'))
 assert.ok(!f.reads.includes('work_sessions'))
})

test('Original Operations does not show unverified or malformed work/driver totals and keeps the active controls available',async()=>{
 const work={work_session_id:sessionId,active_break:false,break_allowance_seconds:3600,break_balance_seconds:3600,
  break_seconds:0,excess_break_seconds:0,gross_seconds:420,net_payable_seconds:420,regular_break_seconds:0}
 const drive={event_seconds:210,driving_seconds:420,total_km:2.5}
 const known={...driverReads,upt_work_session_time_summary:acknowledged([work]),upt_driver_time_summary:acknowledged([drive])}
 for(const [key,valid,invalid] of [
  ['upt_work_session_time_summary',work,[{...work,work_session_id:id(90)},{...work,gross_seconds:'420'},{...work,break_seconds:-1}]],
  ['upt_driver_time_summary',drive,[{...drive,total_km:Infinity},{...drive,driving_seconds:-60},{...drive,driving_seconds:2.5}]],
 ])for(const receipt of [{data:[valid]}, {data:[valid],error:false},acknowledged([null]),
  acknowledged([valid,valid]),...invalid.map(row=>acknowledged([row]))]){
  const f=await render({...known,[key]:receipt},'staff')
  assert.match(f.html,/data-operations-read-retry="time-summary"/,key)
  assert.equal(f.operational.summary,key==='upt_work_session_time_summary'?null:work)
  assert.equal(f.operational.driverSummary,key==='upt_driver_time_summary'?null:drive)
  assert.deepEqual(f.operational.activeSession,driverSession)
  assert.deepEqual(f.operational.activeDriverSession,rideRow)
  assert.equal(f.operational.driverLoadFailed,false)
 }
 const fresh=await render(known,'staff')
 assert.doesNotMatch(fresh.html,/data-operations-read-retry=/)
 assert.equal(fresh.operational.summary,work)
 assert.equal(fresh.operational.driverSummary,drive)
})

test('Original Backstage keeps confirmed driver cards on screen when another event returns incomplete or invalid data',async()=>{
 const alternate=id(85)
 const card={user_id:id(86),driver_name:'Fixture driver',trip_status:'planned',passenger_name:null,address:null,
  eta_at:null,started_at:null,driving:false,total_km:0}
 const other={...card,user_id:id(87),driver_name:'Second fixture driver',eta_at:'2030-01-04T20:01:00+00:00',
  started_at:'2030-01-04T20:00:00+00:00',driving:true}
 const options={workspace:'administration',params:{event:undefined}}
 const first='upt_driver_dashboard:'+event,second='upt_driver_dashboard:'+alternate
 const reads={events:acknowledged([{id:event,name:'Event fixture'},{id:alternate,name:'Second event'}]),
  time_review_requests:acknowledged([]),upt_visible_operational_profiles:acknowledged([]),[second]:acknowledged([other])}
 for(const receipt of [{data:[card]}, {data:[card],error:false},{data:[card],error:{message:'unavailable'}},
  {data:null,error:null},acknowledged([card,null]),acknowledged([{...card,user_id:'  '}]),
  acknowledged([{...card,driving:'false'}]),acknowledged([{...card,driver_name:7}]),
  acknowledged([{...card,passenger_name:{}}]),acknowledged([{...card,address:['Fixture']}]),
  acknowledged([{...card,eta_at:'2030-02-30T09:30:00Z'}])]){
  const f=await render({...reads,[first]:receipt},'admin','en',options)
  assert.match(f.html,/data-operations-read-retry="driver-dashboard"/)
  assert.match(f.html,/displayed trip details are still available/)
  assert.deepEqual(f.operational.driverDashboard,[other])
  assert.ok(f.reads.includes(first)&&f.reads.includes(second))
 }
 for(const [role,workspace] of [['admin','administration'],['responsible_lead','crew']]){
  const f=await render({...reads,[first]:acknowledged([card])},role,'en',{workspace,params:{event}})
  assert.doesNotMatch(f.html,/data-operations-read-retry="driver-dashboard"/)
  assert.deepEqual(f.operational.driverDashboard,[card])
  assert.ok(!f.reads.includes(second))
 }
 const knownEmpty=await render({...reads,[first]:acknowledged([])},'admin','en',{workspace:'administration',params:{event}})
 assert.doesNotMatch(knownEmpty.html,/data-operations-read-retry="driver-dashboard"/)
 assert.deepEqual(knownEmpty.operational.driverDashboard,[])
})

test('Original shift review shows the confirmed first 400 departures and the queue-limit warning in four languages',async()=>{
 const rows=Array.from({length:401},(_,index)=>({id:id(250+index),event_id:event,user_id:id(90),workplace_id:workplace,status:'pending',reviewer_kind:null}))
 for(const [locale,notice] of [
  ['nl','Niet alle aanvragen staan op dit scherm.'],
  ['fr','Toutes les demandes ne sont pas affichées.'],
  ['en','Not all requests are shown.'],
  ['de','Nicht alle Anfragen werden angezeigt.'],
 ]){
  const ranges=[]
  const f=await render({'check_outs:pending':(from,to)=>{
   ranges.push([from,to]);return acknowledged(rows.slice(from,to+1))
  }},'responsible_lead',locale)
  assert.deepEqual(ranges,[[0,99],[100,199],[200,299],[300,400]])
  assert.match(f.html,/data-operations-read-retry="review-limit"/)
  assert.ok(f.html.includes(notice),locale)
  assert.deepEqual(f.operational.checkouts,rows.slice(0,400))
  assert.doesNotMatch(f.html,/data-operations-read-retry="pending-approvals"/)
 }
})

test('Original shift review distinguishes an unavailable departures page from an empty queue and can recover',async()=>{
 const row={id:id(92),event_id:event,user_id:id(90),workplace_id:workplace,status:'pending',reviewer_kind:null}
 const failure=await render({'check_ins:pending':acknowledged([row]),'check_outs:pending':{data:null,error:{message:'unavailable'}}})
 assert.match(failure.html,/data-operations-read-retry="pending-approvals"/)
 assert.doesNotMatch(failure.html,/data-operations-read-retry="review-limit"/)
 assert.deepEqual(failure.operational.checkins,[])
 assert.deepEqual(failure.operational.checkouts,[])
 const recovered=await render({'check_ins:pending':acknowledged([row]),'check_outs:pending':acknowledged([])})
 assert.doesNotMatch(recovered.html,/data-operations-read-retry="pending-approvals"/)
 assert.deepEqual(recovered.operational.checkins,[row])
 assert.deepEqual(recovered.operational.checkouts,[])
})

test('Original Operations uses only the confirmed current workplace for moves and retries without hiding work',async()=>{
 const active={id:id(61),user_id:actor,event_id:event,shift_id:shift,started_at:'2030-01-04T20:01:00Z',ended_at:null}
 const newWorkplace=id(62)
 const context={session_id:active.id,event_id:event,workplace_id:newWorkplace}
 const common={work_sessions:acknowledged(active),workplaces:acknowledged([...ops.workplaces,{id:newWorkplace,event_id:event,name:'Fixture destination'}])}
 for(const locale of ['nl','en','fr','de']){
  const current=await render({...common,upt_current_work_context:acknowledged([context])},'staff',locale)
  assert.equal(current.operational.activeWorkplaceId,newWorkplace,locale)
  assert.equal(current.operational.activeSession.id,active.id)
  assert.equal(current.operational.shifts.length,1,'return to the scheduled workplace with a later transition')
  assert.doesNotMatch(current.html,/data-operations-read-retry="workplace-transition"/)
  for(const receipt of [
   {data:[context]},acknowledged([]),acknowledged([context,context]),
   acknowledged([{...context,session_id:id(63)}]),acknowledged([{...context,event_id:id(64)}]),
   acknowledged([{...context,workplace_id:id(65)}]),
  ]){
   const unknown=await render({...common,upt_current_work_context:receipt},'staff',locale)
   assert.match(unknown.html,/data-operations-read-retry="workplace-transition"[^>]*>.*href=""/)
   assert.equal(unknown.operational.activeWorkplaceId,null)
   assert.equal(unknown.operational.activeSession.id,active.id)
  }
 }
 const noWork=await render({},'staff')
 assert.ok(!noWork.reads.includes('upt_current_work_context'))
})

test('live Operations never displays contradictory shift or pause data as confirmed work',async t=>{
 const live=liveShift(6), another=liveShift(7), unrelated=liveShift(8,id(99))
 const pause={id:id(23),work_session_id:live.session_id,user_id:live.user_id,
  started_at:'2030-01-04T20:01:00.000005Z',ended_at:null}
 for(const locale of ['nl','en','fr','de'])await t.test(locale,async()=>{
  const ready={time_review_requests:acknowledged([]),upt_visible_operational_profiles:acknowledged([])}
  const check=(sessions,breaks)=>render({...ready,upt_manager_live_sessions:sessions,live_breaks:breaks},'admin',locale)
  for(const rows of [[null],[live,live],[{...live,started_at:'2030-02-31T12:00:00Z'}],[{...live,user_id:''}]]){
   const f=await check(acknowledged(rows),acknowledged([]))
   assert.match(f.html,/data-operations-read-retry="manager"/)
   assert.equal(f.operational.liveSessions,null)
   assert.ok(!f.reads.includes('live_breaks'))
  }
  for(const breaks of [
   {data:[],count:1,error:null},
   acknowledged([pause,pause]),
   acknowledged([pause,{...pause,id:id(24)}]),
   acknowledged([{...pause,work_session_id:unrelated.session_id}]),
   acknowledged([{...pause,user_id:another.user_id}]),
   acknowledged([{...pause,started_at:'2030-01-04T20:00:59.999999Z'}]),
   acknowledged([{...pause,ended_at:'2030-01-04T20:02:00Z'}]),
  ]){
   const f=await check(acknowledged([live,another,unrelated]),breaks)
   assert.match(f.html,/data-operations-read-retry="breaks"/)
   assert.deepEqual(f.operational.liveSessions,[live,another])
   assert.equal(f.operational.liveBreaks,null)
  }
  const confirmed=await check(acknowledged([live,another,unrelated]),acknowledged([pause]))
  assert.doesNotMatch(confirmed.html,/data-operations-read-retry=/)
  assert.deepEqual(confirmed.operational.liveSessions,[live,another])
  assert.deepEqual(confirmed.operational.liveBreaks,[pause])
  assert.ok(confirmed.scopes.some(([table,column,value])=>table==='break_sessions'&&column==='ended_at'&&value===null))
  const empty=await check(acknowledged([]),null)
  assert.deepEqual(empty.operational.liveSessions,[])
  assert.deepEqual(empty.operational.liveBreaks,[])
  assert.ok(!empty.reads.includes('live_breaks'))
 })
})

test('live Operations pages all 501 sessions and looks up only current pauses in bounded batches',async()=>{
 const live=Array.from({length:501},(_,index)=>liveShift(50+index))
 const pauses=live.map((shift,index)=>({id:id(701+index),work_session_id:shift.session_id,user_id:shift.user_id,
  started_at:'2030-01-04T20:01:00.001234Z',ended_at:null}))
 const bySession=new Map(pauses.map(pause=>[pause.work_session_id,pause]))
 const pages=[],batches=[]
 const f=await render({time_review_requests:acknowledged([]),upt_visible_operational_profiles:acknowledged([]),
  upt_manager_live_sessions:(from,to)=>{pages.push([from,to]);return {data:live.slice(from,to+1),count:501,error:null}},
  live_breaks:(_from,_to,ids)=>{batches.push(ids);return acknowledged(ids.map(id=>bySession.get(id)))},
 },'admin')
 assert.doesNotMatch(f.html,/data-operations-read-retry=/)
 assert.deepEqual(pages,[[0,499],[500,999]])
 assert.deepEqual(batches.map(batch=>batch.length),[100,100,100,100,100,1])
 assert.deepEqual(f.operational.liveSessions,live)
 assert.deepEqual(f.operational.liveBreaks,pauses)
})


test('Original Operations binds an active pause to the exact current session before offering pause controls',async()=>{
 const active={id:id(70),user_id:actor,event_id:event,shift_id:shift,started_at:'2030-01-04T20:01:00.000005Z',ended_at:null}
 const pause={id:id(71),user_id:actor,work_session_id:active.id,started_at:'2030-01-04T21:01:00.000005+01:00',ended_at:null}
 const base={work_sessions:acknowledged(active),upt_work_session_time_summary:acknowledged([])}
 for(const data of [
  {...pause,work_session_id:id(72)},{...pause,user_id:id(73)},{...pause,ended_at:pause.started_at},
  {...pause,started_at:'2030-01-04T20:01:00.000004Z'},{...pause,started_at:'2030-02-31T20:01:00Z'},{...pause,id:''},[],undefined,
 ]){
  const view=await render({...base,break_sessions:acknowledged(data)},'staff')
  assert.match(view.html,/data-operations-read-retry="operations"/)
  assert.equal(view.operational,null)
  assert.ok(view.scopes.some(([table,column,value])=>table==='break_sessions'&&column==='work_session_id'&&value===active.id))
 }
 for(const error of [undefined,false,0,'']){
  const view=await render({...base,break_sessions:{data:pause,error}},'staff')
  assert.match(view.html,/data-operations-read-retry="operations"/)
  assert.equal(view.operational,null)
 }
 for(const value of [pause,null]){
  const view=await render({...base,break_sessions:acknowledged(value)},'staff')
  assert.doesNotMatch(view.html,/data-operations-read-retry="operations"/)
  assert.deepEqual(view.operational.activeBreak,value)
 }
 const inactive=await render({break_sessions:{data:pause,error:{message:'unavailable'}}},'staff')
 assert.doesNotMatch(inactive.html,/data-operations-read-retry="operations"/)
 assert.equal(inactive.operational.activeBreak,null)
 assert.ok(!inactive.reads.includes('break_sessions'))
})

test('Original Operations does not restore the checkout button for incomplete current attendance reads',async()=>{
 const active={id:id(74),user_id:actor,event_id:event,shift_id:shift,started_at:'2030-01-04T20:01:00Z',ended_at:null}
 const base={work_sessions:acknowledged(active),upt_work_session_time_summary:acknowledged([])}
 const own={id:id(75),user_id:actor,event_id:event,workplace_id:workplace,work_session_id:active.id,
  shift_id:shift,requested_at:'2030-01-04T20:02:00Z',status:'pending'}
 for(const row of [null,{...own,user_id:id(76)},{...own,event_id:id(77)},{...own,status:'approved'},
  {...own,id:''},{...own,requested_at:'2030-02-31T20:02:00Z'},{...own,work_session_id:''},{...own,shift_id:{}},
  {...own,workplace_id:0},
 ]){
  const view=await render({...base,check_outs:acknowledged([row])},'staff')
  assert.match(view.html,/data-operations-read-retry="operations"/)
  assert.equal(view.operational,null)
 }
 const duplicate=await render({...base,check_outs:acknowledged([own,own])},'staff')
 assert.match(duplicate.html,/data-operations-read-retry="operations"/)
 for(const rows of [[],[own],[{...own,work_session_id:null,shift_id:null,workplace_id:null}],
  [{...own,id:id(78),work_session_id:id(79)},own],
 ]){
  const view=await render({...base,check_outs:acknowledged(rows)},'staff')
  assert.doesNotMatch(view.html,/data-operations-read-retry="operations"/)
  assert.deepEqual(view.operational.checkouts,rows)
 }
})

test('Original operational directory distinguishes full pages, failed late pages and independent staff controls',async()=>{
 const member=n=>({id:id(n+500),full_name:'Crew '+n,phone_number:null,profile_photo_url:null})
 const members=Array.from({length:501},(_,n)=>member(n))
 for(const [role,table,extra] of [
  ['admin','upt_visible_operational_profiles',{time_review_requests:acknowledged([])}],
  ['responsible_lead','upt_responsible_crew_directory',{}],
 ]){
  const readRanges=[]
  const complete=await render({...extra,[table]:(from,to)=>{
   readRanges.push([from,to]);return {...acknowledged(members.slice(from,to+1)),count:members.length}
  }},role)
  assert.deepEqual(readRanges,[[0,499],[500,999]])
  assert.equal(complete.operational.crewDirectoryUnavailable,false)
  assert.deepEqual(complete.operational.crewDirectory.at(-1),member(500))
  for(const locale of ['nl','fr','en','de']){
   const cases=[
    {...acknowledged([]),count:1},
    {data:[],count:0},
    acknowledged([null]),
    acknowledged([{...member(1),phone_number:42}]),
    (from,to)=>from===0?{...acknowledged(members.slice(from,to+1)),count:501}:acknowledged([]),
   ]
   for(const receipt of cases){
    const fixture=await render({...extra,[table]:receipt},role,locale)
    assert.match(fixture.html,/data-operations-read-retry="directory"/)
    assert.deepEqual(fixture.operational.crewDirectory,[])
    assert.equal(fixture.operational.crewDirectoryUnavailable,true)
    assert.deepEqual(fixture.operational.liveSessions,[])
    assert.equal(fixture.operational.personalWork,role!=='admin')
    assert.equal(fixture.operational.shifts.length,role==='admin'?0:1)
   }
  }
 }
})

test('Original manager overview does not depend on unrelated personal attendance and pause reads',async()=>{
 const interrupted={data:null,error:{message:'fixture cannot read personal history'}}
 const ready={time_review_requests:acknowledged([]),upt_visible_operational_profiles:acknowledged([]),upt_manager_live_sessions:acknowledged([liveShift(12)]),live_breaks:acknowledged([]),'check_ins:pending':acknowledged([]),'check_outs:pending':acknowledged([])}
 for(const workspace of ['crew','administration'])for(const locale of ['nl','en','fr','de']){
  const admin=await render({...ready,shifts:interrupted,break_sessions:interrupted,check_ins:interrupted,check_outs:interrupted},'admin',locale,{workspace})
  assert.ok(admin.operational,workspace+' '+locale)
  assert.equal(admin.operational.personalWork,false)
  assert.equal(admin.operational.activeBreak,null)
  assert.deepEqual(admin.operational.liveSessions,[liveShift(12)])
  assert.doesNotMatch(admin.html,/data-operations-read-retry="operations"/)
  for(const name of ['shifts','break_sessions','check_ins','check_outs'])assert.ok(!admin.reads.includes(name),name)
 }
 const scheduled=await render({break_sessions:interrupted},'staff')
 assert.equal(scheduled.operational.personalWork,true)
 assert.equal(scheduled.operational.activeBreak,null)
 assert.ok(!scheduled.reads.includes('break_sessions'))
 const active={id:sessionId,event_id:event,user_id:actor,shift_id:shift,started_at:mark,ended_at:null}
 const uncertain=await render({work_sessions:acknowledged(active),break_sessions:interrupted},'staff')
 assert.match(uncertain.html,/data-operations-read-retry="operations"/)
 assert.equal(uncertain.operational,null)
 const recovered=await render({work_sessions:acknowledged(active),upt_work_session_time_summary:acknowledged([])},'staff')
 assert.equal(recovered.operational.personalWork,true)
 assert.equal(recovered.operational.activeBreak,null)
 assert.ok(recovered.scopes.some(([table,column,value])=>table==='break_sessions'&&column==='ended_at'&&value===null))
})

test('Original operational alert cards use a verified event sample and retain other manager controls during recovery',async()=>{
 const alternate=id(63)
 const alert={id:'inventory:fixture',kind:'inventory-low',event_id:event,workplace_id:workplace,user_id:null,shift_id:null,
  detected_at:'2034-01-03T19:00:00.000001Z',planned_start:null,planned_end:null,observed_minutes:null,threshold_minutes:null,
  active_staff:null,minimum_staff:null}
 const other={...alert,id:'inventory:other',event_id:alternate}
 const ready={events:acknowledged([{id:event,name:'Event fixture'},{id:alternate,name:'Second event'}]),time_review_requests:acknowledged([]),upt_visible_operational_profiles:acknowledged([])}
 for(const workspace of ['crew','administration'])for(const [locale,warning] of [
  ['nl','Operationele controles konden niet worden geladen. Probeer opnieuw.'],
  ['fr','Impossible de charger les alertes opérationnelles. Réessayez.'],
  ['en','Operational alerts could not be loaded. Try again.'],
  ['de','Operative Warnungen konnten nicht geladen werden. Erneut versuchen.'],
 ]){
  const show=receipt=>render({...ready,upt_operational_alerts:receipt},'admin',locale,{workspace})
  for(const receipt of [
   acknowledged([alert,null]),acknowledged([alert,{...alert,kind:'late-check-in'}]),
   acknowledged([{...alert,detected_at:'2034-02-30T19:00:00Z'}]),
   acknowledged([{...alert,observed_minutes:'4'}]),
   {...acknowledged([alert]),count:2}, {...acknowledged([]),count:null},
  ]){
   const unknown=await show(receipt)
   assert.ok(unknown.html.includes(warning),locale)
   assert.match(unknown.html,/data-operations-read-retry="alerts"/)
   assert.deepEqual(unknown.operational.operationalAlerts,[])
   assert.deepEqual(unknown.operational.liveSessions,[])
   assert.deepEqual(unknown.operational.timeReviews,[])
   assert.ok(unknown.reads.includes('upt_manager_live_sessions'))
  }
  const empty=await show(acknowledged([]))
  assert.doesNotMatch(empty.html,/data-operations-read-retry="alerts"/)
  assert.deepEqual(empty.operational.operationalAlerts,[])
  const recovered=await show(acknowledged([other,alert]))
  assert.doesNotMatch(recovered.html,/data-operations-read-retry="alerts"/)
  assert.deepEqual(recovered.operational.operationalAlerts,[alert])
 }
 const responsible=await render({upt_operational_alerts:acknowledged([alert])},'responsible_lead')
 assert.equal(responsible.operational.manager,true)
 assert.deepEqual(responsible.operational.operationalAlerts,[alert])
 const staff=await render({upt_operational_alerts:{data:null,error:true}},'staff')
 assert.doesNotMatch(staff.html,/data-operations-read-retry="alerts"/)
 assert.ok(!staff.reads.includes('upt_operational_alerts'))
})

test('Original personal pause controls distinguish a confirmed open pause from stale or inconsistent session details',async()=>{
 const active={id:sessionId,event_id:event,user_id:actor,shift_id:shift,started_at:'2034-01-03T19:00:00.000001Z',ended_at:null}
 const paused={id:id(70),user_id:actor,work_session_id:sessionId,started_at:'2034-01-03T20:00:00.000001+01:00',ended_at:null}
 for(const role of ['staff','responsible_lead'])for(const locale of ['nl','en','fr','de']){
  const show=receipt=>render({work_sessions:acknowledged(active),break_sessions:receipt,upt_work_session_time_summary:acknowledged([])},role,locale)
  for(const receipt of [
   {data:null}, acknowledged(undefined), acknowledged({...paused,id:''}),
   acknowledged({...paused,user_id:id(90)}),acknowledged({...paused,work_session_id:id(91)}),
   acknowledged({...paused,started_at:'2034-02-31T19:00:00Z'}),
   acknowledged({...paused,started_at:'2034-01-03T19:00:00.000000Z'}),
   acknowledged({...paused,ended_at:'2034-01-03T19:01:00Z'}),
  ]){
   const unknown=await show(receipt)
   assert.match(unknown.html,/data-operations-read-retry="operations"[^>]*>.*href=""/,role+' '+locale)
   assert.equal(unknown.operational,null)
  }
  const empty=await show(acknowledged(null))
  assert.equal(empty.operational.activeBreak,null)
  assert.doesNotMatch(empty.html,/data-operations-read-retry="operations"/)
  const recovered=await show(acknowledged(paused))
  assert.deepEqual(recovered.operational.activeBreak,paused)
  assert.equal(recovered.operational.activeSession.id,sessionId)
  assert.doesNotMatch(recovered.html,/data-operations-read-retry="operations"/)
  const advance=await show(acknowledged({...paused,started_at:'2034-01-03T19:01:00Z'}))
  assert.equal(advance.operational.activeBreak.started_at,'2034-01-03T19:01:00Z')
 }
})

test('Operations keeps its own retry screen when event or workplace directories contain incomplete rows',async()=>{
 for(const locale of ['nl','en','fr','de']){
  for(const [name,data,part] of [
   ['events',[null],'operations'],
   ['events',[...ops.events,{...ops.events[0],name:'Contradictory duplicate'}],'operations'],
   ['workplaces',[null],'operations'],
   ['responsible_assignments:event_id',[null],'scope'],
   ['responsible_assignments:event_id',[{event_id:id(777)}],'scope'],
   ['responsible_assignments:event_id,workplace_id',[null],'scope'],
   ['responsible_assignments:event_id,workplace_id',[{event_id:event,workplace_id:id(888)}],'scope'],
  ]){
   const f=await render({[name]:acknowledged(data)},'responsible_lead',locale)
   assert.match(f.html,new RegExp('data-operations-read-retry="'+part+'"'),name)
   assert.match(f.html,/href=""/,name)
   assert.equal(f.operational,null,name)
   assert.ok(!f.reads.includes('upt_shift_handovers'),name)
  }
  const verified=await render({'responsible_assignments:event_id':acknowledged([{event_id:event},{event_id:event}])},'responsible_lead',locale)
  assert.equal(verified.operational.workplaces[0].id,workplace)
  assert.doesNotMatch(verified.html,/data-operations-read-retry=/)
 }
})

test('Original Operations distinguishes a lead’s assigned workplace from a personal shift in all four languages',async t=>{
 const other=id(782),arrival={id:id(781),event_id:event,user_id:id(777),workplace_id:workplace,status:'pending',reviewer_kind:null}
 const responses={shifts:acknowledged([]),workplaces:acknowledged([...ops.workplaces,{id:other,event_id:event,name:'Second workplace'}]),
  'check_ins:pending':acknowledged([arrival]),'check_outs:pending':acknowledged([])}
 for(const locale of ['nl','en','fr','de'])await t.test(locale,async()=>{
  const ready=await render(responses,'responsible_lead',locale)
  assert.equal(ready.operational.manager,true)
  assert.equal(ready.operational.personalWork,false)
  assert.deepEqual(ready.operational.shifts,[])
  assert.deepEqual(ready.operational.workplaces,ops.workplaces)
  assert.equal(ready.operational.activeSession,null)
  assert.deepEqual(ready.operational.checkins,[arrival])
  assert.equal(ready.handover.scopes[0].workplaceId,workplace)
  assert.ok(!ready.reads.includes('upt_current_work_context'))
  assert.ok(!ready.reads.includes('upt_work_session_time_summary'))
  assert.doesNotMatch(ready.html,/data-operations-read-retry=/)
  const stopped=await render({...responses,'responsible_assignments:event_id':{data:null,error:{message:'unavailable'}}},'responsible_lead',locale)
  assert.equal(stopped.operational,null)
  assert.match(stopped.html,/data-operations-read-retry="scope"/)
  assert.ok(!stopped.reads.includes('check_ins:pending'))
  assert.ok(!stopped.reads.includes('upt_shift_handovers'))
  await assert.rejects(render({...responses,'responsible_assignments:event_id':acknowledged([])},'responsible_lead',locale),/REDIRECT:\/events/)
 })
})

test('Original operations keeps the exact current session when its home shift has elapsed and a successor shift is approaching',async t=>{
 const current={id:id(791),event_id:event,user_id:actor,shift_id:shift,started_at:'2034-01-03T19:00:00Z',ended_at:null}
 const home={id:shift,event_id:event,user_id:actor,workplace_id:workplace}
 const next={id:id(792),event_id:event,user_id:actor,workplace_id:id(793),status:'scheduled'}
 const destination={id:next.workplace_id,event_id:event,name:'Next workplace'}
 const context={session_id:current.id,event_id:event,workplace_id:workplace}
 const input={work_sessions:acknowledged(current),shifts:acknowledged([next]),workplaces:acknowledged([...ops.workplaces,destination]),
  'shifts:exact':acknowledged(home),upt_current_work_context:acknowledged([context]),upt_work_session_time_summary:acknowledged([])}
 for(const locale of ['nl','en','fr','de'])await t.test(locale,async()=>{
  const view=await render(input,'staff',locale)
  assert.deepEqual(view.operational.shifts,[next])
  assert.deepEqual(view.operational.activeSession,current)
  assert.equal(view.operational.activeWorkplaceId,workplace)
  assert.deepEqual(view.operational.workplaces.map(row=>row.id),[workplace,next.workplace_id])
  assert.ok(view.scopes.some(([table,column,value])=>table==='shifts'&&column==='id'&&value===current.shift_id))
  assert.doesNotMatch(view.html,/data-operations-read-retry=/)
  const failed=await render({...input,'shifts:exact':{data:home,error:{message:'temporarily unavailable'}}},'staff',locale)
  assert.match(failed.html,/data-operations-read-retry="driver-shift"/)
  assert.equal(failed.operational,null)
 })
})

test('Original Driver distinguishes a quiet shift, a missing active assignment, and confirmed arrival recovery',async t=>{
 const secondTask=id(804),secondRide=id(805)
 const second={...taskRow,task_id:secondTask,status:'arrived_event'}
 const eventPoint={latitude:50.8798,longitude:4.7005}
 const ownEvent={...ops.events[0],...eventPoint}
 const read={...driverReads,events:acknowledged([ownEvent]),driver_sessions:acknowledged(null)}
 const firstEnd={...rideRow,ended_at:'2030-01-04T20:06:00Z'}
 const secondEnd={...firstEnd,id:secondRide,task_id:secondTask,ended_at:'2030-01-04T20:10:00Z'}
 for(const locale of ['nl','en','fr','de'])await t.test(locale,async()=>{
  const quiet=await render({...read,task_assignments:acknowledged([])},'staff',locale)
  assert.equal(quiet.operational.isDriverSession,true)
  assert.equal(quiet.operational.activeDriverSession,null)
  assert.deepEqual(quiet.operational.driverEventPoint,eventPoint)
  assert.deepEqual(quiet.operational.driverTasks,[])
  assert.deepEqual(quiet.operational.endedDriverRides,[])
  assert.ok(!quiet.reads.includes('driver_task_details'))
  assert.ok(!quiet.reads.includes('driver_sessions:ended'))
  assert.doesNotMatch(quiet.html,/data-operations-read-retry="driver-trip"/)
  const missing=await render({...read,driver_sessions:acknowledged(rideRow),task_assignments:acknowledged([])},'staff',locale)
  assert.equal(missing.operational.driverLoadFailed,true)
  assert.equal(missing.operational.activeSession.id,sessionId)
  assert.deepEqual(missing.operational.driverTasks,[])
  assert.match(missing.html,/data-operations-read-retry="driver-trip"[^>]*>.*href=""/)
  assert.ok(!missing.reads.includes('driver_sessions:ended'))
  const history=await render({...read,task_assignments:acknowledged([{task_id:taskId},{task_id:secondTask}]),
   driver_task_details:acknowledged([taskRow,second]),'driver_sessions:ended':acknowledged([secondEnd,firstEnd])},'staff',locale)
  assert.deepEqual(history.operational.endedDriverRides,[secondEnd,firstEnd])
  assert.deepEqual(history.operational.driverTasks,[taskRow,second])
  assert.ok(history.scopes.some(([table,column,value])=>table==='driver_sessions'&&column==='task_id'&&value.join()===taskId+','+secondTask))
  assert.doesNotMatch(history.html,/data-operations-read-retry="driver-trip"/)
 })
})

test('Original Operations does not retain a partial live pause dashboard if the second batch fails',async()=>{
 const live=Array.from({length:101},(_,index)=>liveShift(810+index))
 const batches=[]
 const firstPause={id:id(1010),work_session_id:live[0].session_id,user_id:live[0].user_id,
  started_at:'2030-01-04T20:03:00Z',ended_at:null}
 const base={time_review_requests:acknowledged([]),upt_visible_operational_profiles:acknowledged([]),upt_manager_live_sessions:acknowledged(live)}
 const interrupted=await render({...base,live_breaks:(_from,_to,ids)=>{
  batches.push(ids)
  return ids.length===100?acknowledged([firstPause]):{data:null,error:{message:'Temporary outage'}}
 }},'admin')
 assert.deepEqual(batches.map(ids=>ids.length),[100,1])
 assert.equal(interrupted.operational.liveBreaks,null)
 assert.deepEqual(interrupted.operational.liveSessions,live)
 assert.match(interrupted.html,/data-operations-read-retry="breaks"[^>]*>.*href=""/)
 const fresh=await render({...base,live_breaks:(_from,_to,ids)=>acknowledged(ids.length===100?[firstPause]:[])},'admin')
 assert.deepEqual(fresh.operational.liveBreaks,[firstPause])
 assert.doesNotMatch(fresh.html,/data-operations-read-retry="breaks"/)
})
