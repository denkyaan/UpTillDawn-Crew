import test from 'node:test'
import assert from 'node:assert/strict'
import {decode,encode} from '../../lib/migration/wire.ts'
import {megaCrewEventResponse} from '../src/api/native-mega-crew-event-actions.ts'
import {MAIN_ORIGIN} from '../src/api/runtime-scope.ts'

const key=n=>'91000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,event,staff,lead,desk]=Array.from({length:5},(_,i)=>key(i+1))
const ok=data=>({data,error:null})
const offline=()=>({data:null,error:{message:'fictional connection unavailable'}})
const role={approved:true,id:actor,role:'admin',effective_role:'admin',account_blocked:false,is_owner:false}
const maybeAdmin=opts=>opts.signedRole??ok(true)
const form=(action,fields,locale='nl')=>{
 const input=new FormData()
 for(const [name,value] of Object.entries(fields)){
  if(Array.isArray(value))for(const item of value)input.append(name,item)
  else input.set(name,value)
 }
 const args=new FormData()
 args.set('_id',action)
 args.set('_args',JSON.stringify(encode(action.endsWith('WithState')?[null,input]:[input],args)))
 return new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
  headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin',Cookie:'uptilldawn-language='+locale},
  body:args,
 })
}
const invoke=(name,fixture,fields,locale)=>megaCrewEventResponse(form(name,fields,locale),fixture.db,name)
const single='lib/actions/uptilldawn.ts#addEventMember'
const bulk='lib/actions/uptilldawn.ts#addAvailableEventMembers'
const shift='lib/actions/uptilldawn.ts#assignAvailableCrewShift'
const eventForm='lib/actions/events.ts#createEvent'
const legacyForm='lib/actions/uptilldawn.ts#createEvent'
const start='2028-07-14T20:00:00+02:00',end='2028-07-15T01:00:00+02:00'
const members=[{event_id:event,user_id:staff,event_role:'employee'},{event_id:event,user_id:lead,event_role:'responsible_lead'}]
function fixture(opts={}){
 const calls=[]
 const trace=(type,table,data,filters)=>calls.push({type,table,data,filters})
 function read(source){
  let fields,change,payload
  const filters=[]
  const exec=()=>{
   if(change){trace(change,source,payload,filters);return opts.writeResult??ok(source==='events'?{id:event}:source==='workplaces'?{id:payload.id??desk}:payload)}
   trace('read',source,fields,filters)
   const many=filters.some(([method])=>method==='in')
   if(source==='upt_admin_profiles')return opts.profiles??ok(many?[{id:staff,role:'staff'},{id:lead,role:'responsible_lead'}]:{approved:true,role:'staff'})
   if(source==='workplaces')return opts.workplaceRead??ok(fields==='sort_order'?{sort_order:20}:{event_id:event})
   if(source==='event_availability')return opts.availability??ok(many?[{user_id:staff},{user_id:lead}]:{response:'can'})
   assert.fail('Unexpected business read: '+source)
  }
  const q={
   select(value){fields=value;return q},
   upsert(value,settings){assert.deepEqual(settings,{onConflict:'event_id,user_id'});change='upsert';payload=value;return q},
   update(value){change='update';payload=value;return q},
   insert(value){change='insert';payload=value;return q},
   retry(enabled){assert.equal(enabled,false);return q},
   abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
   single:async()=>exec(),maybeSingle:async()=>exec(),
   then(resolve,reject){return Promise.resolve().then(exec).then(resolve,reject)},
  }
  for(const name of ['eq','in','is','order','limit'])q[name]=(...args)=>{filters.push([name,...args]);return q}
  return q
 }
 const db={
  auth:{getUser:async()=>ok({user:{id:actor}})},
  from:read,
  rpc(name,data){
   if(name==='upt_admin_profiles')return read(name)
   const run=()=>{
    trace('rpc',name,data)
    if(name==='upt_current_session_context')return ok([{...role,...opts.role}])
    if(name==='upt_is_admin')return maybeAdmin(opts)
    if(name==='upt_assign_available_crew_shift')return opts.shiftReply??ok(key(6))
    if(['upt_archive_event','upt_force_archive_event','upt_restore_event'].includes(name)){
     if(opts.lifecycleReply instanceof Error)throw opts.lifecycleReply
     return opts.lifecycleReply??ok(null)
    }
    if(name==='upt_sync_workplace_catalog_to_event')return ok({workplaces:2,items:3})
    assert.fail('Unexpected business command: '+name)
   }
   const rpc={retry(enabled){assert.equal(enabled,false);return rpc},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return rpc},
    then(resolve,reject){return Promise.resolve().then(run).then(resolve,reject)}}
   return rpc
  },
 }
 return {db,calls,get writes(){return calls.filter(x=>['upsert','insert','update'].includes(x.type))}}
}

