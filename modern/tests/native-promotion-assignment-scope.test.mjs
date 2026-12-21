import test from 'node:test'
import assert from 'node:assert/strict'
import {decode,encode} from '../../lib/migration/wire.ts'
import {finalOperationsActionResponse} from '../src/api/native-final-operations-actions.ts'
import {MAIN_ORIGIN} from '../src/api/runtime-scope.ts'

const person='02a29b08-f5b3-4f40-8ae4-c0d8c652a063', assignment='12a29b08-f5b3-4f40-8ae4-c0d8c652a063'
const adminSource='app/(app)/portals/administration/promotion-tasks/page.tsx#'
const memberSource='app/(app)/portals/promotion/tasks/page.tsx#'
function request(action,input,signal){
 const form=new FormData()
 for(const [key,value] of Object.entries(input))form.set(key,value)
 const body=new FormData()
 body.set('_id',action);body.set('_args',JSON.stringify(encode([form],body)))
 return new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
  headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin'},body,signal})
}
for(const [role,choice,code] of [['admin','promotion',200],['admin','event_operations',200],['admin','unknown',422],['staff','promotion',422]]){
 test('review of unidentified promotion assignment is validated and Admin-only: '+role+' '+choice,async()=>{
  const writes=[]
  const db={
   auth:{getUser:async()=>({data:{user:{id:person}},error:null})},
   rpc:async(name,params)=>{
    if(name==='upt_current_session_context')return {data:[{id:person,role,effective_role:role,approved:true,account_blocked:false,is_owner:false}],error:null}
    if(name==='upt_is_admin')return {data:role==='admin',error:null}
    writes.push({name,params})
    return {data:assignment,error:null}
   },
   from:()=>assert.fail('unexpected data read'),
  }
  const action=adminSource+'assignPromotionTask'
  const response=await finalOperationsActionResponse(request(action,{operation:'classify',assignment_id:assignment,portal_scope:choice}),db,action)
  assert.equal(response.status,code)
  assert.deepEqual(writes,code===200?[{name:'upt_admin_classify_event_task_assignment',params:{p_assignment:assignment,p_scope:choice}}]:[])
 })
}
for(const operation of ['changePromotionTaskStatus','submitPromotionEvidence'])test('regular operations assignment cannot be processed by '+operation,async()=>{
 const writes=[]
 const db={
  auth:{getUser:async()=>({data:{user:{id:person}},error:null})},
  rpc:async(name,params)=>{
   if(name==='upt_current_session_context')return {data:[{id:person,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false}],error:null}
   if(name==='upt_my_portal_assignments')return {data:[{portal:'promotion',role:'promoter',approved:true,revoked_at:null}],error:null}
   if(name==='upt_promotion_is_blocked')return {data:false,error:null}
   writes.push({name,params})
   return {data:assignment,error:null}
  },
  from(relation){
   const filters={}
   assert.equal(relation,'task_assignments')
   const q={select:()=>q,eq:(name,value)=>{filters[name]=value;return q},
    maybeSingle:async()=>{assert.deepEqual(filters,{id:assignment,user_id:person});return {data:{id:assignment,status:'IN PROGRESS',confirmed_at:null,portal_scope:'event_operations'},error:null}}}
   return q
  },
  storage:{from:()=>assert.fail('ordinary assignment must not open storage')},
 }
 const action=memberSource+operation
 const response=await finalOperationsActionResponse(request(action,{assignment_id:assignment,status:'IN PROGRESS'}),db,action)
 assert.equal(response.status,422)
 assert.deepEqual(writes,[])
})

