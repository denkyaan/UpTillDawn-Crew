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
const {createTask,removeTaskAssignment}=await import('../lib/actions/uptilldawn.ts').finally(()=>hook.deregister())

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

function fixture(t,{role='admin',receipt=offline,read=ok(row),created=ok(task),eligible=true,active=true,responsible=true,available=true}={}){
 const calls=[],effects=[]
 globalThis.taskOriginalFixture={effects,db:{
  auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
  rpc:async(name,args)=>{
   if(name==='upt_current_profile')return ok([{approved:true,role}])
   if(name==='upt_current_effective_role')return ok(role)
   calls.push([name,args])
   if(name==='upt_feature_allowed')return ok(true)
   if(name==='upt_create_assigned_task')return created
   assert.equal(name,'upt_assign_task')
   return receipt
  },
  from:table=>{
   const filters=[]
   const query={
    select:()=>query,
    eq:(column,value)=>{filters.push([column,value]);return query},
    neq:(column,value)=>{filters.push([column,value]);return query},
    in:(column,value)=>{filters.push([column,value]);return query},
    retry:enabled=>{assert.equal(enabled,false);return query},
    abortSignal:signal=>{assert.equal(signal.aborted,false);return query},
    single:async()=>{
     assert.equal(table,'workplaces')
     assert.deepEqual(filters,[['id',workplace]])
     return ok({event_id:event,is_active:active})
    },
    maybeSingle:async()=>{
     if(table==='responsible_assignments')return ok(responsible?{workplace_id:workplace}:null)
     if(table==='tasks')return ok({id:task})
     assert.equal(table,'task_assignments')
     calls.push(['assignment_read',filters])
     return read
    },
    then:(resolve,reject)=>{
     assert.ok(['event_members','event_availability','shifts'].includes(table))
     assert.deepEqual(filters.at(-1),['user_id',[first,second]])
     const include=table==='shifts'?eligible:table==='event_availability'?available:true
     return Promise.resolve(ok((include?[first,second]:[first]).map(user_id=>({user_id})))).then(resolve,reject)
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

function removalFixture(t,{role='admin',read=ok({id:assignment,tasks:{event_id:event,workplace_id:workplace}}),
 responsibility=ok({workplace_id:workplace}),feature=ok(true),removed=ok(null)}={}){
 const calls=[],effects=[]
 t.mock.method(console,'error',()=>{})
 t.mock.method(globalThis,'fetch',()=>{throw Error('Network forbidden in this fixture')})
 globalThis.taskOriginalFixture={effects,db:{
  auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},
  rpc:async(name,args)=>{
   if(name==='upt_current_profile')return ok([{approved:true,account_blocked:false,role}])
   if(name==='upt_current_effective_role')return ok(role)
   calls.push([name,args])
   if(name==='upt_feature_allowed')return feature
   assert.equal(name,'upt_remove_task_assignment')
   return removed
  },
  from:table=>{
   const filters=[]
   const query={
    select(fields){calls.push(['select',table,fields]);return query},
    eq(key,value){filters.push([key,value]);return query},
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
