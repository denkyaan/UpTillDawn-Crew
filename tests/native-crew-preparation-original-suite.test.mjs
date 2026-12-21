import test from 'node:test'
import assert from 'node:assert/strict'
import {PostgrestClient} from '@supabase/postgrest-js'
import {encode} from '../lib/migration/wire.ts'
import {finalCrewActionResponse} from '../modern/src/api/native-final-crew-actions.ts'
import {MAIN_ORIGIN} from '../modern/src/api/runtime-scope.ts'

const key=n=>'b1000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,event,workplace,recipient,other,task,assignment,instruction]=[1,2,3,4,5,6,7,8].map(key)
function action(kind,fields,signal){
 const id='lib/actions/uptilldawn.ts#'+kind
 const form=new FormData()
 for(const [name,value] of Object.entries(fields)){
  for(const entry of Array.isArray(value)?value:[value])form.append(name,entry)
 }
 const body=new FormData()
 body.set('_id',id)
 body.set('_args',JSON.stringify(encode([form],body)))
 return {id,request:new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
  headers:{origin:MAIN_ORIGIN,'sec-fetch-site':'same-origin'},body,signal})}
}
function fixture(opts={}){
 const reads=[],writes=[],storage=[],metadata=[]
 const role=opts.role??'responsible_lead'
 const people=(opts.people??[recipient,other]).map(user_id=>({user_id}))
 const p=new PostgrestClient('http://127.0.0.1:18499/rest/v1',{retry:false,fetch:async(url,request)=>{
  assert.equal(new URL(url).hostname,'127.0.0.1')
  const uri=new URL(url)
  const table=uri.pathname.split('/').at(-1)
  const fields=uri.searchParams.get('select')
  const params=Object.fromEntries(uri.searchParams)
  if(table==='work_attachments'){
   if(request.method==='HEAD'){
    reads.push({table,params})
    assert.equal(params.task_id,'eq.'+task)
    return new Response(null,opts.attachmentCount==='unavailable'?{status:503}:{headers:{'Content-Range':'*/'+(opts.attachmentCount??0)}})
   }
   if(request.method==='POST'){
    const value=JSON.parse(request.body)
    writes.push({table,method:'POST',data:value,params})
    assert.ok(storage.some(entry=>entry.path===value.storage_path&&entry.method==='upload'))
    metadata.push(value)
    const result=opts.attachmentWrite?.[metadata.length-1]
    if(result==='rejected')return Response.json({code:'23514',message:'Fixture item is no longer editable'},{status:400})
    if(result==='lost')return Response.json({code:'fixture_connection_error'},{status:503})
    return Response.json(null)
   }
   if(request.method==='DELETE'){
    writes.push({table,method:'DELETE',params})
    assert.ok(params.storage_path.includes(metadata[0].storage_path))
    return opts.attachmentCleanup==='lost'?Response.json({message:'Local cleanup read lost'},{status:503})
     :Response.json([{storage_path:metadata[0].storage_path},{storage_path:'unrelated/work-media/fixture.txt'}])
   }
   reads.push({table,params})
   assert.equal(params.task_id,'eq.'+task)
   assert.equal(params.uploaded_by,'eq.'+actor)
   assert.equal(params.storage_path,'eq.'+metadata.at(-1).storage_path)
   return Response.json(opts.attachmentLookup==='exact'?[{id:key(80),...metadata.at(-1)}]:[])
  }
  if(request.method!=='GET'){
   const data=request.body?JSON.parse(request.body):undefined
   writes.push({table,method:request.method,data,params})
   if(table==='tasks'&&request.method==='DELETE')return Response.json(opts.cleanup===false?[]:[{id:task}])
   assert.ok(['personal_instructions','briefings'].includes(table))
   if(request.method==='PATCH')return Response.json([{id:instruction,...data,...opts.edited}])
   return Response.json({id:data.id})
  }
  reads.push({table,params})
  if(table==='workplaces')return Response.json({event_id:event,is_active:opts.active??true})
  if(table==='responsible_assignments')return Response.json(opts.responsible===false?[]:[{workplace_id:workplace}])
  if(table==='event_availability'){
   if(opts.availabilityRead)return opts.availabilityRead(request.signal)
   if(opts.availability==='read-error')return Response.json({message:'Fixture unavailable'},{status:503})
   return Response.json(opts.availability===false?people.slice(0,1):opts.availability==='unknown'?null:people)
  }
  if(table==='shifts'){
   if(opts.shifts==='read-error')return Response.json({message:'Fixture unavailable'},{status:503})
   return Response.json(opts.shifts===false?people.slice(0,1):opts.shifts==='unknown'?null:people)
  }
  if(table==='event_members'){
   if(fields==='event_id')return Response.json(opts.manager===false?[]:[{event_id:event}])
   if(opts.member==='wrong')return Response.json([{user_id:other}])
   if(opts.member===false)return Response.json([])
   if(opts.member==='unknown')return Response.json(null)
   if(opts.member==='read-error')return Response.json({message:'Fixture unavailable'},{status:503})
   return Response.json(params.user_id==='eq.'+recipient?[people[0]]:people)
  }
  if(table==='task_assignments')return Response.json(opts.assigned===false?[]:[{id:assignment,task_id:task,user_id:other}])
  if(table==='personal_instructions'||table==='briefings'){
   if(opts.current===false)return Response.json([])
   if(opts.current==='unavailable')return Response.json({message:'Fixture interrupted'},{status:503})
   return Response.json({event_id:event,workplace_id:opts.eventWide?null:workplace})
  }
  assert.fail('Unexpected local relation '+table)
 }})
 return {reads,writes,storage,db:{
  auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
  rpc:async(name,data)=>{
   if(name==='upt_current_session_context')return {data:[{id:actor,approved:true,account_blocked:false,is_owner:false,role,effective_role:role}],error:null}
   if(name==='upt_feature_allowed'){
    reads.push({table:'feature',params:data})
    return {data:opts.feature??true,error:null}
   }
   writes.push({table:name,data})
   if(name==='upt_create_assigned_task')return {data:opts.created===false?null:task,error:null}
   assert.equal(name,'upt_assign_task')
   if(opts.additional==='rejected')return {data:null,error:{code:'P0001'}}
   if(opts.additional==='lost')throw TypeError('Fixture lost response')
   return {data:assignment,error:null}
  },
  from:p.from.bind(p),
  storage:{from(bucket){
   assert.equal(bucket,'work-media')
   return {
    async upload(path,file,options){
     storage.push({method:'upload',path,name:file.name,options})
     if(file.name===opts.failedUpload)return {error:{message:'Local storage rejected the file'}}
     return {data:{path,fullPath:bucket+'/'+path,id:key(80+storage.length)},error:null}
    },
    async remove(paths){
     for(const path of paths)storage.push({method:'remove',path})
     if(opts.throwOnRemoval)throw Error('Local fixture storage removal unavailable')
     return {data:[],error:null}
    },
   }
  }},
 }}
}
const taskFields={event_id:event,workplace_id:workplace,title:' Fixture stage setup ',description:'Manual checklist',user_id:[recipient,recipient,other]}
async function submit(desk,kind,fields,signal){
 const {id,request}=action(kind,fields,signal)
 return finalCrewActionResponse(request,desk.db,id)
}
test('native crew task form deduplicates selected staff and recovers a confirmed missing assignment reply without replay',async()=>{
 for(const additional of ['direct','lost']){
  const f=fixture({additional})
  const response=await submit(f,'createTask',taskFields)
  assert.equal(response.status,200)
  assert.deepEqual(await response.json(),{value:['object',[['saved',['value',true]]]],refresh:true})
  assert.deepEqual(f.writes,[
   {table:'upt_create_assigned_task',data:{p_event:event,p_workplace:workplace,p_user:recipient,p_title:'Fixture stage setup',p_description:'Manual checklist'}},
   {table:'upt_assign_task',data:{p_task:task,p_user:other}},
  ])
  const roster=f.reads.find(x=>x.table==='shifts')
  assert.deepEqual(roster.params,{select:'user_id',event_id:'eq.'+event,workplace_id:'eq.'+workplace,status:'neq.cancelled',user_id:'in.('+recipient+','+other+')'})
  const recovery=f.reads.filter(r=>r.table==='task_assignments')
  assert.equal(recovery.length,+ (additional==='lost'))
  if(recovery.length)assert.equal(recovery[0].params.user_id,'eq.'+other)
 }
})
test('native crew task does not start when workplace, staffing or availability has changed',async()=>{
 for(const [options,fields,terminal] of [
  [{},{...taskFields,workplace_id:''},undefined],
  [{active:false},taskFields,'workplaces'],
  [{responsible:false},taskFields,'responsible_assignments'],
  [{feature:false},taskFields,'feature'],
  [{availability:false},taskFields,'event_availability'],
  [{shifts:false},taskFields,'shifts'],
  [{},{...taskFields,user_id:[]},'feature'],
 ]){
  const f=fixture(options)
  assert.equal((await submit(f,'createTask',fields)).status,422)
  assert.deepEqual(f.writes,[])
  assert.equal(f.reads.at(-1)?.table,terminal)
 }
})
test('native crew task distinguishes a confirmed cleanup from an unknown assignment or cleanup result',async()=>{
 for(const [options,status,methods] of [
  [{created:false},409,['upt_create_assigned_task']],
  [{additional:'lost',assigned:false},409,['upt_create_assigned_task','upt_assign_task']],
  [{additional:'rejected',cleanup:true},422,['upt_create_assigned_task','upt_assign_task','tasks']],
  [{additional:'rejected',cleanup:false},409,['upt_create_assigned_task','upt_assign_task','tasks']],
 ]){
  const f=fixture(options)
  const response=await submit(f,'createTask',taskFields)
  assert.equal(response.status,status)
  if(status===409)assert.equal((await response.json()).code,'task_save_unconfirmed')
  assert.deepEqual(f.writes.map(w=>w.table),methods)
  if(methods.includes('tasks'))assert.equal(f.writes.at(-1).params.id,'eq.'+task)
 }
})
test('native personal instruction creation and event-wide briefing editing confirm the current scoped text',async()=>{
 const source={event_id:event,workplace_id:workplace,user_id:recipient,title:'  Entrance briefing  ',body:'  Call coordinator  '}
 const f=fixture()
 assert.equal((await submit(f,'createPersonalInstruction',source)).status,200)
 const saved=f.writes[0]
 assert.equal(saved.table,'personal_instructions')
 assert.deepEqual(saved.data,{id:saved.data.id,event_id:event,workplace_id:workplace,title:'Entrance briefing',body:'Call coordinator',created_by:actor,user_id:recipient})
 const admin=fixture({role:'admin',eventWide:true})
 assert.equal((await submit(admin,'updateBriefing',{id:instruction,title:source.title,body:source.body})).status,200)
 assert.deepEqual(admin.writes.map(w=>[w.table,w.method,w.data]),[['briefings','PATCH',{title:'Entrance briefing',body:'Call coordinator'}]])
 for(const [kind,options,status] of [
  ['createPersonalInstruction',{member:false},422],
  ['updatePersonalInstruction',{current:false},422],
  ['updatePersonalInstruction',{current:'unavailable'},503],
  ['createPersonalInstruction',{member:'read-error'},503],
  ['updateBriefing',{edited:{body:'Earlier copy'}},409],
 ]){
  const trouble=fixture(options)
  const result=await submit(trouble,kind,{...source,id:instruction})
  assert.equal(result.status,status)
  assert.equal(trouble.writes.length,+(status===409))
  if(status===409)assert.equal((await result.json()).code,'work_attachment_unconfirmed')
 }
})