const task='22a29b08-f5b3-4f40-8ae4-c0d8c652a063', event='32a29b08-f5b3-4f40-8ae4-c0d8c652a063'
const crew='42a29b08-f5b3-4f40-8ae4-c0d8c652a063'
function administrationFixture({eventTask={id:task,event_id:event,promotion_only:false},
 assignmentRow={id:assignment,task_id:task,portal_scope:'promotion',tasks:{event_id:event}},member={user_id:crew},approved={id:crew},taskWrite={}}={}){
 const reads=[],writes=[]
 function query(table,record){
  const read={table,columns:'',filters:[]}
  const chain={
   select(columns){read.columns=columns;return chain},
   retry(value){assert.equal(value,false);return chain},
   abortSignal(signal){assert.equal(signal.aborted,false);return chain},
   eq(key,value){read.filters.push([key,value]);return chain},
   async maybeSingle(){reads.push(read);return record instanceof Error?{data:null,error:record}:{data:record,error:null}},
  }
  return chain
 }
 const db={
  auth:{getUser:async()=>({data:{user:{id:person}},error:null})},
  rpc(name,params){
   if(name==='upt_current_session_context')return Promise.resolve({data:[{id:person,role:'admin',effective_role:'admin',approved:true,account_blocked:false,is_owner:false}],error:null})
   if(name==='upt_is_admin')return Promise.resolve({data:true,error:null})
   if(name==='upt_admin_profiles')return query(name,approved)
   writes.push([name,params])
   const result=Object.hasOwn(taskWrite,name)?taskWrite[name]:
    {data:name==='upt_admin_update_event_task'?task:['upt_assign_task','upt_admin_assign_event_promotion_task','upt_admin_classify_event_task_assignment'].includes(name)?assignment:null,error:null}
   return result instanceof Error?Promise.reject(result):Promise.resolve(result)
  },
  from(table){
   if(table==='event_members')return query(table,member)
   if(table==='tasks')return query(table,eventTask)
   if(table==='task_assignments')return query(table,assignmentRow)
   throw new Error('Unexpected read: '+table)
  },
 }
 return {db,reads,writes}
}
test('promotion assignment uses the selected event and one approved member',async()=>{
 const {db,reads,writes}=administrationFixture()
 const action=adminSource+'assignPromotionTask'
 const response=await finalOperationsActionResponse(request(action,{task_id:task,user_id:crew}),db,action)
 assert.equal(response.status,200)
 assert.deepEqual(reads,[
  {table:'tasks',columns:'id,event_id',filters:[['id',task]]},
  {table:'event_members',columns:'user_id',filters:[['event_id',event],['user_id',crew]]},
  {table:'upt_admin_profiles',columns:'id',filters:[['id',crew],['approved',true]]},
 ])
 assert.deepEqual(writes,[['upt_admin_assign_event_promotion_task',{p_task:task,p_user:crew}]])
})
test('promotion assignment stops without writing if the task or signed member view is unavailable',async()=>{
 const action=adminSource+'assignPromotionTask'
 for(const [changes,readCount,status] of [
  [{eventTask:{id:task,event_id:null,promotion_only:true}},1,422],
  [{eventTask:new Error('Task temporarily unavailable')},1,503],
  [{member:null},3,422],
  [{approved:null},3,422],
  [{approved:new Error('Profiles temporarily unavailable')},3,503],
 ]){
  const {db,reads,writes}=administrationFixture(changes)
  const response=await finalOperationsActionResponse(request(action,{task_id:task,user_id:crew}),db,action)
  assert.equal(response.status,status)
  if(status===503)assert.equal((await response.json()).code,'promotion_task_read_unconfirmed')
  assert.equal(reads.length,readCount)
  assert.deepEqual(writes,[])
 }
})
test('promotion removal follows the selected assignment and allows only promotion context',async()=>{
 const action=adminSource+'removePromotionAssignment'
 for(const [changes,status,readCount] of [
  [{},200,2],
  [{eventTask:{id:task,event_id:null,promotion_only:true}},200,2],
  [{eventTask:{id:task,event_id:null,promotion_only:false}},422,2],
  [{eventTask:new Error('Task temporarily unavailable')},503,2],
  [{assignmentRow:{task_id:task,portal_scope:'event_operations'}},422,1],
  [{assignmentRow:null},422,1],
  [{assignmentRow:{id:assignment,task_id:task}},503,1],
  [{assignmentRow:{id:assignment,task_id:task,portal_scope:null}},200,2],
  [{eventTask:{id:task,promotion_only:false}},503,2],
 ]){
  const {db,reads,writes}=administrationFixture(changes)
  const response=await finalOperationsActionResponse(request(action,{assignment_id:assignment}),db,action)
  assert.equal(response.status,status)
  if(status===503)assert.equal((await response.json()).code,'promotion_task_read_unconfirmed')
  assert.equal(reads.length,readCount)
  assert.deepEqual(reads[0].filters,[['id',assignment]])
  if(readCount===2)assert.deepEqual(reads[1].filters,[['id',task]])
  assert.deepEqual(writes,status===200?[['upt_remove_task_assignment',{p_assignment:assignment}]]:[])
 }
})

