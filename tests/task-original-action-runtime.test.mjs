import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const context='globalThis.taskOriginalFixture'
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
const {createTask,removeTaskAssignment,createDriverTransportTask}=await import('../lib/actions/uptilldawn.ts').finally(()=>hook.deregister())

const key=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,event,workplace,task,first,second,assignment]=[1,2,3,4,5,6,7].map(key)
const ok=data=>({data,error:null})
const offline={error:{code:'FETCH_ERROR'}}
const row={id:assignment,task_id:task,user_id:second}
const input=(desk,includeSecond=true)=>{
 const fd=new FormData()
 fd.set('event_id',event)
 if(desk)fd.set('workplace_id',desk)
 fd.set('title','Fixture task')
 fd.append('user_id',first)
 if(includeSecond){fd.append('user_id',second);fd.append('user_id',second)}
 return fd
}

function fixture(t,{role='admin',receipt=offline,read=ok(row),created=ok(task),eligible=true,active=true,responsible=true,available=true,readAudience,readScope}={}){
 const calls=[],effects=[]
 globalThis.taskOriginalFixture={effects,db:{
  auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
  rpc:(name,args)=>{
   if(name==='upt_current_profile')return ok([{approved:true,role}])
   if(name==='upt_current_effective_role')return ok(role)
   calls.push([name,args])
   if(name==='upt_feature_allowed')return readScope?readScope('feature',ok(true)):ok(true)
   if(name==='upt_create_assigned_task')return created
   assert.equal(name,'upt_assign_task')
   return receipt
  },
  from:table=>{
   const filters=[]
   let readSignal,retryMode
   const query={
    select:()=>query,
    eq:(column,value)=>{filters.push([column,value]);return query},
    neq:(column,value)=>{filters.push([column,value]);return query},
    in:(column,value)=>{filters.push([column,value]);return query},
    retry:enabled=>{assert.equal(enabled,false);retryMode=enabled;return query},
    abortSignal:signal=>{assert.equal(signal.aborted,false);readSignal=signal;return query},
    single:()=>{
     assert.equal(table,'workplaces')
     assert.deepEqual(filters,[['id',workplace]])
     const answer=ok({id:workplace,event_id:event,is_active:active})
     return readScope?readScope(table,answer):answer
    },
    maybeSingle:()=>{
     if(table==='responsible_assignments'){
      const answer=ok(responsible?{workplace_id:workplace}:null)
      return readScope?readScope(table,answer):answer
     }
     if(table==='tasks')return ok({id:task})
     assert.equal(table,'task_assignments')
     calls.push(['assignment_read',filters])
     return read
    },
    then:(resolve,reject)=>{
     assert.ok(['event_members','event_availability','shifts'].includes(table))
     assert.deepEqual(filters.at(-1),['user_id',[first,second]])
     const include=table==='shifts'?eligible:table==='event_availability'?available:true
     const normal=ok((include?[first,second]:[first]).map(user_id=>({user_id})))
     return Promise.resolve(readAudience?readAudience(table,{signal:readSignal,retryMode,normal}):normal).then(resolve,reject)
    },
    delete:()=>{calls.push(['delete',table]);return query},
   }
   return query
  }
 }}
 t.after(()=>delete globalThis.taskOriginalFixture)
 return {calls,effects}
}
test('original task form preserves a multi-recipient task after lost response and confirms exact signed read',async t=>{
 const f=fixture(t)
 await createTask(input())
 assert.deepEqual(f.calls,[
  ['upt_create_assigned_task',{p_event:event,p_workplace:null,p_user:first,p_title:'Fixture task',p_description:''}],
  ['upt_assign_task',{p_task:task,p_user:second}],
  ['assignment_read',[['task_id',task],['user_id',second]]],
 ])
 assert.deepEqual(f.effects,['/tasks'])
})
test('original task form refuses mismatched proof without deleting, marking success or replaying',async t=>{
 const f=fixture(t,{read:ok({...row,user_id:first})})
 await assert.rejects(createTask(input()),/Opslag niet bevestigd/)
 assert.deepEqual(f.calls.map(([name])=>name),['upt_create_assigned_task','upt_assign_task','assignment_read'])
 assert.deepEqual(f.effects,[])
})
test('original task form preserves responsible workplace and availability checks before a create',async t=>{
 for(const [options,desk,message] of [
  [{},undefined,/Kies je toegewezen werkplek/],
  [{active:false},workplace,/Werkplek niet gevonden/],
  [{responsible:false},workplace,/eigen toegewezen werkplek/],
  [{available:false},workplace,/hebben aangeduid/],
  [{eligible:false},workplace,/personeel dat aan jouw werkplek/],
 ]){
  const f=fixture(t,{role:'responsible_lead',...options})
  await assert.rejects(createTask(input(desk)),message)
  assert.ok(!f.calls.some(([name])=>name==='upt_create_assigned_task'||name==='delete'))
  assert.deepEqual(f.effects,[])
 }
 const f=fixture(t,{role:'responsible_lead',receipt:ok(assignment)})
 await createTask(input(workplace))
 assert.equal(f.calls.find(([name])=>name==='upt_create_assigned_task')[1].p_workplace,workplace)
 assert.deepEqual(f.effects,['/tasks'])
})