test('native briefing creation keeps event-wide text independent from workplace and personal recipient',async()=>{
 const f=fixture()
 const result=await submit(f,'createBriefing',{event_id:event,title:'  Doors from 18:00  ',body:'  Brief the entrance team  '})
 assert.equal(result.status,200)
 assert.equal((await result.json()).refresh,true)
 assert.deepEqual(f.writes.map(w=>[w.table,w.method,w.data]),[
  ['briefings','POST',{id:f.writes[0].data.id,event_id:event,workplace_id:null,
   title:'Doors from 18:00',body:'Brief the entrance team',created_by:actor}],
 ])
 assert.match(f.writes[0].data.id,/^[a-f0-9-]{36}$/)
 assert.deepEqual(f.reads.map(r=>r.table),['event_members','feature'])
 assert.deepEqual(f.reads[1].params,{p_event:event,p_feature:'briefings',p_workplace:undefined})
})

test('native briefing leaves the draft unchanged after reassignment, a moved workplace or excess selected attachments',async()=>{
 const fields={event_id:event,title:'Fixture briefing',body:'Crew arrival at 18:00'}
 for(const [options,changes,tables] of [
  [{manager:false},{},['event_members']],
  [{},{event_id:key(10),workplace_id:workplace},['workplaces']],
  [{},{photos:Array.from({length:7},(_,i)=>new File(['Fixture receipt'],String(i)+'.txt',{type:'text/plain'}))},[]],
 ]){
  const f=fixture(options)
  const result=await submit(f,'createBriefing',{...fields,...changes})
  assert.equal(result.status,422)
  assert.equal((await result.json()).code,'action_failed')
  assert.deepEqual(f.writes,[])
  assert.deepEqual(f.reads.map(r=>r.table),tables)
 }
})

