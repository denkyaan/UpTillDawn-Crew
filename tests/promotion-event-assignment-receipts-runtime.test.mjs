import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const f='globalThis.__originalPromotionAssignmentFixture'
const imports={
 'server-only':'export {}',
 'next/cache':'export const revalidatePath=(...a)=>'+f+'.paths.push(...a)',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>({approved:true,realIsAdmin:true,isOwner:false,account_blocked:false})',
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
function mock(t,{result={data:assignment,error:null},mismatch,delegated=false}={}){
 const reads=[],writes=[],paths=[]
 const records={
  tasks:{id:mismatch==='tasks'?other:task,event_id:delegated?null:event},
  event_members:{user_id:mismatch==='event_members'?other:crew},
  task_assignments:{id:mismatch==='task_assignments'?other:assignment,task_id:task,portal_scope:'promotion'},
  upt_visible_operational_profiles:{id:mismatch==='upt_visible_operational_profiles'?other:crew},
 }
 function query(table){
  const checks=[]
  const q={
   select(){return q},
   eq(key,value){checks.push([key,value]);return q},
   async maybeSingle(){reads.push([table,checks]);return {data:records[table],error:null}}
  }
  return q
 }
 globalThis.__originalPromotionAssignmentFixture={paths,general:async()=>writes.push(['general']),db:{
  from:query,
  rpc(name,args){if(name==='upt_visible_operational_profiles')return query(name)
   writes.push([name,args]);return Promise.resolve(result)
  }
 }}
 t.after(()=>delete globalThis.__originalPromotionAssignmentFixture)
 return {reads,writes,paths}
}
const args={assign:{task_id:task,user_id:crew},classify:{assignment_id:assignment,portal_scope:'promotion',operation:'classify'},remove:{assignment_id:assignment}}
const rpcs={assign:'upt_admin_assign_event_promotion_task',classify:'upt_admin_classify_event_task_assignment',remove:'upt_remove_task_assignment'}
const run=action=>{const fd=new FormData();for(const [k,v] of Object.entries(args[action]))fd.set(k,v);return (action==='remove'?removePromotionAssignment:assignPromotionTask)(fd)}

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