test('a task stays in the form when a workplace reply does not match the selected assignment',async t=>{
 for(const [stage,answer,message] of [
  ['workplaces',ok({id:first,event_id:event,is_active:true}),/Werkplek niet gevonden/],
  ['workplaces',ok(null),/Werkplek niet gevonden/],
  ['responsible_assignments',ok({workplace_id:first}),/eigen toegewezen werkplek/],
 ]){
  const f=fixture(t,{role:'responsible_lead',readScope:(source,normal)=>source===stage?answer:normal})
  const form=input(workplace),original=[...form]
  await assert.rejects(createTask(form),message)
  assert.deepEqual([...form],original)
  assert.deepEqual(f.calls,[])
  assert.deepEqual(f.effects,[])
 }
})

test('an original task with no selected staff never starts an assignment or loses form data',async t=>{
 const f=fixture(t),form=input()
 form.delete('user_id')
 const original=[...form]
 await assert.rejects(createTask(form),/Selecteer minstens één medewerker/)
 assert.deepEqual([...form],original)
 assert.deepEqual(f.calls,[])
 assert.deepEqual(f.effects,[])
})

function removalFixture(t,{role='admin',read=ok({id:assignment,tasks:{event_id:event,workplace_id:workplace}}),
 responsibility=ok({workplace_id:workplace}),feature=ok(true),removed=ok(null)}={}){
 const calls=[],effects=[]
 t.mock.method(console,'error',()=>{})
 t.mock.method(globalThis,'fetch',()=>{throw Error('Network forbidden in this fixture')})
 globalThis.taskOriginalFixture={effects,db:{
  auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
  rpc:(name,args)=>{
   if(name==='upt_current_profile')return ok([{approved:true,account_blocked:false,role}])
   if(name==='upt_current_effective_role')return ok(role)
   calls.push([name,args])
   assert.ok(['upt_feature_allowed','upt_remove_task_assignment'].includes(name))
   return {retry(enabled){assert.equal(enabled,false);return this},abortSignal(signal){assert.ok(signal instanceof AbortSignal);assert.equal(signal.aborted,false);return Promise.resolve(name==='upt_feature_allowed'?feature:removed)}}
  },
  from:table=>{
   const filters=[]
   const query={
    select(fields){calls.push(['select',table,fields]);return query},
    eq(key,value){filters.push([key,value]);return query},
    retry(enabled){assert.equal(enabled,false);return query},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);assert.equal(signal.aborted,false);return query},
    async single(){
     assert.equal(table,'task_assignments')
     assert.deepEqual(filters,[['id',assignment]])
     return read
    },
    async maybeSingle(){
     assert.equal(table,'responsible_assignments')
     assert.deepEqual(filters,[['event_id',event],['workplace_id',workplace],['user_id',actor]])
     return responsibility
    }
   }
   return query
  },
 }}
 t.after(()=>delete globalThis.taskOriginalFixture)
 return {calls,effects,run:()=>{
  const form=new FormData()
  form.set('assignment_id',assignment)
  return removeTaskAssignment(form)
 }}
}