test('native event-wide admin task does not need a workplace roster but still needs confirmed member availability',async()=>{
 const fields={event_id:event,title:'Collect radio chargers',user_id:[recipient]}
 const complete=fixture({role:'admin'})
 const response=await submit(complete,'createTask',fields)
 assert.equal(response.status,200)
 assert.deepEqual(complete.writes,[{table:'upt_create_assigned_task',data:{
  p_event:event,p_workplace:null,p_user:recipient,p_title:'Collect radio chargers',p_description:'',
 }}])
 assert.deepEqual(complete.reads.map(r=>r.table).sort(),['event_availability','event_members'])
 for(const options of [{availability:'read-error'},{member:false}]){
  const f=fixture({role:'admin',...options})
  const rejected=await submit(f,'createTask',fields)
  assert.equal(rejected.status,options.availability==='read-error'?503:422)
  assert.equal((await rejected.json()).code,'action_failed')
  assert.deepEqual(f.writes,[])
  assert.deepEqual(f.reads.map(r=>r.table).sort(),['event_availability','event_members'])
 }
})

const attachments=()=>[
 new File(['Local staffing notes'],'stage.txt',{type:'text/plain'}),
 new File(['Local handover notes'],'handover.txt',{type:'text/plain'}),
]
test('native task photo/document scope attaches two original files once and recovers a lost link only after an exact matching read',async()=>{
 for(const mode of ['direct','exact','unconfirmed']){
  const f=fixture({attachmentWrite:mode==='direct'?[]:[null,'lost'],attachmentLookup:mode==='exact'?'exact':'none'})
  const result=await submit(f,'createTask',{...taskFields,photos:attachments()})
  assert.equal(result.status,mode==='unconfirmed'?409:200,mode)
  const data=await result.json()
  assert.equal(data.refresh,mode==='unconfirmed'?undefined:true)
  if(mode==='unconfirmed')assert.equal(data.code,'work_attachment_unconfirmed')
  assert.deepEqual(f.writes.map(w=>[w.table,w.method]),[
   ['upt_create_assigned_task',undefined],['upt_assign_task',undefined],['work_attachments','POST'],['work_attachments','POST'],
  ])
  assert.equal(f.storage.length,2)
  f.storage.forEach(({method,path,name,options},index)=>{
   assert.equal(method,'upload')
   assert.equal(name,['stage.txt','handover.txt'][index])
   assert.ok(path.startsWith(actor+'/task/'+task+'/'))
   assert.ok(path.endsWith('.txt'))
   assert.deepEqual(options,{contentType:'text/plain',upsert:false})
   assert.deepEqual(f.writes[index+2].data,{task_id:task,storage_path:path,mime_type:'text/plain',uploaded_by:actor})
  })
  assert.equal(f.reads.filter(r=>r.table==='work_attachments').length,mode==='direct'?1:2)
 }
})