test('event task form updates and removes only the requested event record',async()=>{
 const source='app/(app)/admin/management/event-tasks/page.tsx#'
 for(const [name,fields,changes,expected] of [
  ['updateAssignment',{operation:'remove',assignment_id:assignment},{},['upt_remove_task_assignment',{p_assignment:assignment}]],
  ['updateAssignment',{operation:'remove',assignment_id:assignment},{assignmentRow:{id:assignment,tasks:{event_id:null}}},null],
  ['updateAssignment',{task_id:task,user_id:crew},{},['upt_assign_task',{p_task:task,p_user:crew}]],
  ['updateAssignment',{task_id:task,user_id:crew},{eventTask:{id:task,event_id:null}},null],
  ['editEventTask',{task_id:task,title:'  Crew arrival  ',description:' Preserved detail '},{},
   ['upt_admin_update_event_task',{p_task:task,p_title:'Crew arrival',p_description:' Preserved detail '}]],
  ['editEventTask',{task_id:task,title:'Crew arrival',description:'x'.repeat(4001)},{},null],
 ]){
  const {db,reads,writes}=administrationFixture(changes)
  const action=source+name
  const response=await finalOperationsActionResponse(request(action,fields),db,action)
  assert.equal(response.status,expected?200:422)
  assert.deepEqual(writes,expected?[expected]:[])
  assert.deepEqual(reads,fields.user_id?[{table:'tasks',columns:'id,event_id',filters:[['id',task]]}]:fields.assignment_id?[{table:'task_assignments',columns:'id,tasks(event_id)',filters:[['id',assignment]]}]:[])
 }
})
test('event task edits verify the exact saved fields or report uncertainty in the same portal',async()=>{
 const source='app/(app)/admin/management/event-tasks/page.tsx#editEventTask'
 const fields={task_id:task,title:' Crew arrival ',description:' Preserved detail '}
 const correct={id:task,event_id:event,title:'Crew arrival',description:fields.description}
 for(const [record,reply,expected,state] of [
  [null,{data:task,error:null},200,'exact write receipt'],
  [correct,Error('connection lost'),200,'exact signed recovery'],
  [{...correct,event_id:null},{data:assignment,error:null},409,'wrong event scope'],
  [{...correct,title:'Different title'},{data:null,error:null},409,'wrong fields'],
  [Error('temporary read failure'),{data:assignment,error:null},409,'unavailable check'],
  [correct,{error:{code:'P0001'}},422,'known rejection'],
 ]){
  const f=administrationFixture({eventTask:record,taskWrite:{upt_admin_update_event_task:reply}})
  const req=request(source,fields)
  req.headers.set('accept-language','fr')
  const result=await finalOperationsActionResponse(req,f.db,source)
  assert.equal(result.status,expected,state)
  assert.deepEqual(f.writes,[['upt_admin_update_event_task',{p_task:task,p_title:correct.title,p_description:correct.description}]],state)
  assert.deepEqual(f.reads,expected===422||record===null?[]:[{table:'tasks',columns:'id,event_id,title,description',filters:[['id',task]]}],state)
  if(expected===409){
   const body=await result.json()
   assert.equal(body.code,'task_save_unconfirmed')
   assert.match(body.error,/Vérifiez les tâches/)
  }
 }
})
test('a later event assignment is never retried and an unconfirmed removal never becomes success',async()=>{
 const source='app/(app)/admin/management/event-tasks/page.tsx#updateAssignment'
 for(const [operation,fields,row,status] of [
  ['upt_assign_task',{task_id:task,user_id:crew},{id:assignment,task_id:task,user_id:crew},200],
  ['upt_assign_task',{task_id:task,user_id:crew},{id:assignment,task_id:task,user_id:person},409],
  ['upt_remove_task_assignment',{operation:'remove',assignment_id:assignment},{id:assignment,tasks:{event_id:event}},409],
 ]){
  const f=administrationFixture({assignmentRow:row,taskWrite:{[operation]:{data:undefined,error:null}}})
  const response=await finalOperationsActionResponse(request(source,fields),f.db,source)
  assert.equal(response.status,status)
  assert.equal(f.writes.length,1)
  assert.equal(f.writes[0][0],operation)
  if(operation==='upt_assign_task')assert.deepEqual(f.reads.at(-1),{table:'task_assignments',columns:'id,task_id,user_id',filters:[['task_id',task],['user_id',crew]]})
  else assert.deepEqual(f.reads,[{table:'task_assignments',columns:'id,tasks(event_id)',filters:[['id',assignment]]}])
 }
})
test('promotion discipline accepts only explicit valid reasons and evidence statuses',async()=>{
 const source='app/(app)/portals/administration/promotion-discipline/page.tsx#'
 for(const [name,fields,expected] of [
  ['unblock',{reason:' Log reconciliation complete ',user:crew},['upt_admin_unblock_promotion',{p_user:crew,p_reason:'Log reconciliation complete'}]],
  ['unblock',{reason:'  short  ',user:crew},null],
  ['reviewEvidence',{status:'inconclusive',reason:'Source not readable',evidence_id:assignment},
   ['upt_admin_review_promotion_evidence',{p_evidence:assignment,p_status:'inconclusive',p_details:'Source not readable'}]],
  ['reviewEvidence',{status:'accepted',reason:'Source not readable',evidence_id:assignment},null],
  ['reviewEvidence',{status:'verified',reason:'bad',evidence_id:assignment},null],
 ]){
  const {db,reads,writes}=administrationFixture()
  const action=source+name
  const response=await finalOperationsActionResponse(request(action,fields),db,action)
  assert.equal(response.status,expected?200:422)
  assert.deepEqual(reads,[])
  assert.deepEqual(writes,expected?[expected]:[])
 }
})

