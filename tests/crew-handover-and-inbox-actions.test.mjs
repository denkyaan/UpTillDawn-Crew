import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const fixture=Symbol.for('uptilldawn.crew-action-fixture')
const state={db:null,effects:[]}
globalThis[fixture]=state
const stub=(source)=>'data:text/javascript,'+encodeURIComponent(source)
const scope="globalThis[Symbol.for('uptilldawn.crew-action-fixture')]"
const mocks={
 '@/lib/supabase/crew-server':stub('export const createClient=async()=>'+scope+'.db'),
 '@/lib/save-success':stub('export const revalidatePath=async path=>'+scope+'.effects.push(path); export const markSaveSuccess=async()=>{throw Error("Unexpected save banner")}'),
 '@/lib/actions/auth':stub('export const getCurrentUser=async()=>{throw Error("Unexpected profile lookup")}'),
 'next/navigation':stub('export const redirect=()=>{throw Error("Unexpected navigation")}'),
 'server-only':stub('export {}'),
}
const hook=registerHooks({resolve(specifier,context,next){
 if(Object.hasOwn(mocks,specifier))return {url:mocks[specifier],shortCircuit:true}
 if(specifier.startsWith('@/'))return next(new URL('../'+specifier.slice(2)+'.ts',import.meta.url).href,context)
 return next(specifier,context)
}})
let actions
try{actions=await import('../lib/actions/uptilldawn.ts')}finally{hook.deregister()}
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')
const form=values=>{
 const f=new FormData()
 for(const [key,value] of Object.entries(values))f.set(key,value)
 return f
}
const base={event_id:uuid(1),workplace_id:uuid(2)}
const routes=['/operations','/notifications']
const inboxRoutes=['/notifications','/portals/administration/modules/notifications','/portals/promotion/notifications']
function setup({actor=uuid(3),approved=true,blocked=false,role='responsible_lead',effective=null,error=null}={}){
 state.effects=[]
 const calls=[]
 state.db={
  auth:{getUser:async()=>({data:{user:actor?{id:actor}:null}})},
  rpc:async(name,args)=>{
   if(name==='upt_current_profile')return {data:[{approved,role,account_blocked:blocked}],error:null}
   if(name==='upt_current_effective_role')return {data:effective,error:null}
   calls.push([name,args])
   return {error}
  },
  from(){throw Error('Unexpected unrestricted write')},
 }
 return calls
}
test('Next handover draft is limited to one signed scope and allows no incoming selection',async()=>{
 const calls=setup({role:'staff',effective:'responsible_lead'})
 await actions.saveShiftHandover(form({...base,equipment_notes:'   abc  ',notes:' '}))
 assert.deepEqual(calls,[['upt_save_shift_handover',{
  p_event:base.event_id,p_workplace:base.workplace_id,p_incoming:undefined,p_equipment_notes:'abc',p_notes:undefined,p_mark_ready:false,
 }]])
 assert.deepEqual(state.effects,routes)
})
test('Next handover readiness requires the incoming colleague and bounds notes before saving',async()=>{
 const calls=setup()
 await assert.rejects(actions.saveShiftHandover(form({...base,mark_ready:'true'})),/inkomende verantwoordelijke/)
 await assert.rejects(actions.saveShiftHandover(form({...base,mark_ready:'true',incoming_user_id:'not selected'})))
 assert.deepEqual(calls,[])
 assert.deepEqual(state.effects,[])
 await actions.saveShiftHandover(form({...base,mark_ready:'true',incoming_user_id:' '+uuid(4)+' ',equipment_notes:'a'.repeat(2001),notes:'b'.repeat(4001)}))
 assert.deepEqual(calls,[['upt_save_shift_handover',{
  p_event:base.event_id,p_workplace:base.workplace_id,p_incoming:uuid(4),p_equipment_notes:'a'.repeat(2000),p_notes:'b'.repeat(4000),p_mark_ready:true,
 }]])
 assert.deepEqual(state.effects,routes)
})
test('Next handover acceptance requires a signed approved responsible; rejected writes do not refresh',async()=>{
 for(const account of [{actor:null},{approved:false},{blocked:true},{role:'staff'},{effective:'staff'}]){
  const calls=setup(account)
  await assert.rejects(actions.acceptShiftHandover(form({handover_id:uuid(5)})))
  assert.deepEqual(calls,[])
  assert.deepEqual(state.effects,[])
 }
 const command=['upt_accept_shift_handover',{p_handover:uuid(5)}]
 const failed=setup({error:{code:'PGRST000'}})
 await assert.rejects(actions.acceptShiftHandover(form({handover_id:uuid(5)})),/Opslaan mislukt/)
 assert.deepEqual(failed,[command])
 assert.deepEqual(state.effects,[])
 const success=setup()
 await actions.acceptShiftHandover(form({handover_id:uuid(5)}))
 assert.deepEqual(success,[command])
 assert.deepEqual(state.effects,routes)
})
test('Next inbox uses one distinct scoped action for reading, removal and bulk; failed writes do not refresh',async()=>{
 for(const [method,input,expected] of [
  ['markNotificationRead',{notification_id:uuid(5)},['upt_mark_notification_read',{p_notification:uuid(5)}]],
  ['markAllNotificationsRead',{},['upt_manage_own_notification_inbox',{p_action:'read_all'}]],
  ['markAllNotificationsRead',{notification_action:'dismiss_all',confirm:'yes'},['upt_manage_own_notification_inbox',{p_action:'dismiss_all'}]],
  ['markAllNotificationsRead',{notification_action:'dismiss_one',notification_id:uuid(5),confirm:'yes'},['upt_manage_own_notification_inbox',{p_action:'dismiss_one',p_notification:uuid(5)}]],
 ]){
  const failed=setup({error:{code:'PGRST000'}})
  await assert.rejects(actions[method](form(input)),/Opslaan mislukt/)
  assert.deepEqual(failed,[expected])
  assert.deepEqual(state.effects,[])
  const success=setup()
  await actions[method](form(input))
  assert.deepEqual(success,[expected])
  assert.deepEqual(state.effects,inboxRoutes)
 }
 const forbidden=setup()
 await assert.rejects(actions.markAllNotificationsRead(form({notification_action:'dismiss_all'})),/confirmation required/)
 assert.deepEqual(forbidden,[])
 assert.deepEqual(state.effects,[])
})
