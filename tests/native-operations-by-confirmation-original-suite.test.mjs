import test from 'node:test'
import assert from 'node:assert/strict'
import {PostgrestClient} from '@supabase/postgrest-js'
import {encode} from '../lib/migration/wire.ts'
import {MAIN_ORIGIN} from '../modern/src/api/runtime-scope.ts'
import {finalOperationsActionResponse} from '../modern/src/api/native-final-operations-actions.ts'

const key=n=>'d1000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,event,task,assignment,user,notice]=[1,2,3,4,5,6].map(key)
const office='app/(app)/portals/administration/modules/[slug]/page.tsx#'
const roster='app/(app)/portals/administration/rosters/page.tsx#'
const promotion='app/(app)/portals/administration/promotion-tasks/page.tsx#'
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
  if(opts.reads&&Object.hasOwn(opts.reads,table)){
   const result=opts.reads[table]
   return result==='offline'?Response.json({message:'Temporary lookup failure'},{status:503}):Response.json(result?[result]:[])
  }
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
   if(name==='upt_admin_profiles'){
    reads.push(['approved_profile',{}])
    const selected={select(columns){assert.equal(columns,'id');return selected},
     eq(key,value){assert.equal(value,key==='id'?user:true);return selected},
     maybeSingle:async()=>{
      if(opts.profile==='throw')throw new Error('Temporary disconnected profile read')
      if(opts.profile==='offline')return {data:null,error:{code:'temporary'}}
      if(opts.profile==='unconfirmed')return {data:{id:user}}
      return ok(opts.profile===null?null:opts.profile??{id:user})
     }}
    return selected
   }
   writes.push([name,data])
   const outcomes={upt_mark_notification_read:null,upt_manage_own_notification_inbox:0,upt_assign_task:assignment,
    upt_remove_task_assignment:null,upt_admin_update_event_task:task,
    upt_admin_roster_create:task,upt_admin_roster_target:null,upt_admin_roster_plan_new:null,
    upt_admin_roster_apply:null,upt_admin_roster_submit:null,upt_admin_roster_review:null,
    upt_admin_classify_event_task_assignment:assignment,upt_admin_assign_event_promotion_task:assignment}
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

