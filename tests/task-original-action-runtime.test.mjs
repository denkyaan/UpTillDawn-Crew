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
const {createTask}=await import('../lib/actions/uptilldawn.ts').finally(()=>hook.deregister())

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