test('original admin removes the confirmed assignment once, then refreshes Tasks',async t=>{
 const f=removalFixture(t)
 await f.run()
 assert.deepEqual(f.calls,[
  ['select','task_assignments','id,tasks(event_id,workplace_id)'],
  ['upt_remove_task_assignment',{p_assignment:assignment}],
 ])
 assert.deepEqual(f.effects,['/tasks'])
})

test('original responsible removes only after existing workplace and feature checks',async t=>{
 const f=removalFixture(t,{role:'responsible_lead'})
 await f.run()
 assert.deepEqual(f.calls,[
  ['select','task_assignments','id,tasks(event_id,workplace_id)'],
  ['select','responsible_assignments','workplace_id'],
  ['upt_feature_allowed',{p_feature:'tasks',p_event:event,p_workplace:workplace}],
  ['upt_remove_task_assignment',{p_assignment:assignment}],
 ])
 assert.deepEqual(f.effects,['/tasks'])
})

for(const [label,options,expected] of [
 ['ordinary crew',{role:'staff'},/Geen toegang/],
 ['unavailable task lookup',{read:offline},/Opslaan mislukt/],
 ['missing task lookup',{read:ok(null)},/promotiebeheer/],
 ['different assignment lookup',{read:ok({id:first,tasks:{event_id:event,workplace_id:workplace}})},/promotiebeheer/],
 ['promotion task',{read:ok({id:assignment,tasks:{event_id:null,workplace_id:null}})},/promotiebeheer/],
 ['responsible without workplace',{role:'responsible_lead',read:ok({id:assignment,tasks:{event_id:event,workplace_id:null}})},/eigen toegewezen werkplek/],
 ['missing responsible assignment',{role:'responsible_lead',responsibility:ok(null)},/eigen toegewezen werkplek/],
 ['wrong responsible workplace',{role:'responsible_lead',responsibility:ok({workplace_id:first})},/eigen toegewezen werkplek/],
 ['unreadable responsible assignment',{role:'responsible_lead',responsibility:offline},/Opslaan mislukt/],
 ['feature disabled',{role:'responsible_lead',feature:ok(false)},/voor jouw rol/],
]){
 test('original task-assignment removal stops at '+label+' without submitting a change',async t=>{
  const f=removalFixture(t,options)
  await assert.rejects(f.run(),expected)
  assert.equal(f.calls.filter(([method])=>method==='upt_remove_task_assignment').length,0)
  assert.deepEqual(f.effects,[])
 })
}

for(const [label,result,message] of [
 ['rejected',{data:null,error:{code:'P0001'}},/kon niet worden verwijderd/],
 ['interrupted',offline,/Verwijdering niet bevestigd/],
 ['unexpected body',ok({removed:true}),/Verwijdering niet bevestigd/],
]){
 test('original task-assignment removal never refreshes or replays an '+label+' write',async t=>{
  const f=removalFixture(t,{removed:result})
  await assert.rejects(f.run(),message)
  assert.equal(f.calls.filter(([method])=>method==='upt_remove_task_assignment').length,1)
  assert.deepEqual(f.effects,[])
 })
}

test('original task form preserves the event chosen from a stale workplace selection',async t=>{
 const f=fixture(t),form=input(workplace)
 form.set('event_id',second)
 await assert.rejects(createTask(form),/gekozen werkplek hoort niet meer bij dit evenement/)
 assert.deepEqual(f.calls,[])
 assert.deepEqual(f.effects,[])
})