test('event promotion task changes require the selected member and action-specific proof',async()=>{
 const assign=promotion+'assignPromotionTask',remove=promotion+'removePromotionAssignment'
 const taskRow={id:task,event_id:event,promotion_only:false}
 const assignmentRow={id:assignment,task_id:task,portal_scope:'promotion'}
 const invalid={data:null,error:{code:'P0001'}}
 const assignReads=['tasks','event_members','approved_profile']
 const removeReads=['task_assignments','tasks']
 for(const row of [
  {name:'reclassify as event operations',fields:{portal_scope:'event_operations'},op:'classify',status:200},
  {name:'reclassify as promotion',fields:{portal_scope:'promotion'},op:'classify',status:200},
  {name:'invalid classification',fields:{portal_scope:'other'},op:'classify',status:422,skip:true},
  {name:'stale classification receipt',fields:{portal_scope:'promotion'},op:'classify',opts:{write:ok(user)},status:409},
  {name:'definite classification refusal',fields:{portal_scope:'promotion'},op:'classify',opts:{write:invalid},status:422},
  {name:'assign to current approved crew member',op:'assign',status:200,reads:assignReads},
  {name:'selected task was removed',op:'assign',opts:{reads:{tasks:null}},status:422,reads:['tasks'],skip:true},
  {name:'selected task no longer event-scoped',op:'assign',opts:{reads:{tasks:{...taskRow,event_id:null}}},status:422,reads:['tasks'],skip:true},
  {name:'task lookup temporarily unavailable',op:'assign',opts:{reads:{tasks:'offline'}},status:503,reads:['tasks'],skip:true},
  {name:'worker removed from roster',op:'assign',opts:{reads:{event_members:null}},status:422,reads:assignReads,skip:true},
  {name:'member list offline',op:'assign',opts:{reads:{event_members:'offline'}},status:503,reads:assignReads,skip:true},
  {name:'crew member approval revoked',op:'assign',opts:{profile:null},status:422,reads:assignReads,skip:true},
  {name:'crew member approval unavailable',op:'assign',opts:{profile:'offline'},status:503,reads:assignReads,skip:true},
  {name:'crew member approval without confirmed read',op:'assign',opts:{profile:'unconfirmed'},status:503,reads:assignReads,skip:true},
  {name:'crew member approval transport threw',op:'assign',opts:{profile:'throw'},status:503,reads:assignReads,skip:true},
  {name:'definite assignment refusal',op:'assign',opts:{write:invalid},status:422,reads:assignReads},
  {name:'assignment may have saved without proof',op:'assign',opts:{write:ok(null)},status:409,reads:assignReads},
  {name:'assignment response lost',op:'assign',opts:{write:new Error('Local response lost')},status:409,reads:assignReads},
  {name:'remove from event promotion task',op:'remove',status:200,reads:removeReads},
  {name:'existing general promotion assignment can be removed',op:'remove',opts:{reads:{tasks:{...taskRow,event_id:null,promotion_only:true}}},status:200,reads:removeReads},
  {name:'general operations assignment cannot be removed here',op:'remove',opts:{reads:{tasks:{...taskRow,event_id:null}}},status:422,reads:removeReads,skip:true},
  {name:'entry reclassified from promotion to event operations',op:'remove',opts:{reads:{task_assignments:{...assignmentRow,portal_scope:'event_operations'}}},status:422,reads:['task_assignments'],skip:true},
  {name:'assignment lookup unavailable',op:'remove',opts:{reads:{task_assignments:'offline'}},status:503,reads:['task_assignments'],skip:true},
  {name:'assigned task lookup unavailable',op:'remove',opts:{reads:{tasks:'offline'}},status:503,reads:removeReads,skip:true},
  {name:'selected assignment removed in another tab',op:'remove',opts:{reads:{task_assignments:null}},status:422,reads:['task_assignments'],skip:true},
  {name:'selected task removed in another tab',op:'remove',opts:{reads:{tasks:null}},status:422,reads:removeReads,skip:true},
  {name:'definite removal refusal',op:'remove',opts:{write:invalid},status:422,reads:removeReads},
  {name:'removal gave contradictory proof',op:'remove',opts:{write:ok(assignment)},status:409,reads:removeReads},
 ]){
  const desk=fixture({...row.opts,reads:{task_assignments:assignmentRow,tasks:taskRow,event_members:{user_id:user},...row.opts?.reads}})
  const fields={task_id:task,user_id:user,assignment_id:assignment,operation:row.op,...row.fields}
  const result=await submit(desk,row.op==='remove'?remove:assign,fields)
  assert.equal(result.status,row.status,row.name)
  assert.deepEqual(desk.reads.map(([name])=>name).sort(),[...row.reads??[]].sort(),row.name)
  const expected=row.op==='classify'?['upt_admin_classify_event_task_assignment',{p_assignment:assignment,p_scope:fields.portal_scope}]
   :row.op==='assign'?['upt_admin_assign_event_promotion_task',{p_task:task,p_user:user}]
    :['upt_remove_task_assignment',{p_assignment:assignment}]
  assert.deepEqual(desk.writes,row.skip?[]:[expected],row.name)
  if(row.status===200)assert.equal((await result.json()).refresh,true,row.name)
  if(row.status===503){
   assert.equal((await result.json()).code,'promotion_task_read_unconfirmed',row.name)
   assert.equal(result.headers.get('cache-control'),'private, no-store',row.name)
  }
  if(row.status===409){
   assert.equal((await result.json()).code,row.op==='remove'?'task_removal_unconfirmed':'task_save_unconfirmed',row.name)
   assert.equal(result.headers.get('cache-control'),'private, no-store',row.name)
  }
 }
})

test('unavailable promotion assignment eligibility tells Administration no assignment was made in four languages',async()=>{
 for(const [language,copy] of [
  ['nl',/niets toegewezen/],['en',/Nothing was assigned/],
  ['fr',/Aucune affectation/],['de',/nichts zugewiesen/],
 ]){
  const desk=fixture({profile:'unconfirmed',reads:{tasks:{id:task,event_id:event},event_members:{user_id:user}}})
  const result=await submit(desk,promotion+'assignPromotionTask',{task_id:task,user_id:user},language)
  assert.equal(result.status,503)
  const data=await result.json()
  assert.match(data.error,copy)
  assert.equal(data.refresh,undefined)
  assert.deepEqual(desk.writes,[])
 }
})