test('crew membership requires both approved profile and current availability, and never saves only part of the selected list',async()=>{
 const tests=[
  [single,{user_id:staff},{profiles:offline()},503],
  [single,{user_id:staff},{availability:offline()},503],
  [single,{user_id:staff},{profiles:ok({approved:false,role:'staff'})},422],
  [single,{user_id:staff},{availability:ok({response:'cannot'})},422],
  [bulk,{user_id:[]},{},422],
  [bulk,{user_id:[staff,lead]},{availability:offline()},503],
  [bulk,{user_id:[staff,lead]},{profiles:offline()},503],
  [bulk,{user_id:[staff,lead]},{availability:ok(null)},503],
  [bulk,{user_id:[staff,lead]},{profiles:ok(null)},503],
  [bulk,{user_id:[staff,lead]},{profiles:ok([{id:staff,role:'staff'}])},422],
 ]
 for(const [action,values,setup,status] of tests){
  const f=fixture(setup)
  const result=await invoke(action,f,{event_id:event,...values})
  assert.equal(result.status,status,JSON.stringify(setup))
  assert.equal((await result.json()).code,status===503?'action_unavailable':'action_failed')
  assert.deepEqual(f.writes,[])
 }
 const complete=fixture({writeResult:ok([...members].reverse())})
 const done=await invoke(bulk,complete,{event_id:event,user_id:[staff,lead,staff]})
 assert.equal(done.status,200)
 assert.equal((await done.json()).refresh,true)
 assert.deepEqual(complete.writes.map(row=>row.data),[members])
 for(const [locale,expected] of Object.entries({nl:/niet bevestigd/,fr:/pas confirmée/,en:/unconfirmed/,de:/nicht bestätigt/})){
  const partial=fixture({writeResult:ok([members[0]])})
  const response=await invoke(bulk,partial,{event_id:event,user_id:[staff,lead]},locale)
  assert.equal(response.status,409)
  const body=await response.json()
  assert.equal(body.code,'platform_operation_unknown')
  assert.match(body.error,expected)
  assert.equal(body.refresh,undefined)
  assert.equal(partial.writes.length,1)
 }
})

test('ordinary crew shift creation defaults to event and staff and never creates a backwards interval',async()=>{
 const fields={event_id:event,user_id:staff,workplace_id:desk,start,end}
 const safe=fixture()
 const result=await invoke(shift,safe,fields,'nl')
 assert.equal(result.status,200)
 assert.deepEqual(decode((await result.json()).value,new FormData()),{saved:true})
 assert.deepEqual(safe.calls.find(row=>row.table==='upt_assign_available_crew_shift').data,{
  p_event:event,p_workplace:desk,p_user:staff,p_role_name:'Personeel',p_start:start,p_end:end,
  p_overlap_allowed:false,p_shift_kind:'event',
 })
 for(const endTime of [start,'2028-07-14T19:00:00+02:00']){
  const invalid=fixture()
  assert.equal((await invoke(shift,invalid,{...fields,end:endTime})).status,422)
  assert.ok(!invalid.calls.some(row=>row.table==='upt_assign_available_crew_shift'))
 }
})