for(const mode of ['confirmed','recovered','rejected','uncertain','unconfirmed-cleanup']){
 test('original task attachment batch preserves the right files on '+mode,async t=>{
  const f=fixture(t),db=globalThis.taskOriginalFixture.db
  const existingFrom=db.from
  const attached=[],uploads=[],removed=[],metadataDeletes=[],taskDeletes=[]
  t.mock.method(globalThis,'fetch',()=>{throw Error('Network forbidden in this fixture')})
  db.storage={from(bucket){
   assert.equal(bucket,'work-media')
   return {
    upload:async(path,body,options)=>{
     assert.equal(options.upsert,false)
     assert.equal(await body.text(),'synthetic instructions '+uploads.length)
     uploads.push(path)
     return ok(null)
    },
    remove:async paths=>{removed.push(...paths);return ok(null)},
   }
  }}
  db.from=table=>{
   if(table==='tasks'){
    const query={delete:()=>query,eq:(column,value)=>{assert.equal(column,'id');taskDeletes.push(value);return query},
     select:()=>query,retry:()=>query,abortSignal:()=>query,maybeSingle:async()=>ok({id:task})}
    return query
   }
   if(table!=='work_attachments')return existingFrom(table)
   let deletion=false
   const filters=[]
   const query={
    select:()=>query,
    eq:(column,value)=>{filters.push([column,value]);return query},
    retry:enabled=>{assert.equal(enabled,false);return query},
    abortSignal:signal=>{assert.equal(signal.aborted,false);return query},
    insert:async row=>{
     assert.equal(row.task_id,task)
     assert.equal(row.uploaded_by,actor)
     assert.equal(row.storage_path,uploads.at(-1))
     attached.push(row.storage_path)
     if(attached.length===1||mode==='confirmed')return ok(null)
     return ['uncertain','recovered'].includes(mode)?offline:{error:{code:'23514'}}
    },
    maybeSingle:async()=>{
     assert.ok(['uncertain','recovered'].includes(mode))
     assert.deepEqual(filters,[['task_id',task],['storage_path',uploads[1]],['uploaded_by',actor]])
     return ok(mode==='recovered'?{id:assignment,task_id:task,storage_path:uploads[1],uploaded_by:actor,mime_type:'text/plain'}:null)
    },
    delete:()=>{deletion=true;return query},
    in:(column,paths)=>{assert.equal(column,'storage_path');metadataDeletes.push(...paths);return query},
    then:(resolve,reject)=>{
     const answer=deletion?(mode==='unconfirmed-cleanup'?offline:ok([{storage_path:uploads[0]}])):
      {count:0,error:null}
     return Promise.resolve(answer).then(resolve,reject)
    },
   }
   return query
  }
  const form=input()
  for(let i=0;i<2;i++)form.append('photos',new File(['synthetic instructions '+i],'details-'+i+'.txt',{type:'text/plain'}))
  if(['confirmed','recovered'].includes(mode)){
   assert.deepEqual(await createTask(form),{saved:true})
   assert.deepEqual(f.effects,['/tasks'])
  }else{
   await assert.rejects(createTask(form),['uncertain','unconfirmed-cleanup'].includes(mode)?{name:'WorkAttachmentUnconfirmed'}:/Media koppelen mislukt/)
   assert.deepEqual(f.effects,[])
  }
  assert.equal(uploads.length,2)
  assert.deepEqual(attached,uploads)
  assert.equal(f.calls.filter(([name])=>name==='upt_create_assigned_task').length,1)
  assert.deepEqual(taskDeletes,mode==='rejected'?[task]:[])
  assert.deepEqual(metadataDeletes,['confirmed','recovered','uncertain'].includes(mode)?[]:[uploads[0]])
  assert.deepEqual(removed,mode==='rejected'?[uploads[1],uploads[0]]:mode==='unconfirmed-cleanup'?[uploads[1]]:[])
 })
}

test('original task stops a stalled crew availability check without a late assignment',async t=>{
 const started=Promise.withResolvers(),release=Promise.withResolvers(),readSignals=[]
 const f=fixture(t,{readAudience:(table,details)=>{
  readSignals.push(details)
  if(table==='event_availability'){started.resolve(details);return release.promise.then(()=>details.normal)}
  return details.normal
 }})
 t.mock.timers.enable({apis:['setTimeout']})
 const saved=createTask(input())
 const transport=await started.promise
 try{
  assert.equal(transport.retryMode,false)
  t.mock.timers.tick(3500)
  await assert.rejects(saved,/De aanvraag kon niet worden verwerkt/)
  assert.equal(transport.signal?.aborted,true)
 }finally{
  release.resolve()
  await saved.catch(()=>{})
  t.mock.timers.reset()
 }
 assert.equal(readSignals.length,2)
 assert.equal(readSignals[0].signal,readSignals[1].signal)
 assert.deepEqual(f.calls,[])
 assert.deepEqual(f.effects,[])
})