test('unavailable promotion assignment removal does not change anything and gives localized recovery',async()=>{
 for(const [language,copy] of [
  ['nl',/niets verwijderd/],['en',/Nothing was removed/],
  ['fr',/Aucune affectation n’a été retirée/],['de',/nichts entfernt/],
 ]){
  const desk=fixture({reads:{task_assignments:'offline'}})
  const result=await submit(desk,promotion+'removePromotionAssignment',{assignment_id:assignment},language)
  assert.equal(result.status,503)
  const data=await result.json()
  assert.match(data.error,copy)
  assert.equal(data.refresh,undefined)
  assert.deepEqual(desk.writes,[])
 }
})

test('roster proposal workflow confirms civil time, exact shift settings and independent review before each state transition',async()=>{
 const source={id:task,created_by:user,status:'submitted'}
 const proposal={event,title:' Friday bar ',details:'Arrange two supervisors',start:'2035-09-10T20:30',end:'2035-09-11T02:00'}
 const plan={id:task,workplace:key(7),staff:user,role:' Crew lead '}
 const status={id:task}
 const winter={...proposal,start:'2035-02-01T22:00',end:'2035-02-02T03:30'}
 for(const row of [
  {name:'new summer roster',action:'createProposal',fields:proposal,status:200,write:['create',{p_event:event,p_title:'Friday bar',p_details:proposal.details,p_start:'2035-09-10T18:30:00.000Z',p_end:'2035-09-11T00:00:00.000Z'}]},
  {name:'new winter roster',action:'createProposal',fields:winter,status:200,write:['create',{p_event:event,p_title:'Friday bar',p_details:proposal.details,p_start:'2035-02-01T21:00:00.000Z',p_end:'2035-02-02T02:30:00.000Z'}]},
  {name:'missing title',action:'createProposal',fields:{...proposal,title:' '},status:422},
  {name:'nonexistent local clock minute',action:'createProposal',fields:{...proposal,start:'2035-03-25T02:30',end:'2035-03-25T04:30'},status:422},
  {name:'ambiguous local clock minute',action:'createProposal',fields:{...proposal,start:'2035-10-28T02:30',end:'2035-10-28T04:30'},status:422},
  {name:'cannot plan a zero-length shift',action:'createProposal',fields:{...proposal,end:proposal.start},status:422},
  {name:'invalid calendar date',action:'createProposal',fields:{...proposal,start:'2035-02-29T22:00'},status:422},
  {name:'empty create receipt cannot refresh',action:'createProposal',fields:proposal,status:409,opts:{write:ok(null)},write:['create']},
  {name:'target one existing shift',action:'shiftAction',fields:{id:task,action:'target',shift:key(8)},status:200,write:['target',{p_id:task,p_shift:key(8)}]},
  {name:'explicitly apply proposal',action:'shiftAction',fields:{id:task,action:'apply'},status:200,write:['apply',{p_id:task}]},
  {name:'reject outdated shift action',action:'shiftAction',fields:{id:task,action:'save'},status:422},
  {name:'new shift defaults to event and no overlap',action:'planNewShift',fields:plan,status:200,write:['plan_new',{p_id:task,p_workplace:key(7),p_user:user,p_role_name:'Crew lead',p_shift_kind:'event',p_overlap_allowed:false}]},
  {name:'setup with explicitly checked overlap',action:'planNewShift',fields:{...plan,kind:'setup',overlap:'on'},status:200,write:['plan_new',{p_id:task,p_workplace:key(7),p_user:user,p_role_name:'Crew lead',p_shift_kind:'setup',p_overlap_allowed:true}]},
  {name:'breakdown keeps unchecked overlap false',action:'planNewShift',fields:{...plan,kind:'breakdown',overlap:'off'},status:200,write:['plan_new',{p_id:task,p_workplace:key(7),p_user:user,p_role_name:'Crew lead',p_shift_kind:'breakdown',p_overlap_allowed:false}]},
  {name:'unknown category rejected before any write',action:'planNewShift',fields:{...plan,kind:'other'},status:422},
  {name:'blank role rejected before any write',action:'planNewShift',fields:{...plan,role:' '},status:422},
  {name:'submit for separate review',action:'changeStatus',fields:{...status,action:'submit'},status:200,write:['submit',{p_id:task}]},
  {name:'approve another organizer’s proposal',action:'changeStatus',fields:{...status,action:'approve',note:'  Ready '},status:200,read:true,write:['review',{p_id:task,p_approve:true,p_note:'Ready'}]},
  {name:'review can return the reason for rejection',action:'changeStatus',fields:{...status,action:'reject',note:'Duplicate shift'},status:200,read:true,write:['review',{p_id:task,p_approve:false,p_note:'Duplicate shift'}]},
  {name:'reject requires an explanation',action:'changeStatus',fields:{...status,action:'reject',note:'  '},status:422},
  {name:'not yet submitted for approval',action:'changeStatus',fields:{...status,action:'approve'},status:422,source:{...source,status:'draft'},read:true},
  {name:'already approved proposal is stale',action:'changeStatus',fields:{...status,action:'approve'},status:422,source:{...source,status:'approved'},read:true},
  {name:'same organizer cannot approve own draft',action:'changeStatus',fields:{...status,action:'approve'},status:422,source:{...source,created_by:actor},read:true},
  {name:'unknown author cannot be reviewed',action:'changeStatus',fields:{...status,action:'approve'},status:422,source:{...source,created_by:null},read:true},
  {name:'removed proposal cannot be reviewed',action:'changeStatus',fields:{...status,action:'approve'},status:422,source:null,read:true},
  {name:'unavailable proposal shows recovery without any write',action:'changeStatus',fields:{...status,action:'approve'},status:503,source:'offline',read:true},
  {name:'definite database refusal does not retry',action:'changeStatus',fields:{...status,action:'approve'},status:422,read:true,opts:{write:{data:null,error:{code:'P0001'}}},write:['review']},
  {name:'unknown confirmation after review does not replay',action:'changeStatus',fields:{...status,action:'approve'},status:409,read:true,opts:{write:new Error('Local response lost')},write:['review']},
  {name:'false success after apply must not refresh',action:'shiftAction',fields:{id:task,action:'apply'},status:409,opts:{write:ok(false)},write:['apply']},
 ]){
  const desk=fixture({...row.opts,reads:{admin_roster_proposals:Object.hasOwn(row,'source')?row.source:source}})
  const result=await submit(desk,roster+row.action,row.fields,'de','uptilldawn-language=fr')
  assert.equal(result.status,row.status,row.name)
  assert.deepEqual(desk.reads,row.read?[['admin_roster_proposals',{select:'id,created_by,status',id:'eq.'+task}]]:[],row.name)
  assert.deepEqual(desk.writes.map(([name])=>name),row.write?['upt_admin_roster_'+row.write[0]]:[],row.name)
  if(row.write?.[1])assert.deepEqual(desk.writes[0][1],row.write[1],row.name)
  if(result.ok)assert.equal((await result.json()).refresh,true,row.name)
  else if(row.status===409||row.status===503){
   const body=await result.json()
   assert.equal(body.code,row.status===409?'roster_action_unconfirmed':'roster_review_unavailable',row.name)
   assert.match(body.error,row.status===409?/Vérifiez la proposition/:/Rien n’a été modifié/,row.name)
   assert.equal(result.headers.get('cache-control'),'private, no-store',row.name)
  }
 }
})