test('promotion actions do not claim success when the targeted task operation is unconfirmed',async()=>{
 for(const [name,fields,rpc,result] of [
  ['assignPromotionTask',{task_id:task,user_id:crew},'upt_admin_assign_event_promotion_task',{data:null,error:null}],
  ['assignPromotionTask',{operation:'classify',assignment_id:assignment,portal_scope:'promotion'},'upt_admin_classify_event_task_assignment',{data:task,error:null}],
  ['removePromotionAssignment',{assignment_id:assignment},'upt_remove_task_assignment',{data:true,error:null}],
 ]){
  const action=adminSource+name
  const {db,writes}=administrationFixture({taskWrite:{[rpc]:result}})
  const response=await finalOperationsActionResponse(request(action,fields),db,action)
  assert.equal(response.status,409,rpc)
  assert.deepEqual(writes.map(r=>r[0]),[rpc])
 }
})

test('event assignment removal distinguishes delayed proof from definitive rejection in all four languages',async()=>{
 const source='app/(app)/admin/management/event-tasks/page.tsx#updateAssignment'
 for(const [locale,copy] of Object.entries({
  nl:'Verwijdering niet bevestigd.',fr:'Suppression non confirmée.',
  en:'Removal unconfirmed.',de:'Entfernung nicht bestätigt.',
 })){
  for(const [reply,status] of [[Error('response lost'),409],[{data:undefined,error:null},409],
   [{data:null,error:{code:'P0001'}},422],[{data:null,error:null},200]]){
   const f=administrationFixture({taskWrite:{upt_remove_task_assignment:reply}})
   const req=request(source,{operation:'remove',assignment_id:assignment})
   req.headers.set('accept-language',locale)
   const result=await finalOperationsActionResponse(req,f.db,source)
   assert.equal(result.status,status,locale)
   assert.deepEqual(f.writes,[['upt_remove_task_assignment',{p_assignment:assignment}]])
   if(status===409){
    assert.equal(result.headers.get('cache-control'),'private, no-store')
    const body=await result.json()
    assert.equal(body.code,'task_removal_unconfirmed')
    assert.ok(body.error.startsWith(copy))
    assert.equal(body.refresh,undefined)
   }
  }
 }
})

