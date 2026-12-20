import test from 'node:test'
import assert from 'node:assert/strict'
import {PostgrestClient} from '@supabase/postgrest-js'
import {encode} from '../lib/migration/wire.ts'
import {MAIN_ORIGIN} from '../modern/src/api/runtime-scope.ts'
import {finalOperationsActionResponse} from '../modern/src/api/native-final-operations-actions.ts'

const key=n=>'d1000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,event,task,assignment,user,notice]=[1,2,3,4,5,6].map(key)
const office='app/(app)/portals/administration/modules/[slug]/page.tsx#'
const tasks='app/(app)/admin/management/event-tasks/page.tsx#'
const one=office+'markAdministrationNotificationRead',all=office+'markAllAdministrationNotificationsRead'
const assignmentAction=tasks+'updateAssignment',edit=tasks+'editEventTask'
const ok=data=>({data,error:null})
function fixture(opts={}){
 const reads=[],writes=[]
 const values={assignScope:{id:assignment,tasks:{event_id:event}},taskScope:{id:task,event_id:event},
  confirmation:{id:assignment,task_id:task,user_id:user},editProof:{id:task,event_id:event,title:'Stage setup',description:'Before doors'},...opts}
 const rest=new PostgrestClient('http://127.0.0.1:18499/rest/v1',{retry:false,fetch:async(url,request)=>{
  const uri=new URL(url)
  assert.equal(uri.hostname,'127.0.0.1')
  assert.equal(request.method,'GET')
  const table=uri.pathname.split('/').at(-1)
  const params=Object.fromEntries(uri.searchParams)
  reads.push([table,params])
  let row
  if(table==='task_assignments')row=params.task_id?values.confirmation:values.assignScope
  else{
   assert.equal(table,'tasks')
   row=params.select.includes('description')?values.editProof:values.taskScope
  }
  return Response.json(row?[row]:[])
 }})
 const db={
  auth:{getUser:async()=>ok({user:{id:actor}})},
  rpc(name,data){
   const role=opts.role??'admin'
   if(name==='upt_current_session_context')return Promise.resolve(ok([{id:actor,approved:true,account_blocked:false,is_owner:opts.owner??false,effective_role:role,role}]))
   if(name==='upt_is_admin')return Promise.resolve(ok(true))
   if(name==='upt_my_portal_assignments')return Promise.resolve(ok([{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}]))
   writes.push([name,data])
   const outcomes={upt_mark_notification_read:null,upt_manage_own_notification_inbox:0,upt_assign_task:assignment,
    upt_remove_task_assignment:null,upt_admin_update_event_task:task}
   assert.ok(name in outcomes)
   const result=Object.hasOwn(opts,'write')?opts.write:ok(outcomes[name])
   const promise=Promise.resolve().then(()=>{if(result instanceof Error)throw result;return result})
   return Object.assign(promise,{
    retry(enabled){assert.equal(enabled,false);return promise},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return promise},
   })
  },
  from:rest.from.bind(rest),
 }
 return {db,reads,writes}
}
function submit(f,id,fields=null,locale='en',cookie){
 const wire=new FormData()
 const form=new FormData()
 for(const [key,value] of Object.entries(fields??{}))form.set(key,value)
 wire.set('_id',id)
 wire.set('_args',JSON.stringify(encode(fields===null?[]:[form],wire)))
 return finalOperationsActionResponse(new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
  headers:{origin:MAIN_ORIGIN,'sec-fetch-site':'same-origin',...(locale?{'accept-language':locale}:{}),...(cookie?{cookie}:{})},body:wire}),f.db,id)
}
test('native Administration inbox treats zero as a confirmed account-scoped result and refuses to refresh on an uncertain or rejected write',async()=>{
 for(const [fields,args] of [
  [null,{p_action:'read_all'}],
  [{notification_action:'dismiss_all',confirm:'yes'},{p_action:'dismiss_all'}],
  [{notification_action:'dismiss_one',notification_id:notice,confirm:'yes'},{p_action:'dismiss_one',p_notification:notice}],
 ]){
  for(const [write,status] of [
   [ok(0),200],[ok(null),503],[{data:null,error:{code:'P0001'}},422],
  ]){
   const f=fixture({role:'staff',write})
   const response=await submit(f,all,fields,'de')
   assert.equal(response.status,status)
   assert.deepEqual(f.writes,[['upt_manage_own_notification_inbox',args]])
   assert.deepEqual(f.reads,[])
   const json=await response.json()
   assert.equal(json.refresh===true,status===200)
   if(status===503){
    assert.equal(json.code,'notification_inbox_write_unconfirmed')
    assert.match(json.error,/Posteingang/)
   }
  }
 }
})
test('native Administration single read needs a signed void acknowledgement before the UI refreshes',async()=>{
 for(const [write,status] of [[ok(null),200],[ok(true),409],[{data:null,error:{code:'P0001'}},422]]){
  const f=fixture({owner:true,role:'staff',write})
  const response=await submit(f,one,{notification_id:notice},'fr')
  assert.equal(response.status,status)
  const json=await response.json()
  assert.equal(json.refresh===true,status===200)
  if(status===409){
   assert.equal(json.code,'crew_confirmation_unconfirmed')
   assert.match(response.headers.get('cache-control'),/no-store/)
  }
  assert.deepEqual(f.writes,[['upt_mark_notification_read',{p_notification:notice}]])
  assert.deepEqual(f.reads,[])
 }
})
test('native event task assignment add and remove must target the existing event; unresolved writes are never replayed',async()=>{
 const add={task_id:task,user_id:user}
 const remove={operation:'remove',assignment_id:assignment}
 for(const [fields,opts,status,rpc] of [
  [add,{},200,'upt_assign_task'],
  [add,{write:new Error('lost fixture receipt')},200,'upt_assign_task'],
  [add,{write:new Error('lost fixture receipt'),confirmation:null},409,'upt_assign_task'],
  [add,{taskScope:null},422,null],
  [remove,{},200,'upt_remove_task_assignment'],
  [remove,{write:ok(undefined)},409,'upt_remove_task_assignment'],
  [remove,{write:{data:null,error:{code:'P0001'}}},422,'upt_remove_task_assignment'],
  [remove,{assignScope:null},422,null],
 ]){
  const f=fixture(opts)
  const response=await submit(f,assignmentAction,fields)
  assert.equal(response.status,status)
  assert.deepEqual(f.writes,rpc?[[rpc,rpc==='upt_assign_task'?{p_task:task,p_user:user}:{p_assignment:assignment}]]:[])
  assert.equal(f.reads.length,opts.write instanceof Error?2:1)
  if(status===409)assert.equal((await response.json()).code,fields.operation?'task_removal_unconfirmed':'task_save_unconfirmed')
 }
})
test('native event task title and instructions only report saved on a confirmed write or exact current readback',async()=>{
 const fields={task_id:task,title:' Stage setup ',description:'Before doors'}
 for(const [opts,status,reads] of [
  [{},200,0],
  [{write:new Error('lost fixture receipt')},200,1],
  [{write:new Error('lost fixture receipt'),editProof:{id:task,event_id:event,title:'Old stage setup',description:'Earlier instructions'}},409,1],
  [{write:{data:null,error:{code:'P0001'}}},422,0],
 ]){
  const f=fixture(opts)
  const response=await submit(f,edit,fields)
  assert.equal(response.status,status)
  assert.equal(f.reads.length,reads)
  assert.deepEqual(f.writes,[['upt_admin_update_event_task',{p_task:task,p_title:'Stage setup',p_description:'Before doors'}]])
 }
 const f=fixture()
 assert.equal((await submit(f,edit,{...fields,title:' '})).status,422)
 assert.deepEqual(f.writes,[])
})