test('native task attachment rollback removes only observed objects on a definite failure, never an unrelated row',async()=>{
 for(const [options,expectedRemovals,unconfirmed=false] of [
  [{attachmentWrite:[null,'rejected']},'both'],
  [{attachmentWrite:[null,'rejected'],attachmentCleanup:'lost'},'unlinked',true],
  [{attachmentWrite:[null,'rejected'],throwOnRemoval:true},'both',true],
  [{failedUpload:'handover.txt'},'linked'],
 ]){
  const f=fixture(options)
  const result=await submit(f,'createTask',{...taskFields,photos:attachments()})
  assert.equal(result.status,unconfirmed?409:422)
  const body=await result.json()
  assert.equal(body.refresh,undefined)
  if(unconfirmed)assert.equal(body.code,'work_attachment_unconfirmed')
  const uploads=f.storage.filter(w=>w.method==='upload'),removed=f.storage.filter(w=>w.method==='remove').map(x=>x.path)
  const [linked,unlinked]=uploads.map(o=>o.path)
  assert.deepEqual(removed,expectedRemovals==='both'?[unlinked,linked]:expectedRemovals==='linked'?[linked]:[unlinked])
  assert.deepEqual(f.writes.filter(w=>w.method==='DELETE').map(w=>w.table),unconfirmed?['work_attachments']:['work_attachments','tasks'])
  if(!unconfirmed)assert.equal(f.writes.at(-1).params.id,'eq.'+task)
 }
})

