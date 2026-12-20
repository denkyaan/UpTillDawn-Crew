import test from 'node:test'
import assert from 'node:assert/strict'
import {encode} from '../../lib/migration/wire.ts'
import {finalCrewActionResponse} from '../src/api/native-final-crew-actions.ts'

const key=n=>'71000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,event,workplace,first,second,task,briefing]=Array.from({length:7},(_,i)=>key(i+1))
const origin='https://fixture.invalid'
function request(action,fields,signal){
 const id='lib/actions/uptilldawn.ts#'+action
 const form=new FormData()
 for(const [name,value] of fields)form.append(name,value)
 const body=new FormData();body.set('_id',id);body.set('_args',JSON.stringify(encode([form],body)))
 return [new Request(origin+'/api/migration/actions',{method:'POST',headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','X-UpTillDawn-Action-Hint':id},body,signal}),id]
}
function fixture({unavailable=false,assignmentFails=false,assignmentUnknown=false,assignmentRead=null,cleanupId=task,creation={data:task,error:null},updateFails=false,role='admin',leadAssignment=true,featureAllowed=true,leadMembers=true,shiftUsers=[first,second],workplaceReply}={}){
 const changes=[],reads=[]
 const db={
  auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
  rpc:async(name,args)=>{
   if(name==='upt_current_session_context')return {data:[{id:actor,approved:true,role,effective_role:role,is_owner:false,account_blocked:false}],error:null}
   if(name==='upt_is_admin')return {data:role==='admin',error:null}
   if(name==='upt_feature_allowed'){reads.push([name,args]);return {data:featureAllowed,error:null}}
   if(name==='upt_create_assigned_task'){changes.push([name,args]);return creation}
   if(name==='upt_assign_task'){changes.push([name,args]);return assignmentUnknown?{data:null,error:{code:'FETCH_ERROR'}}:assignmentFails?{data:null,error:{code:'P0001'}}:{data:briefing,error:null}}
   assert.fail('Unexpected RPC: '+name)
  },
  from(table){
   let operation='read',filters=[],payload
   const q={
    select:()=>q,retry:()=>q,abortSignal:()=>q,eq:(key,value)=>{filters.push([key,value]);return q},
    in:(key,value)=>{filters.push([key,value]);return q},
    neq:(key,value)=>{filters.push(['!='+key,value]);return q},
    update(value){operation='update';payload=value;return q},
    insert(value){operation='insert';payload=value;return q},
    delete(){operation='delete';return q},
    maybeSingle:async()=>{
     if(operation==='delete'){
      changes.push([operation,table,payload,filters]);assert.equal(table,'tasks')
      return {data:cleanupId?{id:cleanupId}:null,error:null}
     }
     if(operation==='update'){
      changes.push([operation,table,payload,filters])
      return updateFails?{data:null,error:{code:'23514'}}:{data:{id:briefing,...payload},error:null}
     }
     reads.push([table,filters])
     if(table==='event_members')return {data:leadMembers?{event_id:event}:null,error:null}
     if(table==='responsible_assignments')return {data:leadAssignment?{workplace_id:workplace}:null,error:null}
     if(table==='briefings')return {data:{event_id:event,workplace_id:workplace},error:null}
     assert.equal(table,'task_assignments')
     return {data:assignmentRead,error:null}
    },
    single:async()=>{
     if(operation==='insert'){
      changes.push([operation,table,payload]); assert.equal(table,'briefings')
      return {data:{id:payload.id},error:null}
     }
     reads.push([table,filters])
     assert.ok(['workplaces','briefings'].includes(table))
     if(table==='workplaces'&&workplaceReply!==undefined)return workplaceReply
     return {data:{event_id:event,is_active:true,workplace_id:workplace},error:null}
    },
    then(resolve,reject){
     if(operation!=='read'){
      changes.push([operation,table,payload,filters])
      return Promise.resolve({error:operation==='update'&&updateFails?{message:'fixture unavailable'}:null}).then(resolve,reject)
     }
     reads.push([table,filters])
     if(table==='shifts')return Promise.resolve({data:shiftUsers.map(user_id=>({user_id})),error:null}).then(resolve,reject)
     assert.ok(['event_members','event_availability'].includes(table))
     const data=table==='event_availability'&&unavailable?[{user_id:first}]:[{user_id:first},{user_id:second}]
     return Promise.resolve({data,error:null}).then(resolve,reject)
    }
   };return q
  }
 }
 return {db,changes,reads}
}
const taskFields=[['event_id',event],['workplace_id',workplace],['title','  Tafel opbouwen  '],
 ['description','Materiaal klaarzetten'],['user_id',first],['user_id',first],['user_id',second]]
async function call(f,action,fields,signal){
 const [req,id]=request(action,fields,signal)
 return finalCrewActionResponse(req,f.db,id)
}
test('crew task writes exactly one assignment per available attendee in the workplace',async()=>{
 const f=fixture()
 assert.equal((await call(f,'createTask',taskFields)).status,200)
 assert.deepEqual(f.changes,[
  ['upt_create_assigned_task',{p_event:event,p_workplace:workplace,p_user:first,p_title:'Tafel opbouwen',p_description:'Materiaal klaarzetten'}],
  ['upt_assign_task',{p_task:task,p_user:second}]
 ])
 for(const table of ['event_members','event_availability'])assert.ok(f.reads.some(([name,filters])=>name===table&&filters.some(([field,value])=>field==='event_id'&&value===event)))
})
test('unavailable crew receives nothing; definitively rejected second assignment cleans up the incomplete task',async()=>{
 const f=fixture({unavailable:true})
 assert.equal((await call(f,'createTask',taskFields)).status,422)
 assert.deepEqual(f.changes,[])
 const w=fixture({assignmentFails:true})
 assert.equal((await call(w,'createTask',taskFields)).status,422)
 assert.deepEqual(w.changes.at(-1),['delete','tasks',undefined,[['id',task]]])
})
test('unknown assignment result with no confirmed row keeps the task and does not replay',async()=>{
 const f=fixture({assignmentUnknown:true})
 const response=await call(f,'createTask',taskFields)
 assert.equal(response.status,409)
 assert.equal((await response.json()).code,'task_save_unconfirmed')
 assert.deepEqual(f.changes.map(([op])=>op),['upt_create_assigned_task','upt_assign_task'])
 assert.deepEqual(f.reads.at(-1),['task_assignments',[['task_id',task],['user_id',second]]])
})
test('new briefing stays on its workplace event and an edit checks the exact briefing ID',async()=>{
 const f=fixture()
 const fields=[['title','  Crew briefing '],['body',' Veiligheidsinstructies lezen ']]
 assert.equal((await call(f,'createBriefing',[...fields,['workplace_id',workplace]])).status,200)
 const id=f.changes[0][2].id
 assert.match(id,/^[0-9a-f-]{36}$/)
 assert.deepEqual(f.changes,[['insert','briefings',{id,event_id:event,workplace_id:workplace,title:'Crew briefing',body:'Veiligheidsinstructies lezen',created_by:actor}]])
 const w=fixture({updateFails:true})
 assert.equal((await call(w,'updateBriefing',[...fields,['id',briefing]])).status,422)
 assert.deepEqual(w.reads,[['briefings',[['id',briefing]]]])
 assert.deepEqual(w.changes,[['update','briefings',{title:'Crew briefing',body:'Veiligheidsinstructies lezen'},[['id',briefing]]]])
})

test('a responsible lead assigns tasks only to available staff with a current shift at that workplace',async()=>{
 const f=fixture({role:'responsible_lead'})
 assert.equal((await call(f,'createTask',taskFields)).status,200)
 assert.deepEqual(f.reads.find(([name])=>name==='responsible_assignments')?.[1],
  [['event_id',event],['workplace_id',workplace],['user_id',actor]])
 assert.deepEqual(f.reads.find(([name])=>name==='upt_feature_allowed')?.[1],
  {p_feature:'tasks',p_event:event,p_workplace:workplace})
 assert.deepEqual(f.reads.find(([name])=>name==='shifts')?.[1],
  [['event_id',event],['workplace_id',workplace],['!=status','cancelled'],['user_id',[first,second]]])
 assert.deepEqual(f.changes.map(([op,args])=>[op,args.p_user]),[['upt_create_assigned_task',first],['upt_assign_task',second]])
})

for(const [description,options,fields,lastRead] of [
 ['no selected workplace',{},taskFields.filter(([name])=>name!=='workplace_id'),null],
 ['no lead assignment',{leadAssignment:false},taskFields,'responsible_assignments'],
 ['the tasks feature is unavailable',{featureAllowed:false},taskFields,'upt_feature_allowed'],
 ['a recipient has no current shift here',{shiftUsers:[first]},taskFields,'shifts'],
]){
 test('a responsible lead gets no partial task when '+description,async()=>{
  const f=fixture({role:'responsible_lead',...options})
  assert.equal((await call(f,'createTask',fields)).status,422)
  assert.deepEqual(f.changes,[])
  assert.equal(f.reads.at(-1)?.[0]??null,lastRead)
 })
}

for(const [description,options,status] of [
 ['assigned to the event with briefings enabled',{},200],
 ['not assigned to the event',{leadMembers:false},422],
 ['assigned but briefings are disabled',{featureAllowed:false},422],
]){
 test('briefing creation for a responsible lead '+description,async()=>{
  const f=fixture({role:'responsible_lead',...options})
  assert.equal((await call(f,'createBriefing',[['workplace_id',workplace],['title','Briefing'],['body','Parkeerplaatsen aanduiden']])).status,status)
  assert.deepEqual(f.reads.find(([name])=>name==='event_members')?.[1],
   [['event_id',event],['user_id',actor],['event_role',['responsible_lead','admin']]])
  assert.equal(f.changes.length,status===200?1:0)
  if(status===200)assert.equal(f.changes[0][2].event_id,event)
 })
}

test('a lost additional-assignment receipt is recovered only by the exact persisted task and crew member',async()=>{
 for(const [row,status] of [
  [{id:briefing,task_id:task,user_id:second},200],
  [{id:briefing,task_id:task,user_id:first},409],
  [{id:briefing,task_id:briefing,user_id:second},409],
  [{id:null,task_id:task,user_id:second},409],
 ]){
  const f=fixture({assignmentUnknown:true,assignmentRead:row})
  const response=await call(f,'createTask',taskFields)
  assert.equal(response.status,status,JSON.stringify(row))
  const result=await response.json()
  if(status===200)assert.deepEqual(result,{value:encode({saved:true},new FormData()),refresh:true})
  else assert.equal(result.code,'task_save_unconfirmed')
  assert.deepEqual(f.changes.map(([op])=>op),['upt_create_assigned_task','upt_assign_task'])
  assert.deepEqual(f.reads.at(-1),['task_assignments',[['task_id',task],['user_id',second]]])
 }
})

test('incomplete task removal must return the removed task before the route permits correction and retry',async()=>{
 for(const [cleanupId,status] of [[task,422],[briefing,409],[null,409]]){
  const f=fixture({assignmentFails:true,cleanupId})
  const response=await call(f,'createTask',taskFields)
  assert.equal(response.status,status,String(cleanupId))
  if(status===409)assert.equal((await response.json()).code,'task_save_unconfirmed')
  assert.deepEqual(f.changes.map(([op])=>op),['upt_create_assigned_task','upt_assign_task','delete'])
  assert.deepEqual(f.changes.at(-1),['delete','tasks',undefined,[['id',task]]])
  assert.equal(f.reads.some(([table])=>table==='task_assignments'),false)
 }
})

test('task creation distinguishes an uncertain first receipt from rejection and never assigns later crew in either case',async()=>{
 for(const [creation,status] of [
  [{data:null,error:{code:'23514'}},422],
  [{data:null,error:{code:'FETCH_ERROR'}},409],
  [{data:null,error:null},409],
 ]){
  const f=fixture({creation})
  const response=await call(f,'createTask',taskFields)
  assert.equal(response.status,status)
  if(status===409)assert.equal((await response.json()).code,'task_save_unconfirmed')
  assert.deepEqual(f.changes.map(([op])=>op),['upt_create_assigned_task'])
 }
 const f=fixture()
 assert.equal((await call(f,'createTask',taskFields.filter(([name,value])=>name!=='user_id'||value===first))).status,200)
 assert.deepEqual(f.changes.map(([op,args])=>[op,args.p_user]),[['upt_create_assigned_task',first]])
})

for(const blocked of ['upt_create_assigned_task','upt_assign_task'])test('leaving a new multi-recipient task cancels '+blocked+' and ignores a late receipt',async()=>{
 const active=new AbortController(),started=Promise.withResolvers(),reply=Promise.withResolvers()
 const f=fixture(),original=f.db.rpc
 f.db.rpc=(name,args)=>{
  if(name!==blocked)return original(name,args)
  f.changes.push([name,args])
  let retry,signal
  const q={
   retry(value){retry=value;return q},
   abortSignal(value){signal=value;return q},
   then(resolve,reject){started.resolve([retry,signal]);return reply.promise.then(resolve,reject)},
  }
  return q
 }
 const waiting=call(f,'createTask',taskFields,active.signal)
 const [retry,signal]=await started.promise
 active.abort()
 try{
  const result=await Promise.race([waiting,new Promise(resolve=>setImmediate(()=>resolve(null)))])
  assert.equal(result?.status,409)
  assert.equal((await result.json()).code,'task_save_unconfirmed')
  assert.equal(retry,false)
  assert.ok(signal instanceof AbortSignal)
  assert.equal(signal.aborted,true)
 }finally{
  reply.resolve({data:blocked==='upt_create_assigned_task'?task:briefing,error:null})
  await waiting
 }
 assert.deepEqual(f.changes.map(([op])=>op),blocked==='upt_create_assigned_task'?
  ['upt_create_assigned_task']:['upt_create_assigned_task','upt_assign_task'])
 assert.equal(f.reads.some(([name])=>name==='task_assignments'),false)
})

test('crew tasks reject unavailable or archived workplace settings and recover only on the current active workplace',async()=>{
 for(const [workplaceReply,status] of [
  [{data:null,error:null},422],
  [{data:null,error:{code:'503'}},503],
  [{data:{event_id:event,is_active:false},error:null},422],
  [{data:{event_id:briefing,is_active:true},error:null},422],
  [{data:{event_id:event,is_active:true},error:null},200],
 ]){
  const f=fixture({workplaceReply})
  assert.equal((await call(f,'createTask',taskFields)).status,status)
  assert.deepEqual(f.reads[0],['workplaces',[['id',workplace]]])
  if(status!==200){
   assert.equal(f.reads.length,1)
   assert.deepEqual(f.changes,[])
  }else{
   assert.equal(f.changes[0][1].p_event,event)
   assert.equal(f.changes[0][1].p_workplace,workplace)
  }
 }
})

test('event-wide briefing reads feature readiness for the selected event without inventing a workplace',async()=>{
 const fields=[['event_id',event],['title','General crew briefing'],['body','Review front of house plan']]
 for(const [featureAllowed,status] of [[false,422],[true,200]]){
  const f=fixture({role:'responsible_lead',featureAllowed})
  const response=await call(f,'createBriefing',fields)
  assert.equal(response.status,status)
  assert.deepEqual(f.reads,[
   ['event_members',[['event_id',event],['user_id',actor],['event_role',['responsible_lead','admin']]]],
   ['upt_feature_allowed',{p_feature:'briefings',p_event:event,p_workplace:undefined}],
  ])
  if(status===200)assert.equal(f.changes[0][2].workplace_id,null)
  else assert.deepEqual(f.changes,[])
 }
})