test('unconfirmed Administration inbox writes provide cache-private recovery in the active app language',async()=>{
 const labels={
  nl:'De wijziging is niet bevestigd. Controleer je inbox voordat je opnieuw probeert.',
  fr:'La modification n’est pas confirmée. Vérifiez votre boîte de réception avant de réessayer.',
  en:'The change was not confirmed. Check your inbox before trying again.',
  de:'Die Änderung ist nicht bestätigt. Prüfe deinen Posteingang vor einem erneuten Versuch.',
 }
 for(const [cookie,header,language] of [
  ['theme=dark; uptilldawn-language=fr-BE; compact=1','de-DE','fr'],
  ['theme=dark; uptilldawn-language=de-BE','en','de'],
  ['theme=dark; uptilldawn-language=unsupported','fr;q=0.3,en;q=0.9','en'],
  ['theme=dark','fr-BE','fr'],
  [null,null,'nl'],
  [null,'es-MX, de;q=0','nl'],
 ]){
  const f=fixture({role:'staff',write:new Error('Synthetic transport disconnected')})
  const result=await submit(f,all,null,header,cookie)
  assert.equal(result.status,503)
  assert.equal(result.headers.get('cache-control'),'private, no-store')
  assert.deepEqual(await result.json(),{code:'notification_inbox_write_unconfirmed',error:labels[language]})
  assert.deepEqual(f.writes,[['upt_manage_own_notification_inbox',{p_action:'read_all'}]])
  assert.deepEqual(f.reads,[],'the caller checks the inbox before attempting again')
 }
})