test('native task never uploads when existing attachment capacity is full or cannot be read',async()=>{
 for(const [capacity,expected] of [[9,422],['unavailable',503]]){
  const f=fixture({attachmentCount:capacity})
  const result=await submit(f,'createTask',{...taskFields,photos:attachments()})
  assert.equal(result.status,expected)
  const json=await result.json()
  if(expected===503)assert.equal(json.code,'work_attachment_count_unavailable')
  assert.equal(json.refresh,undefined)
  assert.deepEqual(f.storage,[])
  assert.deepEqual(f.writes.map(w=>w.table),['upt_create_assigned_task','upt_assign_task','tasks'])
 }
})

test('Original native task recipients must have complete available event and assigned-shift reads before any mutation',async()=>{
 for(const [role,options,edit,status] of [
  ['admin',{member:'unknown'},{},503],['admin',{member:'read-error'},{},503],
  ['admin',{availability:'unknown'},{},503],['admin',{availability:'read-error'},{},503],
  ['responsible_lead',{member:'unknown'},{},503],['responsible_lead',{member:false},{},422],
  ['responsible_lead',{availability:'unknown'},{},503],['responsible_lead',{availability:'read-error'},{},503],
  ['responsible_lead',{shifts:'unknown'},{},503],['responsible_lead',{shifts:'read-error'},{},503],
  ['staff',{},{},422],
  ['admin',{},{event_id:key(234)},422],
  ['responsible_lead',{},{event_id:key(234)},422],
  ['responsible_lead',{},{user_id:Array.from({length:101},(_,i)=>key(300+i))},422],
  ['admin',{},{title:' '},422],['admin',{},{title:'T'.repeat(201)},422],
 ]){
  const desk=fixture({role,...options})
  const response=await submit(desk,'createTask',{...taskFields,...edit})
  assert.equal(response.status,status)
  assert.equal((await response.json()).refresh,undefined)
  assert.deepEqual(desk.writes,[])
  assert.deepEqual(desk.storage,[])
 }
})

test('Original native task supports choices bounded to one distinct recipient or the maximum; it never includes unassigned attachments',async()=>{
 const all=Array.from({length:100},(_,i)=>key(500+i))
 for(const [role,people,selected,selectedEvent] of [
  ['admin',[recipient],[recipient,recipient],''],
  ['responsible_lead',[recipient],[recipient],event],
  ['admin',all,all,event],
  ['responsible_lead',all,[...all,all[0],all.at(-1)],event],
 ]){
  const f=fixture({role,people})
  const result=await submit(f,'createTask',{...taskFields,event_id:selectedEvent,
   user_id:selected,title:'T'.repeat(200),description:'N'.repeat(4001)})
  assert.equal(result.status,200)
  assert.equal((await result.json()).refresh,true)
  assert.deepEqual(f.writes,[{table:'upt_create_assigned_task',data:{
   p_event:event,p_workplace:workplace,p_user:people[0],p_title:'T'.repeat(200),p_description:'N'.repeat(4000),
  }},...people.slice(1).map(user=>({table:'upt_assign_task',data:{p_task:task,p_user:user}}))])
  assert.deepEqual(f.storage,[])
 }
})

test('Original leaving task while availability loads abandons the decision and never mutates after a late successful read',async()=>{
 for(const role of ['admin','responsible_lead']){
  const view=new AbortController(),started=Promise.withResolvers(),pending=Promise.withResolvers()
  const f=fixture({role,availabilityRead(signal){started.resolve(signal);return pending.promise}})
  const request=submit(f,'createTask',taskFields,view.signal)
  const transport=await started.promise
  assert.equal(transport.aborted,false)
  view.abort()
  try{
   const result=await request
   assert.equal(result.status,503)
   assert.equal((await result.json()).refresh,undefined)
   assert.equal(transport.aborted,true)
   assert.deepEqual(f.writes,[])
  }finally{pending.resolve(Response.json([{user_id:recipient},{user_id:other}]))}
  await new Promise(setImmediate)
  assert.deepEqual(f.writes,[])
 }
})