test('event editor distinguishes rejected and uncertain creation, and skips automatic workplace setup without a confirmed event',async()=>{
 const fields={name:'Fictional gate operations',start_at:start,end_at:end}
 for(const [action,status,reply,code] of [
  [eventForm,200,{data:null,error:{code:'23514'}},'event_create_rejected'],
  [eventForm,409,ok({id:'invalid fixture receipt'}),'event_configuration_unconfirmed'],
  [legacyForm,422,{data:null,error:{code:'23514'}},'action_failed'],
 ]){
  const f=fixture({writeResult:reply})
  const response=await invoke(action,f,fields,'de')
  assert.equal(response.status,status)
  const body=await response.json()
  if(status===200){
   assert.equal(body.refresh,false)
   assert.equal(decode(body.value,new FormData()).code,code)
  }else assert.equal(body.code,code)
  assert.equal(f.writes.length,1)
  assert.ok(!f.calls.some(row=>row.table==='upt_sync_workplace_catalog_to_event'))
 }
})

test('workplace creation reads only the confirmed event display order unless the organizer chooses an explicit position',async()=>{
 const action='lib/actions/uptilldawn.ts#addWorkplace'
 const fields={event_id:event,name:'  Welcome desk  ',default_shift_start:start,default_shift_end:end}
 for(const [explicit,existing,order] of [[undefined,null,0],[undefined,{sort_order:23},33],
  [undefined,{sort_order:9999},10000],['0',{sort_order:15},0],['9',null,9]]){
  const f=fixture({workplaceRead:ok(existing)})
  const response=await invoke(action,f,explicit===undefined?fields:{...fields,sort_order:explicit})
  assert.equal(response.status,200)
  const result=await response.json()
  assert.equal(result.refresh,true)
  assert.deepEqual(decode(result.value,new FormData()),{saved:true})
  const reads=f.calls.filter(row=>row.type==='read')
  assert.deepEqual(reads,explicit===undefined?[{type:'read',table:'workplaces',data:'sort_order',filters:[
   ['eq','event_id',event],['order','sort_order',{ascending:false}],['limit',1],
  ]}]:[])
  assert.equal(f.writes.length,1)
  const [write]=f.writes
  assert.match(write.data.id,/^[a-f0-9-]{36}$/)
  assert.deepEqual(write.data,{id:write.data.id,event_id:event,name:'Welcome desk',description:null,
   default_shift_start:start,default_shift_end:end,sort_order:order,minimum_staff:0,target_staff:0,maximum_staff:null,is_active:true})
 }
})

test('workplace edit preserves the verified event and distinguishes invalid, unavailable and unconfirmed changes',async()=>{
 const action='lib/actions/uptilldawn.ts#updateWorkplace'
 const fields={workplace_id:desk,name:'  Bar  ',default_shift_start:start,default_shift_end:end,minimum_staff:'2',target_staff:'3',maximum_staff:'4'}
 for(const [changes,read,receipt,status,expected,writes] of [
  [{default_shift_end:start},undefined,undefined,200,'workplace_edit_dates',0],
  [{minimum_staff:'4'},undefined,undefined,200,'workplace_edit_capacity',0],
  [{name:''},undefined,undefined,200,'workplace_edit_invalid',0],
  [{},offline(),undefined,200,'workplace_edit_rejected',0],
  [{},ok(null),undefined,200,'workplace_edit_rejected',0],
  [{},ok({event_id:event}),{data:null,error:{code:'23514'}},200,'workplace_edit_rejected',1],
  [{},ok({event_id:event}),ok({id:staff}),409,'platform_operation_unknown',1],
  [{is_active:'on'},ok({event_id:event}),ok({id:desk}),200,null,1],
 ]){
  const f=fixture({workplaceRead:read,writeResult:receipt})
  const response=await invoke(action,f,{...fields,...changes})
  assert.equal(response.status,status,expected??'saved')
  const result=await response.json()
  if(status===409)assert.equal(result.code,expected)
  else{
   assert.equal(result.refresh,expected===null)
   assert.deepEqual(decode(result.value,new FormData()),expected===null?{saved:true}:{code:expected})
  }
  assert.equal(f.writes.length,writes)
  if(writes){
   assert.deepEqual(f.writes[0].filters,[['eq','id',desk],['eq','event_id',event]])
   assert.equal(f.writes[0].data.is_active,changes.is_active==='on')
  }
 }
})

