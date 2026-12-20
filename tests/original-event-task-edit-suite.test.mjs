import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../lib/migration/generated/app___app___admin__management__event-tasks__page.ts',import.meta.url).href
const slot=Symbol.for('upt.fixture.eventPreparationTask')
const state='globalThis[Symbol.for("upt.fixture.eventPreparationTask")]'
const aliases={
 'server-only':'',
 'next/cache':'export const revalidatePath=path=>'+state+'.refresh.push(path)',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>'+state+'.actor',
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+state+'.db',
}
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL!==source)return next(id,context)
 if(Object.hasOwn(aliases,id))return {url:'data:text/javascript,'+encodeURIComponent(aliases[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const {editEventTask,updateAssignment}=await import(source).finally(()=>hook.deregister())

const id=n=>'d7600000-0000-4000-8000-'+String(n).padStart(12,'0')
const [task,person,assignment,event,actor,other]=[1,2,3,4,5,6].map(id)
const ok=data=>({data,error:null})
const refusal={data:null,error:{code:'23514'}}
const normal={id:actor,approved:true,realIsAdmin:true,isOwner:false,account_blocked:false}
const taskRow={id:task,event_id:event}
const assignmentRow={id:assignment,task_id:task,user_id:person,tasks:{event_id:event}}
const form=values=>{
 const f=new FormData()
 for(const [name,value] of Object.entries(values))if(value!==undefined)f.set(name,value)
 return f
}
const base={task_id:task,user_id:person,assignment_id:assignment,title:'  Check entrance route  ',description:' Replace sign after rehearsal '}

function fixture({user=normal,reads=[],receipt=ok(task)}={}){
 const sends=[],observed=[],refresh=[]
 const db={
  async rpc(name,args){
   sends.push([name,args])
   return typeof receipt==='function'?receipt():receipt
  },
  from(table){
   let fields,signal
   const filters={}
   const q={
    select(value){fields=value;return q},
    eq(key,value){filters[key]=value;return q},
    retry(value){assert.equal(value,false);return q},
    abortSignal(value){signal=value;return q},
    async maybeSingle(){
     assert.equal(signal.aborted,false)
     observed.push({table,fields,filters})
     assert.ok(reads.length,'only the necessary reads may be done')
     const next=reads.shift()
     return typeof next==='function'?next():next
    },
   }
   return q
  },
 }
 return {actor:user,db,sends,observed,refresh}
}
async function run(desk,operation,values=base,error){
 const f=form(values),before=[...f]
 globalThis[slot]=desk
 try{
  if(error)await assert.rejects(operation(f),error)
  else assert.deepEqual(await operation(f),{saved:true})
  assert.deepEqual([...f],before)
 }finally{delete globalThis[slot]}
}
const views=['/admin/management/event-tasks','/portals/administration/modules/tasks','/tasks']

test('Original task editor validates incomplete forms before any work and saves independently of whether description is left blank',async()=>{
 for(const patch of [
  {task_id:''},{task_id:undefined},{task_id:'no longer selected'},{title:undefined},{title:' '},
  {title:'T'.repeat(201)},{description:'D'.repeat(4001)},
 ]){
  const f=fixture()
  await run(f,editEventTask,{...base,...patch},/Invalid task details/)
  assert.deepEqual([f.sends,f.observed,f.refresh],[[],[],[]])
 }
 for(const fields of [{...base,description:undefined},{...base,title:'T'.repeat(200),description:'D'.repeat(4000)}]){
  const f=fixture()
  await run(f,editEventTask,fields)
  assert.deepEqual(f.sends,[['upt_admin_update_event_task',{p_task:task,p_title:fields.title.trim(),p_description:fields.description??''}]])
  assert.deepEqual(f.refresh,views)
 }
})

test('Original task editor preserves input and only refreshes on its exact persisted edit after a lost response',async()=>{
 const expected={...taskRow,title:base.title.trim(),description:base.description}
 const lost=()=>{throw new Error('Temporary fixture transport outage')}
 for(const [receipt,observed,error] of [
  [refusal,undefined,/Task update failed/],
  [lost,ok(expected),undefined],[lost,ok(null),{cause:'task_save_unconfirmed'}],
  [lost,ok({...expected,title:'Earlier text'}),{cause:'task_save_unconfirmed'}],
  [lost,ok({...expected,description:'Earlier text'}),{cause:'task_save_unconfirmed'}],
  [ok(other),ok({...expected,event_id:null}),{cause:'task_save_unconfirmed'}],
  [lost,lost,{cause:'task_save_unconfirmed'}],
 ]){
  const f=fixture({receipt,reads:observed===undefined?[]:[observed]})
  await run(f,editEventTask,base,error)
  assert.equal(f.sends.length,1)
  assert.deepEqual(f.observed,observed===undefined?[]:[{table:'tasks',fields:'id,event_id,title,description',filters:{id:task}}])
  assert.deepEqual(f.refresh,error?[]:views)
 }
})

test('Original event task assignment uses the intended event and person and never updates after a missing or doubtful record',async()=>{
 for(const [values,reads,receipt,error,expected] of [
  [base,[ok(taskRow),ok(assignmentRow)],ok(null),undefined,[['upt_assign_task',{p_task:task,p_user:person}]]],
  [base,[ok(taskRow)],refusal,/Task assignment update failed/,[['upt_assign_task',{p_task:task,p_user:person}]]],
  [base,[ok(taskRow),ok({...assignmentRow,user_id:other})],ok(null),{cause:'task_save_unconfirmed'},[['upt_assign_task',{p_task:task,p_user:person}]]],
  [base,[ok({...taskRow,event_id:null})],ok(null),/Event task required/,[]],
  [{...base,user_id:undefined},[],ok(null),/Invalid assignment input/,[]],
  [{...base,operation:'remove',assignment_id:undefined},[],ok(null),/Invalid assignment input/,[]],
  [{...base,operation:'remove'},[ok({...assignmentRow,tasks:null})],ok(null),/Event task required/,[]],
  [{...base,operation:'remove'},[ok(assignmentRow)],refusal,/Task assignment update failed/,[['upt_remove_task_assignment',{p_assignment:assignment}]]],
  [{...base,operation:'remove'},[ok(assignmentRow)],ok(null),undefined,[['upt_remove_task_assignment',{p_assignment:assignment}]]],
 ]){
  const f=fixture({reads:[...reads],receipt})
  await run(f,updateAssignment,values,error)
  assert.deepEqual(f.sends,expected)
  assert.equal(f.observed.length,reads.length)
  assert.deepEqual(f.refresh,error?[]:views)
 }
})
