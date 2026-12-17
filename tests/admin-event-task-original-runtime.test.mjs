import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const context='globalThis.adminEventTaskFixture'
const stubs={
 'server-only':'export {}',
 'next/cache':'export const revalidatePath=path=>'+context+'.effects.push(path)',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>'+context+'.actor',
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+context+'.db',
}
const hook=registerHooks({resolve(id,s,next){
 if(stubs[id])return {url:'data:text/javascript,'+encodeURIComponent(stubs[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,s)
 return next(id,s)
}})
const {updateAssignment,editEventTask}=await import('../lib/migration/generated/app___app___admin__management__event-tasks__page.ts').finally(()=>hook.deregister())
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [task,event,member,assignment]=[1,2,3,4].map(id)
const edits={task_id:task,title:'  Crew arrival  ',description:'  Keep spacing  '}
const remove={operation:'remove',assignment_id:assignment}
const ok=data=>({data,error:null})
function form(fields){const f=new FormData();for(const [k,v] of Object.entries(fields))f.set(k,v);return f}
const routes=['/admin/management/event-tasks','/portals/administration/modules/tasks','/tasks']
function fixture(t,{actor={realIsAdmin:true,approved:true},assignmentRow={id:assignment,tasks:{event_id:event}},taskRow={id:task,event_id:event},
 assignmentRecovery={id:assignment,task_id:task,user_id:member},reply=ok(null)}={}){
 const reads=[],writes=[],effects=[]
 globalThis.adminEventTaskFixture={actor,effects,db:{
  async rpc(name,args){writes.push([name,args]);if(reply instanceof Error)throw reply;return reply},
  from(table){
   const filters=[]
   let columns
   const q={select(value){columns=value;return q},eq(k,v){filters.push([k,v]);return q},
    retry(v){assert.equal(v,false);return q},abortSignal(s){assert.equal(s.aborted,false);return q},
    async maybeSingle(){
     reads.push({table,columns,filters})
     return ok(table==='tasks'?taskRow:filters[0][0]==='id'?assignmentRow:assignmentRecovery)
    },
   }
   return q
  },
 }}
 t.after(()=>delete globalThis.adminEventTaskFixture)
 return {reads,writes,effects}
}

test('original event-task removal distinguishes an unknown result from rejection and never refreshes or replays it',async t=>{
 for(const reply of [ok(undefined),ok(true),Error('lost response'),{error:{code:'FETCH_ERROR'}}]){
  const f=fixture(t,{reply})
  await assert.rejects(updateAssignment(form(remove)),{cause:'task_removal_unconfirmed'})
  assert.deepEqual(f.writes,[['upt_remove_task_assignment',{p_assignment:assignment}]])
  assert.deepEqual(f.effects,[])
 }
 const rejected=fixture(t,{reply:{data:null,error:{code:'P0001'}}})
 await assert.rejects(updateAssignment(form(remove)),/Task assignment update failed/)
 assert.deepEqual(rejected.effects,[])
 const confirmed=fixture(t)
 assert.deepEqual(await updateAssignment(form(remove)),{saved:true})
 assert.deepEqual(confirmed.effects,routes)
})

test('original event-task writes reject blocked actors, invalid form input and unconfirmed event rows',async t=>{
 for(const actor of [null,{approved:true,realIsAdmin:false},{approved:false,realIsAdmin:true},{approved:true,realIsAdmin:true,account_blocked:true}]){
  const f=fixture(t,{actor})
  await assert.rejects(updateAssignment(form(remove)),/Admin authorization required/)
  await assert.rejects(editEventTask(form(edits)),/Admin authorization required/)
  assert.deepEqual([f.writes,f.reads,f.effects],[[],[],[]])
 }
 const f=fixture(t,{assignmentRow:{id:id(99),tasks:{event_id:event}},taskRow:{id:task,event_id:null}})
 await assert.rejects(updateAssignment(form({...remove,assignment_id:'bad'})),/Invalid assignment/)
 await assert.rejects(editEventTask(form({...edits,title:' '})),/Invalid task details/)
 await assert.rejects(updateAssignment(form(remove)),/Event task required/)
 await assert.rejects(updateAssignment(form({task_id:task,user_id:member})),/Event task required/)
 assert.deepEqual(f.writes,[])
 assert.equal(f.reads.length,2)
})

test('original event-task assignment recovers only the requested member; edit recovers only the exact saved fields',async t=>{
 const g=fixture(t,{reply:Error('connection lost')})
 assert.deepEqual(await updateAssignment(form({task_id:task,user_id:member})),{saved:true})
 assert.deepEqual(g.writes,[['upt_assign_task',{p_task:task,p_user:member}]])
 assert.deepEqual(g.reads.at(-1).filters,[['task_id',task],['user_id',member]])
 assert.deepEqual(g.effects,routes)
 const bad=fixture(t,{reply:ok(null),assignmentRecovery:{id:assignment,task_id:task,user_id:id(90)}})
 await assert.rejects(updateAssignment(form({task_id:task,user_id:member})),{cause:'task_save_unconfirmed'})
 assert.equal(bad.writes.length,1)
 assert.deepEqual(bad.effects,[])
 const exact={id:task,event_id:event,title:'Crew arrival',description:edits.description}
 const h=fixture(t,{reply:Error('connection lost'),taskRow:exact})
 assert.deepEqual(await editEventTask(form(edits)),{saved:true})
 assert.deepEqual(h.writes,[['upt_admin_update_event_task',{p_task:task,p_title:exact.title,p_description:exact.description}]])
 assert.deepEqual(h.reads.map(r=>r.filters),[[['id',task]]])
 assert.deepEqual(h.effects,routes)
 const wrong=fixture(t,{reply:ok(id(99)),taskRow:{...exact,description:'different'}})
 await assert.rejects(editEventTask(form(edits)),{cause:'task_save_unconfirmed'})
 assert.equal(wrong.writes.length,1)
 assert.deepEqual(wrong.effects,[])
})