test('original task distinguishes missing eligible data from a failed audience check and writes neither',async t=>{
 for(const source of ['event_members','event_availability']){
  for(const unavailable of [false,true]){
   const f=fixture(t,{readAudience:(table,details)=>table!==source?details.normal:
     unavailable?{data:null,error:{code:'FETCH_ERROR'}}:ok([])})
   const message=unavailable?/Opslaan mislukt/:/Selecteer alleen toegevoegde medewerkers/
   await assert.rejects(createTask(input()),message)
   assert.deepEqual(f.calls,[])
   assert.deepEqual(f.effects,[])
  }
 }
})

for(const blocked of ['workplaces','responsible_assignments','feature','shifts']){
 test('original task stops a stalled '+blocked+' check before creating a task',async t=>{
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  let retries,signal,attempts=0
  const pause=(stage,normal)=>{
   if(stage!==blocked)return normal
   return {
    retry(value){retries=value;return this},
    abortSignal(value){signal=value;return this},
    then(resolve,reject){attempts++;started.resolve();return release.promise.then(()=>normal).then(resolve,reject)}
   }
  }
  const f=fixture(t,{role:'responsible_lead',receipt:ok(assignment),readScope:pause,
   readAudience:(name,d)=>name==='shifts'&&name===blocked
    ?(retries=d.retryMode,signal=d.signal,attempts++,started.resolve(),release.promise.then(()=>d.normal)):d.normal})
  t.mock.timers.enable({apis:['setTimeout']})
  const saved=createTask(input(workplace))
  await started.promise
  try{
   assert.equal(retries,false)
   assert.ok(signal instanceof AbortSignal)
   t.mock.timers.tick(3500)
   await assert.rejects(saved,/De aanvraag kon niet worden verwerkt/)
   assert.equal(signal.aborted,true)
  }finally{release.resolve();await saved.catch(()=>{});t.mock.timers.reset()}
  assert.equal(attempts,1)
  assert.ok(f.calls.every(([name])=>name==='upt_feature_allowed'))
  assert.deepEqual(f.effects,[])
 })
}

test('Original task rejects an obsolete event selection yet derives the owning event if only workplace is supplied',async t=>{
 const old=fixture(t,{role:'responsible_lead'})
 const stale=input(workplace)
 stale.set('event_id',task)
 await assert.rejects(createTask(stale),/hoort niet meer bij dit evenement/)
 assert.deepEqual(old.calls,[])
 assert.deepEqual(old.effects,[])
 const chosen=fixture(t,{role:'responsible_lead',receipt:ok(assignment)})
 const form=input(workplace)
 form.delete('event_id')
 await createTask(form)
 assert.deepEqual(chosen.calls.find(([name])=>name==='upt_create_assigned_task')?.[1],{
  p_event:event,p_workplace:workplace,p_user:first,p_title:'Fixture task',p_description:'',
 })
 assert.deepEqual(chosen.effects,['/tasks'])
})