test('promotion moderation confirms only a void update and does not replay a lost response',async()=>{
 const prefix='app/(app)/portals/administration/promotion-discipline/page.tsx#'
 for(const [name,rpc,fields] of [
  ['unblock','upt_admin_unblock_promotion',{user:crew,reason:'Confirmed in review notes'}],
  ['reviewEvidence','upt_admin_review_promotion_evidence',{evidence_id:assignment,status:'verified',reason:'Confirmed in review notes'}],
 ])for(const [response,status] of [[{data:null,error:null},200],[{},409],[{data:true,error:null},409],
  [Error('lost response'),409],[{data:null,error:{code:'22023'}},422]]){
  const f=administrationFixture({taskWrite:{[rpc]:response}})
  const action=prefix+name
  const result=await finalOperationsActionResponse(request(action,fields),f.db,action)
  assert.equal(result.status,status,name)
  assert.equal(f.writes.length,1)
  const body=await result.json()
  if(status===200){assert.deepEqual(decode(body.value,new FormData()),{saved:true});assert.equal(body.refresh,true)}
  else {
   assert.equal(body.refresh,undefined)
   if(status===409)assert.equal(body.code,'promotion_moderation_unconfirmed')
  }
 }
})


for(const mode of ['assign','remove','promote','remove-promotion'])for(const interruption of ['abort','timeout'])test('event task '+mode+' stops on lookup '+interruption+' and never writes',async t=>{
 if(interruption==='timeout')t.mock.timers.enable({apis:['setTimeout']})
 const {db,writes}=administrationFixture()
 const controller=new AbortController()
 const isRemove=mode==='remove'||mode==='remove-promotion'
 const promotion=mode==='promote'||mode==='remove-promotion'
 let started,finish,readSignal
 const lookupStarted=new Promise(resolve=>{started=resolve})
 const lookup=new Promise(resolve=>{finish=resolve})
 db.from=table=>{
  if(table==='event_members'||table==='tasks'&&mode==='remove-promotion'){
   const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:table==='event_members'?{user_id:crew}:{id:task,event_id:event,promotion_only:false},error:null})}
   return q
  }
  assert.equal(table,isRemove?'task_assignments':'tasks')
  const q={select:()=>q,eq:()=>q,retry:()=>q,abortSignal(signal){readSignal=signal;return q},
   maybeSingle(){started();return lookup}}
  return q
 }
 const action=promotion?adminSource+(isRemove?'removePromotionAssignment':'assignPromotionTask'):'app/(app)/admin/management/event-tasks/page.tsx#updateAssignment'
 const input=isRemove?{operation:'remove',assignment_id:assignment}:{task_id:task,user_id:crew}
 const response=finalOperationsActionResponse(request(action,input,controller.signal),db,action)
 await lookupStarted
 if(interruption==='abort')controller.abort()
 else t.mock.timers.tick(6001)
 await new Promise(resolve=>setImmediate(resolve))
 const readWasAborted=readSignal?.aborted
 finish({data:isRemove?{id:assignment,task_id:task,portal_scope:'promotion',tasks:{event_id:event}}:{id:task,event_id:event},error:null})
 const result=await response
 assert.equal(result.status,503)
 assert.equal(readWasAborted,true)
 assert.deepEqual(writes,[])
})

test('promotion assignment abort during dependent member checks prevents any assignment write',async()=>{
 const {db,writes}=administrationFixture()
 const originalFrom=db.from
 const controller=new AbortController()
 let started,finish,readSignal
 const lookupStarted=new Promise(resolve=>{started=resolve})
 const lookup=new Promise(resolve=>{finish=resolve})
 db.from=table=>{
  if(table!=='event_members')return originalFrom(table)
  const q={select:()=>q,eq:()=>q,retry:()=>q,abortSignal(signal){readSignal=signal;return q},
   maybeSingle(){started();return lookup}}
  return q
 }
 const action=adminSource+'assignPromotionTask'
 const response=finalOperationsActionResponse(request(action,{task_id:task,user_id:crew},controller.signal),db,action)
 await lookupStarted
 controller.abort()
 try{
  assert.equal((await response).status,503)
  assert.equal(readSignal.aborted,true)
 }finally{finish({data:{user_id:crew},error:null})}
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(writes,[])
})