test('manual driver planning requires proof of a real assigned trip before presenting success',async()=>{
 const shift=key(31),guest=key(32)
 const current={id:shift,event_id:event,workplace_id:workplace,user_id:recipient,status:'confirmed',response_status:'accepted',
  workplaces:{name:'Driver'},events:{address:'Fixture venue'}}
 const fields={shift_id:shift,direction:'pickup',passenger_name:' Fixture passenger ',passenger_phone:' +32 fixture ',
  address:' Fixture street 1 ',scheduled_at:'2035-09-10T20:30',manual_travel_minutes:'40',manual_route_km:'35.50'}
 const details={task_id:task,direction:'pickup',guestlist_entry_id:null,scheduled_at:'2035-09-10T18:30:00Z',
  notify_at:'2035-09-10T17:35:00Z',estimated_drive_minutes:40,expected_km:'35.50'}
 const matrix=[
  {name:'new manual pickup',status:200},
  {name:'drop-off from guest list',status:200,fields:{direction:'dropoff',guestlist_entry_id:guest}},
  {name:'blank time',status:422,fields:{scheduled_at:''},calls:[]},
  {name:'invalid route direction',status:422,fields:{direction:'return'},calls:[]},
  {name:'event shift removed',status:422,shift:null,calls:['shift']},
  {name:'shift lookup temporarily offline',status:503,shift:'offline',calls:['shift']},
  {name:'workplace not driver',status:422,shift:{...current,workplaces:{name:'Bar'}},calls:['shift']},
  {name:'Driver support is not the Driver workplace',status:422,shift:{...current,workplaces:{name:'Driver support'}},calls:['shift']},
  {name:'Non-driver is not the Driver workplace',status:422,shift:{...current,workplaces:{name:'Non-driver'}},calls:['shift']},
  {name:'stored Driver name with trailing space is not canonical',status:422,shift:{...current,workplaces:{name:'Driver '}},calls:['shift']},
  {name:'uppercase canonical workplace',status:200,shift:{...current,workplaces:{name:'DRIVER'}}},
  {name:'online trip with no location can switch to manual without hitting a provider',status:200,
   fields:{use_online_route:'on'},shift:{...current,events:{address:' ',latitude:null,longitude:null}},
   calls:['shift'],code:'driver_route_unavailable'},
  {name:'cancelled shift',status:422,shift:{...current,status:'cancelled'},calls:['shift']},
  {name:'missing event info',status:422,shift:{...current,events:null},calls:['shift']},
  {name:'missing staff member',status:422,shift:{...current,user_id:null},calls:['shift']},
  {name:'minutes must be whole',status:422,fields:{manual_travel_minutes:'7.25'},calls:['shift']},
  {name:'no zero distance',status:422,fields:{manual_route_km:'0'},calls:['shift']},
  {name:'no trip above supported distance',status:422,fields:{manual_route_km:'2000.01'},calls:['shift']},
  {name:'no trip above supported duration',status:422,fields:{manual_travel_minutes:'1441'},calls:['shift']},
  {name:'task definitely refused',status:422,create:{error:{code:'P0001'}},calls:['shift','create']},
  {name:'task still unconfirmed',status:409,create:{data:null,error:null},calls:['shift','create']},
  {name:'definite details refusal permits deleting only the new task',status:422,write:'rejected',calls:['shift','create','write','cleanup']},
  {name:'cleanup not confirmed',status:409,write:'rejected',cleanup:[],calls:['shift','create','write','cleanup']},
  {name:'saved after transport failure on exact readback',status:200,write:'lost',receipt:[details],calls:['shift','create','write','proof']},
  {name:'connection error remains uncertain',status:409,write:'throw',receipt:'offline',calls:['shift','create','write','proof']},
  {name:'unavailable exact readback retains original task',status:409,write:'lost',receipt:[],calls:['shift','create','write','proof']},
  {name:'changed direction not a confirmation',status:409,write:'lost',receipt:[{...details,direction:'dropoff'}],calls:['shift','create','write','proof']},
  {name:'changed guest is not a confirmation',status:409,write:'lost',receipt:[{...details,guestlist_entry_id:guest}],calls:['shift','create','write','proof']},
  {name:'changed notification time is not a confirmation',status:409,write:'lost',receipt:[{...details,notify_at:'2035-09-10T17:36:00Z'}],calls:['shift','create','write','proof']},
  {name:'changed trip time is not a confirmation',status:409,write:'lost',receipt:[{...details,scheduled_at:'2035-09-10T18:31:00Z'}],calls:['shift','create','write','proof']},
  {name:'changed duration is not a confirmation',status:409,write:'lost',receipt:[{...details,estimated_drive_minutes:41}],calls:['shift','create','write','proof']},
  {name:'changed distance is not a confirmation',status:409,write:'lost',receipt:[{...details,expected_km:'35.51'}],calls:['shift','create','write','proof']},
 ]
 for(const row of matrix){
  const calls=[]
  let args
  const p=new PostgrestClient('http://127.0.0.1:18499/rest/v1',{retry:false,fetch:async(url,request)=>{
   const uri=new URL(url)
   assert.equal(uri.hostname,'127.0.0.1')
   const relation=uri.pathname.split('/').at(-1)
   if(relation==='shifts'){
    calls.push('shift')
    assert.equal(uri.searchParams.get('id'),'eq.'+shift)
    if(row.shift==='offline')return Response.json({message:'Temporary roster problem'},{status:503})
    if(row.shift===null)return Response.json([])
    return Response.json([row.shift??current])
   }
   if(relation==='driver_task_details'){
    calls.push('proof')
    assert.equal(request.method,'GET')
    assert.equal(uri.searchParams.get('task_id'),'eq.'+task)
    return row.receipt==='offline'?Response.json({message:'Temporary detail read failure'},{status:503}):Response.json(row.receipt)
   }
   assert.equal(relation,'tasks')
   calls.push('cleanup')
   assert.equal(request.method,'DELETE')
   assert.equal(uri.searchParams.get('id'),'eq.'+task)
   return Response.json(row.cleanup??[{id:task}])
  }})
  const db={
   auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
   rpc:async(name,value)=>{
    if(name==='upt_current_session_context')return {data:[{id:actor,approved:true,account_blocked:false,is_owner:false,role:'admin',effective_role:'admin'}],error:null}
    if(name==='upt_is_admin')return {data:true,error:null}
    if(name==='upt_create_assigned_task'){
     calls.push('create')
     assert.deepEqual([value.p_event,value.p_workplace,value.p_user],[event,workplace,recipient],row.name)
     assert.equal(value.p_title,(row.fields?.direction==='dropoff'?'Afzetten':'Ophalen')+' · Fixture passenger',row.name)
     return row.create??{data:task,error:null}
    }
    assert.equal(name,'upt_set_driver_task_details')
    calls.push('write')
    args=value
    if(row.write==='throw')throw new Error('Temporary driver details connection failure')
    return {data:null,error:row.write==='rejected'?{code:'23514'}:row.write==='lost'?{code:'unavailable'}:null}
   },
   from:p.from.bind(p),
  }
  const input=action('createDriverTransportTask',{...fields,...row.fields})
  let providerLookups=0
  const result=await finalCrewActionResponse(input.request,db,input.id,()=>{providerLookups++;return ''})
  assert.equal(providerLookups,0,row.name)
  assert.equal(result.status,row.status,row.name)
  assert.deepEqual(calls,row.calls??['shift','create','write'],row.name)
  if(row.code)assert.deepEqual(await result.json(),{value:encode({code:row.code},new FormData()),refresh:false},row.name)
  if(row.status===503)assert.equal((await result.json()).code,'action_unavailable',row.name)
  if(row.status===409){
   assert.deepEqual(await result.json(),{code:'driver_trip_unconfirmed',error:'Opslag niet bevestigd. Controleer Taken vóór je opnieuw probeert.'},row.name)
   assert.equal(result.headers.get('cache-control'),'private, no-store',row.name)
  }
  if(args)assert.deepEqual(args,{p_task:task,p_direction:row.fields?.direction??'pickup',p_passenger_name:'Fixture passenger',
   p_passenger_phone:'+32 fixture',p_address:'Fixture street 1',p_scheduled_at:'2035-09-10T18:30:00.000Z',
   p_estimated_drive_minutes:40,p_notify_at:'2035-09-10T17:35:00.000Z',p_expected_km:35.5,
   p_guestlist_entry:row.fields?.guestlist_entry_id??null},row.name)
 }
})