test('overlapping setup shift reports a full workplace or uncertain booking without replaying the assignment',async()=>{
 const fields={event_id:event,user_id:staff,workplace_id:desk,start,end,role_name:' Opbouw ',shift_kind:'setup',overlap_allowed:'on'}
 for(const [reply,status,code] of [
  [ok(key(6)),200,null],
  [{data:null,error:{code:'P0001',message:'Maximumbezetting van deze werkplek wordt overschreden.'}},422,'workplace_capacity_exceeded'],
  [{data:null,error:{code:'P0001',message:'Other planning constraint'}},422,'action_failed'],
  [offline(),409,'shift_plan_unconfirmed'],
  [ok(null),409,'shift_plan_unconfirmed'],
 ]){
  const f=fixture({shiftReply:reply})
  const response=await invoke(shift,f,fields,'en')
  assert.equal(response.status,status)
  const payload=await response.json()
  if(code)assert.equal(payload.code,code)
  else assert.deepEqual(decode(payload.value,new FormData()),{saved:true})
  assert.deepEqual(f.calls.filter(row=>row.table==='upt_assign_available_crew_shift').map(row=>row.data),[{
   p_event:event,p_workplace:desk,p_user:staff,p_role_name:'Opbouw',p_start:start,p_end:end,p_overlap_allowed:true,p_shift_kind:'setup',
  }])
 }
})

test('event creation returns exact date, deadline and coordinate validation without saving partial forms',async()=>{
 const fields={name:'  Fictional gate  ',start_at:start,end_at:end}
 for(const [changes,code] of [
  [{start_at:''},'event_edit_dates'],[{end_at:''},'event_edit_dates'],
  [{end_at:start},'event_edit_dates'],
  [{registration_deadline:end},'event_edit_deadline'],
  [{latitude:'0'},'event_edit_invalid'],[{longitude:'0'},'event_edit_invalid'],
  [{latitude:'90.001',longitude:'0'},'event_edit_invalid'],
  [{latitude:'0',longitude:'-180.001'},'event_edit_invalid'],
  [{max_joiners:'2.5'},'event_edit_invalid'],[{radius:'9'},'event_edit_invalid'],
 ]){
  const f=fixture()
  const response=await invoke(eventForm,f,{...fields,...changes})
  assert.equal(response.status,200)
  const body=await response.json()
  assert.equal(body.refresh,false)
  assert.deepEqual(decode(body.value,new FormData()),{code})
  assert.deepEqual(f.writes,[])
  assert.ok(!f.calls.some(row=>row.table==='upt_sync_workplace_catalog_to_event'))
 }
 const f=fixture()
 const result=await invoke(eventForm,f,{...fields,latitude:'0',longitude:'180',max_joiners:'10000',radius:'10',
  registration_deadline:'2028-07-14T18:00:00Z',address:'  Fixture Square  ',venue:'  Gate Hall  '})
 assert.equal(result.status,200)
 assert.deepEqual(decode((await result.json()).value,new FormData()),{saved:true})
 assert.deepEqual(f.writes.map(row=>row.data),[{
  name:'Fictional gate',venue:'Gate Hall',address:'Fixture Square',latitude:0,longitude:180,
  start_at:start,end_at:end,start_date:start,end_date:end,registration_deadline:'2028-07-14T18:00:00Z',
  max_joiners:10000,facebook_event_url:null,image_url:null,checkin_radius_m:10,created_by:actor,
 }])
 assert.deepEqual(f.calls.filter(row=>row.table==='upt_sync_workplace_catalog_to_event').map(row=>row.data),[{p_event:event}])
})