for(const [workspace,action,fields] of [
 ['promotion',adminSource+'removePromotionAssignment',{assignment_id:assignment}],
 ['event tasks','app/(app)/admin/management/event-tasks/page.tsx#updateAssignment',{operation:'remove',assignment_id:assignment}],
])test('leaving Worker '+workspace+' cancels pending removal and never claims the late result',async()=>{
 const {db,writes}=administrationFixture()
 const rpc=db.rpc
 const controller=new AbortController()
 let ready,release,signal
 const started=new Promise(resolve=>{ready=resolve})
 db.rpc=(name,args)=>{
  if(name!=='upt_remove_task_assignment')return rpc(name,args)
  writes.push([name,args])
  const result={
   retry(enabled){assert.equal(enabled,false);return result},
   abortSignal(current){signal=current;return result},
   then(resolve){return new Promise(finish=>{release=()=>finish({data:null,error:null});ready()}).then(resolve)},
  }
  return result
 }
 const pending=finalOperationsActionResponse(request(action,fields,controller.signal),db,action)
 await started
 controller.abort()
 try{
  const result=await pending
  assert.equal(signal.aborted,true)
  assert.equal(result.status,409)
  const body=await result.json()
  assert.equal(body.code,'task_removal_unconfirmed')
  assert.equal(body.refresh,undefined)
 }finally{release()}
 await new Promise(setImmediate)
 assert.deepEqual(writes,[['upt_remove_task_assignment',{p_assignment:assignment}]])
})

for(const [actionName,fields,rpc,lookup] of [
 ['editEventTask',{task_id:task,title:'Crew arrival',description:'Revised arrival details'},'upt_admin_update_event_task',[]],
 ['updateAssignment',{task_id:task,user_id:crew},'upt_assign_task',[{table:'tasks',columns:'id,event_id',filters:[['id',task]]}]],
])test('closing event task '+actionName+' cancels its mutation transport and never starts a late recovery read',async t=>{
 const action='app/(app)/admin/management/event-tasks/page.tsx#'+actionName
 const f=administrationFixture(),controller=new AbortController(),start=Promise.withResolvers(),reply=Promise.withResolvers()
 const initial=f.db.rpc
 f.db.rpc=(name,args)=>{
  if(name!==rpc)return initial(name,args)
  f.writes.push([name,args])
  let retry,signal
  const q={
   retry(value){retry=value;return q},
   abortSignal(value){signal=value;return q},
   then(resolve,reject){start.resolve([retry,signal]);return reply.promise.then(resolve,reject)},
  }
  return q
 }
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const result=finalOperationsActionResponse(request(action,fields,controller.signal),f.db,action)
  const [retry,signal]=await start.promise
  controller.abort()
  const settled=await Promise.race([result,new Promise(resolve=>setImmediate(()=>resolve(null)))])
  assert.equal(settled?.status,409)
  assert.equal((await settled.json()).code,'task_save_unconfirmed')
  assert.equal(retry,false)
  assert.ok(signal instanceof AbortSignal)
  assert.equal(signal.aborted,true)
  reply.resolve({data:null,error:null})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(f.writes.length,1)
  assert.deepEqual(f.reads,lookup)
 }finally{
  reply.resolve({data:null,error:null})
  t.mock.timers.reset()
 }
})

test('closing event tasks while checking an uncertain receipt stops the read without recommitting the edit',async()=>{
 const action='app/(app)/admin/management/event-tasks/page.tsx#editEventTask'
 const fields={task_id:task,title:'Crew arrival',description:'Revised arrival details'}
 const rpc='upt_admin_update_event_task'
 const f=administrationFixture({taskWrite:{[rpc]:{data:null,error:{code:'FETCH_ERROR'}}}})
 const controller=new AbortController(),started=Promise.withResolvers(),reply=Promise.withResolvers()
 let checkedSignal
 f.db.from=table=>{
  assert.equal(table,'tasks')
  const predicates=[]
  const q={
   select(columns){assert.equal(columns,'id,event_id,title,description');return q},
   eq(name,value){predicates.push([name,value]);return q},
   retry(value){assert.equal(value,false);return q},
   abortSignal(signal){checkedSignal=signal;return q},
   maybeSingle(){assert.deepEqual(predicates,[['id',task]]);started.resolve();return reply.promise},
  }
  return q
 }
 const waiting=finalOperationsActionResponse(request(action,fields,controller.signal),f.db,action)
 await started.promise
 controller.abort()
 try{
  const result=await Promise.race([waiting,new Promise(resolve=>setImmediate(()=>resolve(null)))])
  assert.equal(result?.status,409)
  assert.equal((await result.json()).code,'task_save_unconfirmed')
  assert.equal(checkedSignal.aborted,true)
 }finally{
  reply.resolve({data:{id:task,event_id:event,title:fields.title,description:fields.description},error:null})
 }
 await waiting
 assert.deepEqual(f.writes,[[rpc,{p_task:task,p_title:fields.title,p_description:fields.description}]])
})