test('native planner refuses an unacknowledged roster snapshot or a partial row and accepts a fresh complete selection',async()=>{
 for(const relation of ['event_members','event_availability','shifts'])for(const receipt of [
  {data:[{user_id:recipient},{user_id:other}]},{data:null,error:null},{data:[{user_id:recipient},null],error:null},
  {data:[{user_id:recipient},{other_id:other}],error:null},
 ]){
  const desk=fixture({role:'responsible_lead'})
  const read=desk.db.from
  desk.db.from=name=>{
   if(name!==relation)return read(name)
   const query={select:()=>query,eq:()=>query,neq:()=>query,in:()=>query,
    retry(value){assert.equal(value,false);return query},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return Promise.resolve(receipt)},
   }
   return query
  }
  const response=await submit(desk,'createTask',taskFields)
  assert.equal(response.status,503,relation)
  assert.equal((await response.json()).refresh,undefined)
  assert.deepEqual(desk.writes,[])
  assert.deepEqual(desk.storage,[])
 }
 const ready=fixture({role:'responsible_lead'})
 const result=await submit(ready,'createTask',taskFields)
 assert.equal(result.status,200)
 assert.equal((await result.json()).refresh,true)
 assert.deepEqual(ready.writes.map(({table})=>table),['upt_create_assigned_task','upt_assign_task'])
})