test('native planner distinguishes event task lookup outages from an empty task list and permits a fresh edit',async()=>{
 for(const [fields,table,matching,rpc] of [
  [{task_id:task,user_id:user},'tasks',{id:task,event_id:event},'upt_assign_task'],
  [{operation:'remove',assignment_id:assignment},'task_assignments',{id:assignment,tasks:{event_id:event}},'upt_remove_task_assignment'],
 ]){
  for(const [read,expected] of [
   ['offline',503],[null,422],[{...matching,id:notice},422],
   [table==='tasks'?{...matching,event_id:null}:{...matching,tasks:null},422],
  ]){
   const f=fixture({reads:{[table]:read}})
   const result=await submit(f,assignmentAction,fields)
   assert.equal(result.status,expected)
   assert.equal(result.headers.get('cache-control'),'private, no-store')
   assert.equal((await result.json()).code,expected===503?'action_unavailable':'action_failed')
   assert.equal(f.reads.length,1)
   assert.deepEqual(f.writes,[])
  }
  const recovered=fixture()
  const result=await submit(recovered,assignmentAction,fields)
  assert.equal(result.status,200)
  assert.equal((await result.json()).refresh,true)
  assert.deepEqual(recovered.writes,[[rpc,table==='tasks'?{p_task:task,p_user:user}:{p_assignment:assignment}]])
 }
})
