import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const f='globalThis.__originalPromotionAssignmentFixture'
const imports={
 'server-only':'export {}',
 'next/cache':'export const revalidatePath=(...a)=>'+f+'.paths.push(...a)',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>'+f+'.actor',
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+f+'.db',
 '@/lib/actions/promotion-tasks':'export const removeGeneralPromotionAssignment=(...a)=>'+f+'.general(...a)',
}
const hook=registerHooks({resolve(id,ctx,next){
 if(imports[id])return {url:'data:text/javascript,'+encodeURIComponent(imports[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 return next(id,ctx)
}})
const {assignPromotionTask,removePromotionAssignment}=await import('../lib/migration/generated/app___app___portals__administration__promotion-tasks__page.ts').finally(()=>hook.deregister())

const id=n=>'40000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [task,crew,event,assignment,other]=[1,2,3,4,5].map(id)
const approvedActor={approved:true,realIsAdmin:true,isOwner:false,account_blocked:false}
function mock(t,{result={data:assignment,error:null},mismatch,delegated=false,actor=approvedActor,
 readError,scope='promotion',recordPatch={},hold,notify}={}){
 const reads=[],writes=[],paths=[],transport=[]
 const records={
  tasks:{id:mismatch==='tasks'?other:task,event_id:delegated?null:event},
  event_members:{user_id:mismatch==='event_members'?other:crew},
  task_assignments:{id:mismatch==='task_assignments'?other:assignment,task_id:task,portal_scope:scope},
  upt_visible_operational_profiles:{id:mismatch==='upt_visible_operational_profiles'?other:crew},
 }
 function query(table){
  const checks=[]
  const q={
   select(){return q},
   eq(key,value){checks.push([key,value]);return q},
   maybeSingle(){
    reads.push([table,checks])
    const selected={data:Object.hasOwn(recordPatch,table)?recordPatch[table]:records[table],error:readError===table?{code:'57014'}:null}
    if(!['task_assignments','tasks'].includes(table)||hold!==table)return Promise.resolve(selected)
    const result={
     retry(enabled){transport.push([table,'retry',enabled]);return result},
     abortSignal(signal){transport.push([table,'signal',signal]);return result},
     then(resolve){return new Promise(finish=>notify(()=>finish(selected))).then(resolve)},
    }
    return result
   }
  }
  return q
 }
 globalThis.__originalPromotionAssignmentFixture={actor,paths,general:async()=>writes.push(['general']),db:{
  from:query,
  rpc(name,args,options){
   if(name==='upt_visible_operational_profiles'){
    assert.deepEqual(options,{get:true})
    return query(name)
   }
   writes.push([name,args])
   const q={
    retry(enabled){assert.equal(enabled,false);transport.push([name,'retry',enabled]);return q},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);transport.push([name,'signal',signal]);return q},
    then(resolve,reject){return (hold===name?new Promise(finish=>notify(()=>finish(result))):
     result instanceof Error?Promise.reject(result):Promise.resolve(result)).then(resolve,reject)},
   }
   return q
  }
 }}
 t.after(()=>delete globalThis.__originalPromotionAssignmentFixture)
 return {reads,writes,paths,transport}
}
const args={assign:{task_id:task,user_id:crew},classify:{assignment_id:assignment,portal_scope:'promotion',operation:'classify'},remove:{assignment_id:assignment}}
const rpcs={assign:'upt_admin_assign_event_promotion_task',classify:'upt_admin_classify_event_task_assignment',remove:'upt_remove_task_assignment'}
const run=(action,fields={})=>{const fd=new FormData();for(const [k,v] of Object.entries({...args[action],...fields}))if(v!==undefined)fd.set(k,v);return (action==='remove'?removePromotionAssignment:assignPromotionTask)(fd)}

test('original promotion operations need the RPC-specific signed receipt before refreshing',async t=>{
 for(const action of ['assign','classify','remove'])for(const success of [true,false])await t.test(action+' '+success,async sub=>{
  const data=success?(action==='remove'?null:assignment):action==='remove'?true:action==='classify'?other:null
  const p=mock(sub,{result:{data,error:null}})
  if(success)await run(action)
  else await assert.rejects(run(action),e=>e.cause===(action==='remove'?'task_removal_unconfirmed':'task_save_unconfirmed'))
  assert.deepEqual(p.writes.map(a=>a[0]),[rpcs[action]])
  assert.equal(p.paths.length>0,success)
 })
})
test('original promotion operations do not write when the returned event, member or assignment differs',async t=>{
 for(const mismatch of ['tasks','event_members','upt_visible_operational_profiles','task_assignments'])await t.test(mismatch,async sub=>{
  const p=mock(sub,{mismatch})
  await assert.rejects(run(mismatch==='task_assignments'?'remove':'assign'))
  assert.deepEqual(p.writes,[])
 })
 const p=mock(t,{delegated:true})
 await run('remove')
 assert.deepEqual(p.writes,[['general']])
})

const promoPaths=['/portals/administration/promotion-tasks','/admin/management/promotion-tasks']
for(const [label,actor]of [
 ['sign-in expired',null],
 ['Administration without Admin approval',{...approvedActor,realIsAdmin:false}],
 ['role still awaiting approval',{...approvedActor,approved:false}],
 ['blocked account',{...approvedActor,account_blocked:true}],
])test('original event promotions do not read assignments when '+label,async t=>{
 for(const action of ['assign','classify','remove']){
  const p=mock(t,{actor})
  await assert.rejects(run(action),{message:'Admin authorization required'})
  assert.deepEqual(p.reads,[])
  assert.deepEqual(p.writes,[])
  assert.deepEqual(p.paths,[])
 }
})

for(const [action,field,invalid,message]of [
 ['assign','task_id',undefined,'Invalid task or user'],
 ['assign','user_id',undefined,'Invalid task or user'],
 ['classify','assignment_id',undefined,'Invalid task classification'],
 ['classify','portal_scope',undefined,'Invalid task classification'],
 ['classify','portal_scope','archived','Invalid task classification'],
 ['remove','assignment_id',undefined,'Invalid assignment'],
])test('original '+action+' rejects '+field+' when absent or no longer a valid selection',async t=>{
 const p=mock(t)
 await assert.rejects(run(action,{[field]:invalid}),{message})
 assert.deepEqual(p.reads,[])
 assert.deepEqual(p.writes,[])
 assert.deepEqual(p.paths,[])
})

for(const [action,options,reads,message]of [
 ['assign',{delegated:true},['tasks'],'Only event tasks can be assigned through this workflow'],
 ['assign',{readError:'tasks'},['tasks'],'Only event tasks can be assigned through this workflow'],
 ['assign',{readError:'event_members'},['tasks','event_members'],'User is not a member of this event'],
 ['assign',{readError:'upt_visible_operational_profiles'},['tasks','event_members','upt_visible_operational_profiles'],'User is not an approved member'],
 ['remove',{scope:'event_operations'},['task_assignments'],'Promotion assignment not found'],
 ['remove',{readError:'task_assignments'},['task_assignments'],'Promotion assignment not found'],
 ['remove',{readError:'tasks'},['task_assignments','tasks'],'Only event task assignments can be removed through this workflow'],
 ['remove',{mismatch:'tasks'},['task_assignments','tasks'],'Only event task assignments can be removed through this workflow'],
 ['remove',{recordPatch:{tasks:{id:task}}},['task_assignments','tasks'],'Only event task assignments can be removed through this workflow'],
])test('original '+action+' stops at '+reads.at(-1)+' for '+JSON.stringify(options),async t=>{
 const p=mock(t,options)
 await assert.rejects(run(action),{message})
 assert.deepEqual(p.reads.map(([name])=>name),reads)
 assert.deepEqual(p.writes,[])
 assert.deepEqual(p.paths,[])
})

test('original event classification can return a task to event operations on its exact receipt',async t=>{
 const p=mock(t)
 await run('classify',{portal_scope:'event_operations'})
 assert.deepEqual(p.reads,[])
 assert.deepEqual(p.writes,[[rpcs.classify,{p_assignment:assignment,p_scope:'event_operations'}]])
 assert.deepEqual(p.paths,[...promoPaths,'/portals/promotion/tasks','/portals/promotion','/tasks'])
 assert.deepEqual(p.transport[0],[rpcs.classify,'retry',false])
 assert.ok(p.transport[1][2] instanceof AbortSignal)
})

for(const [action,message,params]of [
 ['assign','Task assignment failed',{p_task:task,p_user:crew}],
 ['classify','Task classification failed',{p_assignment:assignment,p_scope:'promotion'}],
 ['remove','Could not remove task assignment',{p_assignment:assignment}],
])test('original '+action+' reports explicit refusal and never replays it or refreshes',async t=>{
 const p=mock(t,{result:{data:null,error:{code:'23514'}}})
 await assert.rejects(run(action),{message})
 assert.deepEqual(p.writes,[[rpcs[action],params]])
 assert.deepEqual(p.paths,[])
 assert.deepEqual(p.transport[0],[rpcs[action],'retry',false])
 assert.ok(p.transport[1][2] instanceof AbortSignal)
})

for(const [stage,deadline,reads,writes] of [
 ['task_assignments',6000,['task_assignments'],[]],
 ['tasks',6000,['task_assignments','tasks'],[]],
 [rpcs.remove,8000,['task_assignments','tasks'],[rpcs.remove]],
])test('original promotion removal cancels '+stage+' and never replays or refreshes after late confirmation',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let notify
 const started=new Promise(resolve=>{notify=resolve})
 const p=mock(t,{hold:stage,notify,result:{data:null,error:null}})
 const pending=run('remove')
 const rejection=assert.rejects(pending,error=>error.cause==='task_removal_unconfirmed')
 const release=await started
 t.mock.timers.tick(deadline)
 await rejection
 assert.deepEqual(p.reads.map(([name])=>name),reads)
 assert.deepEqual(p.writes.map(([name])=>name),writes)
 assert.deepEqual(p.transport.at(-2),[stage,'retry',false])
 assert.equal(p.transport.at(-1)[2].aborted,true)
 release()
 await new Promise(setImmediate)
 assert.deepEqual(p.writes.map(([name])=>name),writes)
 assert.deepEqual(p.paths,[])
})