test('leaving during the classified promotion assignment write never confirms a late result',async()=>{
 const action=adminSource+'assignPromotionTask'
 for(const portal_scope of ['promotion','event_operations']){
  const parent=new AbortController()
  const started=Promise.withResolvers(),reply=Promise.withResolvers()
  const f=administrationFixture()
  const attempts=[]
  const db={...f.db,rpc(name,payload){
   if(name!=='upt_admin_classify_event_task_assignment')return f.db.rpc(name,payload)
   attempts.push(payload)
   return {
    retry(enabled){assert.equal(enabled,false);return this},
    abortSignal(signal){started.resolve(signal);return reply.promise},
   }
  }}
  const pending=finalOperationsActionResponse(request(action,{operation:'classify',assignment_id:assignment,portal_scope},parent.signal),db,action)
  const signal=await started.promise
  assert.ok(signal instanceof AbortSignal)
  parent.abort()
  reply.resolve({data:assignment,error:null})
  const response=await pending
  assert.equal(response.status,409)
  assert.equal((await response.json()).refresh,undefined)
  assert.equal(signal.aborted,true)
  assert.deepEqual(attempts,[{p_assignment:assignment,p_scope:portal_scope}])
 }
})

test('campaign staff begin only an eligible promotion task and never refresh on an unconfirmed start',async()=>{
 const action=memberSource+'changePromotionTaskStatus'
 const live={id:assignment,status:'NOT STARTED',confirmed_at:null,portal_scope:'promotion'}
 for(const [row,intent,restriction,ack,status,write] of [
  [live,'IN PROGRESS',{data:false,error:null},{data:assignment,error:null},200,true],
  [{...live,status:'IN PROGRESS'},'IN PROGRESS',{data:false,error:null},{data:assignment,error:null},200,true],
  [{...live,status:'IN PROGRESS',confirmed_at:'2028-07-14T18:00:00Z'},'IN PROGRESS',{data:false,error:null},null,422,false],
  [{...live,status:'COMPLETED'},'IN PROGRESS',{data:false,error:null},null,422,false],
  [live,'COMPLETED',{data:false,error:null},null,422,false],
  [live,'IN PROGRESS',{data:true,error:null},null,422,false],
  [live,'IN PROGRESS',{data:'false',error:null},null,503,false],
  [live,'IN PROGRESS',{data:false,error:{code:'503'}},null,503,false],
  [live,'IN PROGRESS',{data:false,error:null},{data:task,error:null},422,true],
  [live,'IN PROGRESS',{data:false,error:null},{data:assignment},422,true],
  [live,'IN PROGRESS',{data:false,error:null},{data:null,error:{code:'22023'}},422,true],
 ]){
  const starts=[],reads=[]
  const db={
   auth:{getUser:async()=>({data:{user:{id:person}},error:null})},
   rpc(name,args){
    if(name==='upt_current_session_context')return Promise.resolve({data:[{
     id:person,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false,
    }],error:null})
    if(name==='upt_my_portal_assignments')return Promise.resolve({data:[{
     portal:'promotion',role:'promoter',approved:true,revoked_at:null,
    }],error:null})
    if(name==='upt_promotion_is_blocked')return Promise.resolve(restriction)
    assert.equal(name,'upt_start_promotion_task')
    starts.push(args)
    return {
     retry(enabled){assert.equal(enabled,false);return this},
     abortSignal(signal){assert.ok(signal instanceof AbortSignal);return Promise.resolve(ack)},
    }
   },
   from(table){
    assert.equal(table,'task_assignments')
    const filters=[]
    const query={
     select:()=>query,
     eq(k,v){filters.push([k,v]);return query},
     maybeSingle:async()=>{reads.push(filters);return {data:row,error:null}},
    }
    return query
   },
  }
  const response=await finalOperationsActionResponse(request(action,{assignment_id:assignment,status:intent}),db,action)
  assert.equal(response.status,status,JSON.stringify([row,intent,restriction,ack]))
  const result=await response.json()
  assert.equal(result.refresh,status===200?true:undefined)
  if(status===503)assert.equal(result.code,'promotion_task_read_unconfirmed')
  assert.deepEqual(starts,write?[{p_assignment:assignment}]:[])
  assert.deepEqual(reads,restriction.data===false&&restriction.error===null?[[['id',assignment],['user_id',person]]]:[])
 }
})