test('Original manual Driver form stays editable unless the selected shift and exact trip are confirmed',async t=>{
 const id=key(41),guest=key(42)
 const schedule='2035-09-10T20:30',saved='2035-09-10T18:30:00Z',notice='2035-09-10T17:35:00Z'
 const shift={id,event_id:event,workplace_id:workplace,user_id:first,status:'confirmed',response_status:'accepted',
  workplaces:{name:'Driver'},events:{address:'Fixture venue'}}
 const proof={task_id:task,direction:'pickup',guestlist_entry_id:null,scheduled_at:saved,notify_at:notice,
  estimated_drive_minutes:40,expected_km:'35.50'}
 const values={shift_id:id,direction:'pickup',scheduled_at:schedule,address:' Fixture road 42 ',
  passenger_name:' Fixture artist ',passenger_phone:' 0470000000 ',manual_travel_minutes:'40',manual_route_km:'35.5'}
 const unavailable=/Opslag niet bevestigd/
 for(const scenario of [
  {name:'new confirmed pickup'},
  {name:'new confirmed dropoff with guest reference',patch:{direction:'dropoff',guestlist_entry_id:guest}},
  {name:'exact readback after an unknown receipt',write:offline,proof,calls:['shift','create','write','proof']},
  {name:'changed distance cannot confirm',write:offline,proof:{...proof,expected_km:'35.51'},calls:['shift','create','write','proof'],error:unavailable},
  {name:'changed task cannot confirm',write:offline,proof:{...proof,task_id:second},calls:['shift','create','write','proof'],error:unavailable},
  {name:'rejected write may remove only the exact new task',write:{data:null,error:{code:'23514'}},calls:['shift','create','write','cleanup'],error:/rit is geweigerd/},
  {name:'unknown cleanup must not imply a rejected sale or trip',write:{data:null,error:{code:'23514'}},cleanup:ok(null),calls:['shift','create','write','cleanup'],error:unavailable},
  {name:'unknown task creation must not start trip details',create:ok(null),calls:['shift','create'],error:unavailable},
  {name:'rejected task creation must not start trip details',create:{data:null,error:{code:'22023'}},calls:['shift','create'],error:/rit is geweigerd/},
  {name:'missing selected shift',shift:ok(null),calls:['shift'],error:/Driver-shift is niet beschikbaar/},
  {name:'cancelled selected shift',shift:ok({...shift,status:'cancelled'}),calls:['shift'],error:/Driver-shift is niet beschikbaar/},
  {name:'moved to another workplace job',shift:ok({...shift,workplaces:{name:'Backstage'}}),calls:['shift'],error:/alleen aan een Driver-shift/},
  {name:'disconnected event',shift:ok({...shift,events:null}),calls:['shift'],error:/Evenement niet gevonden/},
  {name:'shift read error',shift:{data:null,error:{code:'temporary',message:'Planning niet beschikbaar'}},calls:['shift'],error:/tijdelijk niet beschikbaar/},
  {name:'shift read aborted',shift:new Error('Local network interrupted'),calls:['shift'],error:/tijdelijk niet beschikbaar/},
  {name:'unavailable online route without contacting a provider',shift:ok({...shift,events:{address:''}}),patch:{use_online_route:'on'},calls:['shift'],returned:{code:'driver_route_unavailable'}},
  {name:'entered distance with too much precision',patch:{manual_route_km:'10.002'},calls:['shift'],error:/geldige handmatige reistijd/},
  {name:'unsupported duration',patch:{manual_travel_minutes:'1441'},calls:['shift'],error:/toegestane grenzen/},
  {name:'unsupported zero distance',patch:{manual_route_km:'0'},calls:['shift'],error:/toegestane grenzen/},
  {name:'unsupported overlong distance',patch:{manual_route_km:'2000.01'},calls:['shift'],error:/toegestane grenzen/},
 ]){
  const calls=[],effects=[]
  let args
  globalThis.taskOriginalFixture={effects,db:{
   auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
   rpc:(name,input)=>{
    if(name==='upt_current_profile')return ok([{approved:true,role:'admin'}])
    if(name==='upt_current_effective_role')return ok('admin')
    if(name==='upt_is_approved'||name==='upt_is_admin')return ok(true)
    if(name==='upt_create_assigned_task'){
     calls.push('create')
     assert.deepEqual([input.p_event,input.p_workplace,input.p_user],[event,workplace,first])
     assert.equal(input.p_title,(scenario.patch?.direction==='dropoff'?'Afzetten':'Ophalen')+' · Fixture artist')
     return scenario.create??ok(task)
    }
    assert.equal(name,'upt_set_driver_task_details')
    calls.push('write')
    args=input
    return scenario.write??ok(null)
   },
   from(table){
    let signed
    const q={select:()=>q,retry(value){assert.equal(value,false);return q},
     abortSignal(signal){assert.ok(signal instanceof AbortSignal);signed=signal;return q},
     eq(key,value){assert.equal(key,table==='driver_task_details'?'task_id':'id');assert.equal(value,table==='shifts'?id:task);return q},
     delete(){assert.equal(table,'tasks');return q},
     maybeSingle(){assert.ok(signed)
      if(table==='shifts'){
       calls.push('shift')
       if(scenario.shift instanceof Error)throw scenario.shift
       return scenario.shift??ok(shift)
      }
      if(table==='tasks'){calls.push('cleanup');return scenario.cleanup??ok({id:task})}
      assert.equal(table,'driver_task_details');calls.push('proof');return ok(scenario.proof??null)},
    }
    return q
   },
  }}
  const fd=new FormData()
  for(const [key,value] of Object.entries({...values,...scenario.patch}))fd.set(key,value)
  const original=[...fd]
  try{
   if(scenario.error)await assert.rejects(createDriverTransportTask(fd),scenario.error,scenario.name)
   else assert.deepEqual(await createDriverTransportTask(fd),scenario.returned,scenario.name)
  }finally{delete globalThis.taskOriginalFixture}
  assert.deepEqual([...fd],original,scenario.name)
  assert.deepEqual(calls,scenario.calls??['shift','create','write'],scenario.name)
  assert.deepEqual(effects,scenario.error||scenario.returned?[]:['/workplaces','/tasks'],scenario.name)
  if(args)assert.deepEqual(args,{p_task:task,p_direction:scenario.patch?.direction??'pickup',
   p_passenger_name:'Fixture artist',p_passenger_phone:'0470000000',p_address:'Fixture road 42',
   p_scheduled_at:'2035-09-10T18:30:00.000Z',p_estimated_drive_minutes:40,p_notify_at:'2035-09-10T17:35:00.000Z',
   p_expected_km:35.5,p_guestlist_entry:scenario.patch?.guestlist_entry_id},scenario.name)
 }
 t.after(()=>delete globalThis.taskOriginalFixture)
})