test('native task rejects conflicting single-value controls before eligibility or writes, then accepts a fresh staff selection',async()=>{
 for(const [name,value] of [
  ['event_id',other],['workplace_id',other],['title','Updated task name'],['description','Second editor note'],
  ['description',new File(['Fixture notes'],'task.txt',{type:'text/plain'})],
 ]){
  const f=fixture()
  const form={...taskFields,[name]:typeof value==='string'?[taskFields[name],value]:value}
  const response=await submit(f,'createTask',form)
  assert.equal(response.status,422,name)
  assert.deepEqual(f.reads,[],name)
  assert.deepEqual(f.writes,[],name)
 }
 const f=fixture()
 const result=await submit(f,'createTask',{...taskFields,description:'Updated task notes'})
 assert.equal(result.status,200)
 assert.equal(f.writes[0].data.p_description,'Updated task notes')
 assert.equal(f.writes.length,2,'repeated staff selections retain one assignment per eligible person')
})

test('native briefing rejects stale scalar/document choices before lookups and verifies the exact personal recipient',async()=>{
 const source={event_id:event,workplace_id:workplace,user_id:recipient,id:instruction,title:'Briefing',body:'Instructions'}
 const pdf=new File(['Fixture notes'],'briefing.txt',{type:'text/plain'})
 for(const [operation,fields] of [
  ['createBriefing',['event_id','workplace_id','title','body','briefing_document']],
  ['createPersonalInstruction',['event_id','workplace_id','user_id','title','body','briefing_document']],
  ['updateBriefing',['id','title','body','briefing_document']],
  ['updatePersonalInstruction',['id','title','body','briefing_document']],
 ])for(const field of fields){
  const desk=fixture()
  const values=field==='briefing_document'?[pdf,pdf]:[source[field],other]
  assert.equal((await submit(desk,operation,{...source,[field]:values})).status,422,operation+' '+field)
  assert.deepEqual(desk.reads,[],operation+' '+field)
  assert.deepEqual(desk.writes,[])
  assert.deepEqual(desk.storage,[])
 }
 const wrong=fixture({member:'wrong'})
 assert.equal((await submit(wrong,'createPersonalInstruction',source)).status,422)
 assert.deepEqual(wrong.writes,[])
 const retry=fixture()
 assert.equal((await submit(retry,'createPersonalInstruction',source)).status,200)
 assert.equal(retry.writes[0].data.user_id,recipient)
})


test('native briefing treats an empty file input as no attachment, not as a second selection',async()=>{
 const desk=fixture()
 const response=await submit(desk,'createBriefing',{event_id:event,title:'Fixture briefing',body:'Replacement body',
  briefing_document:new File([],'empty.txt',{type:'text/plain'})})
 assert.equal(response.status,200)
 assert.equal(desk.writes.length,1)
 assert.deepEqual(desk.storage,[])
})