test('localized archive and restore controls never refresh or repeat after interrupted confirmation',async()=>{
 const archive='lib/actions/events.ts#archiveEventWithState'
 const restore='lib/actions/events.ts#restoreEventWithState'
 for(const [action,extra,locale,expected,rpc,args] of [
  [archive,{},'nl',/evenementenoverzicht/,'upt_archive_event',{p_event:event}],
  [archive,{force:'on',reason:'  Venue closure  '},'en',/event list/,'upt_force_archive_event',{p_event:event,p_reason:'Venue closure'}],
  [restore,{reason:'  '},'fr',/liste des événements/,'upt_restore_event',{p_event:event,p_reason:undefined}],
  [restore,{reason:'  New room approved  '},'de',/Veranstaltungsliste/,'upt_restore_event',{p_event:event,p_reason:'New room approved'}],
 ]){
  const f=fixture({lifecycleReply:new Error('Synthetic connection lost after submission')})
  const response=await invoke(action,f,{event_id:event,...extra},locale)
  assert.equal(response.status,200)
  const body=await response.json()
  const value=decode(body.value,new FormData())
  assert.equal(body.refresh,false)
  assert.equal(value.unconfirmed,true)
  assert.match(value.error,expected)
  assert.deepEqual(f.calls.filter(row=>row.table===rpc).map(row=>row.data),[args])
  const refreshed=fixture()
  const confirmed=await invoke(action,refreshed,{event_id:event,...extra},locale)
  const success=await confirmed.json()
  assert.equal(success.refresh,true)
  assert.deepEqual(decode(success.value,new FormData()),{error:null})
  assert.deepEqual(refreshed.calls.filter(row=>row.table===rpc).map(row=>row.data),[args])
 }
})

test('crew planning does not silently assign a role from a contradictory approval list',async()=>{
 const conflicted=fixture({profiles:ok([
  {id:staff,role:'staff'},{id:lead,role:'responsible_lead'},{id:lead,role:'staff'},
 ])})
 const r=await invoke(bulk,conflicted,{event_id:event,user_id:[staff,lead]},'en')
 assert.equal(r.status,503)
 assert.equal((await r.json()).code,'action_unavailable')
 assert.deepEqual(conflicted.writes,[])
})

const selectedProfiles=[{id:staff,role:'staff'},{id:lead,role:'responsible_lead'}]
const selectedAvailable=[{user_id:staff},{user_id:lead}]
for(const [description,availability,profiles,state] of [
 ['known empty availability',ok([]),ok(selectedProfiles),422],
 ['known empty approvals',ok(selectedAvailable),ok([]),422],
 ['partial availability after a decline',ok(selectedAvailable.slice(0,1)),ok(selectedProfiles),422],
 ['partial approvals after a role update',ok(selectedAvailable),ok(selectedProfiles.slice(0,1)),422],
 ['duplicate availability',ok([...selectedAvailable,selectedAvailable[0]]),ok(selectedProfiles),503],
 ['foreign availability',ok([...selectedAvailable,{user_id:desk}]),ok(selectedProfiles),503],
 ['incomplete availability row',ok([null]),ok(selectedProfiles),503],
 ['incomplete approved profile',ok(selectedAvailable),ok([{role:'staff'}]),503],
 ['unexpected profile',ok(selectedAvailable),ok([...selectedProfiles,{id:desk,role:'staff'}]),503],
 ['unrecognized profile role',ok(selectedAvailable),ok([{id:staff,role:'former'},{id:lead,role:'responsible_lead'}]),503],
 ['missing affirmative error channel',ok(selectedAvailable),{data:selectedProfiles},503],
])test('bulk planning preserves selection for '+description,async()=>{
 const selection={event_id:event,user_id:[staff,lead]}
 const options={availability,profiles}
 const f=fixture(options)
 const response=await invoke(bulk,f,selection,'en')
 assert.equal(response.status,state)
 const result=await response.json()
 assert.equal(result.code,state===503?'action_unavailable':'action_failed')
 assert.equal(result.refresh,undefined)
 assert.deepEqual(f.writes,[])
 options.availability=ok(selectedAvailable);options.profiles=ok([...selectedProfiles].reverse())
 const retry=await invoke(bulk,f,selection,'en')
 assert.equal(retry.status,200)
 assert.equal((await retry.json()).refresh,true)
 assert.deepEqual(f.writes.map(row=>row.data),[members])
})