test('original task planner never assigns from unacknowledged or incomplete crew lists and accepts a fresh confirmed selection',async t=>{
 for(const source of ['event_members','event_availability','shifts'])for(const answer of [
  {data:[{user_id:first},{user_id:second}]},ok(null),ok({}),ok([null]),ok([{user_id:first},{}]),
 ]){
  const desk=fixture(t,{role:'responsible_lead',readAudience:(table,details)=>table===source?answer:details.normal})
  const draft=input(workplace),before=[...draft]
  await assert.rejects(createTask(draft),/De aanvraag kon niet worden verwerkt. Probeer opnieuw./)
  assert.deepEqual([...draft],before)
  assert.deepEqual(desk.calls.map(([rpc])=>rpc),['upt_feature_allowed'])
  assert.deepEqual(desk.effects,[])
 }
 const ready=fixture(t,{role:'responsible_lead',receipt:ok(assignment)})
 const result=await createTask(input(workplace))
 assert.deepEqual(result,{saved:true})
 assert.deepEqual(ready.calls.map(([rpc])=>rpc),['upt_feature_allowed','upt_create_assigned_task','upt_assign_task'])
 assert.deepEqual(ready.effects,['/tasks'])
})

test('Original task rejects stale duplicate single-value controls without altering the draft or assigning staff',async t=>{
 for(const [name,value] of [
  ['event_id',first],['workplace_id',first],['title','Updated task name'],['description','Second editor note'],
  ['description',new File(['Fixture notes'],'task.txt',{type:'text/plain'})],
 ]){
  const f=fixture(t,{receipt:ok(assignment)})
  const form=input(workplace)
  if(typeof value==='string')form.set('description','First editor note')
  form.append(name,value)
  const original=[...form]
  await assert.rejects(createTask(form),/Opslaan mislukt/,name)
  assert.deepEqual([...form],original)
  assert.deepEqual(f.calls,[],name)
  assert.deepEqual(f.effects,[],name)
 }
 const f=fixture(t,{receipt:ok(assignment)})
 const form=input(workplace)
 form.set('description','Updated notes after reopening the task')
 assert.deepEqual(await createTask(form),{saved:true})
 assert.equal(f.calls[0][1].p_description,'Updated notes after reopening the task')
 assert.deepEqual(f.effects,['/tasks'])
})
