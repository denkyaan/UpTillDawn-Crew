import test from 'node:test'
import assert from 'node:assert/strict'
import {encode} from '../../lib/migration/wire.ts'
import {finalOperationsActionResponse} from '../src/api/native-final-operations-actions.ts'
import {MAIN_ORIGIN} from '../src/api/runtime-scope.ts'

const person='02a29b08-f5b3-4f40-8ae4-c0d8c652a063'
const inbox='app/(app)/portals/administration/modules/[slug]/page.tsx#markAllAdministrationNotificationsRead'
const draft='app/(app)/portals/administration/modules/[slug]/page.tsx#saveAdministrationEventDraft'
const planning='app/(app)/portals/administration/rosters/page.tsx#changeStatus'
const accessOps=new Set(['upt_current_session_context','upt_is_admin','upt_my_portal_assignments'])
const delegate={portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}
const valid=role=>({id:person,role,effective_role:role,approved:true,account_blocked:false,is_owner:false})
function request(action,signal,values={},headers={}){
 const form=new FormData()
 for(const [key,value] of Object.entries(values))for(const item of Array.isArray(value)?value:[value])form.append(key,item)
 const body=new FormData()
 body.set('_id',action);body.set('_args',JSON.stringify(encode([form],body)))
 return new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
  headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin',...headers},body,signal})
}
function setup({role='staff',hold,assignment=delegate,records=[valid(role)],admin=role==='admin',write=()=>Promise.resolve({data:1,error:null})}={}){
 const entered=Promise.withResolvers(),response=Promise.withResolvers(),calls=[]
 const reply={
  user:{user:{id:person}},
  upt_current_session_context:records,
  upt_is_admin:admin,
  upt_my_portal_assignments:[assignment],
 }
 const ok=data=>({data,error:null})
 const read=async name=>{
  if(name===hold){entered.resolve();return await response.promise}
  return ok(reply[name])
 }
 const db={
  auth:{getUser:()=>{calls.push({name:'user'});return read('user')}},
  rpc(name,args){
   const log={name,args};calls.push(log)
   if(!accessOps.has(name))return write(name,args)
   const query={retry(enabled){log.retry=enabled;return query},
    abortSignal(signal){log.signal=signal;return query},
    then(resolve,reject){return read(name).then(resolve,reject)}}
   return query
  },
 }
 return {db,calls,entered,release:()=>response.resolve(ok(reply[hold]))}
}
for(const [hold,role,action,expected] of [
 ['user','staff',inbox,['user']],
 ['upt_current_session_context','staff',inbox,['user','upt_current_session_context']],
 ['upt_is_admin','admin',planning,['user','upt_current_session_context','upt_is_admin']],
 ['upt_my_portal_assignments','staff',inbox,['user','upt_current_session_context','upt_my_portal_assignments']],
])test('pending '+hold+' releases the final operation without running it',async t=>{
 const f=setup({hold,role})
 t.mock.timers.enable({apis:['setTimeout']})
 let outcome
 const pending=finalOperationsActionResponse(request(action),f.db,action)
 const observed=pending.then(value=>{outcome=value})
 try{
  await f.entered.promise
  t.mock.timers.tick(6_500)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(outcome?.status,503)
  assert.equal((await outcome.json()).code,'action_unavailable')
  assert.equal(outcome.headers.get('Cache-Control'),'private, no-store')
  assert.deepEqual(f.calls.map(x=>x.name),expected)
  const held=f.calls.at(-1)
  if(hold!=='user'){
   assert.equal(held.signal.aborted,true)
   assert.equal(held.retry,false)
  }
 }finally{f.release();await observed;t.mock.timers.reset()}
 assert.deepEqual(f.calls.map(x=>x.name),expected)
})
test('leaving the portal ends a pending read and does not later mark notifications',async()=>{
 const f=setup({hold:'upt_my_portal_assignments'}),controller=new AbortController()
 const pending=finalOperationsActionResponse(request(inbox,controller.signal),f.db,inbox)
 try{
  await f.entered.promise
  controller.abort()
  const settled=await Promise.race([pending,new Promise(resolve=>setImmediate(()=>resolve(null)))])
  assert.equal(settled?.status,503)
 }finally{f.release();await pending}
 assert.deepEqual(f.calls.map(x=>x.name),['user','upt_current_session_context','upt_my_portal_assignments'])
})
test('only a currently approved Administration assignment may confirm the inbox update',async()=>{
 for(const [row,expected] of [[delegate,200],[{...delegate,approved:false},422],
  [{...delegate,revoked_at:'2042-06-01'},422],[{...delegate,portal:'promotion'},422]]){
  const f=setup({assignment:row})
  assert.equal((await finalOperationsActionResponse(request(inbox),f.db,inbox)).status,expected)
  const writes=f.calls.filter(x=>x.name==='upt_manage_own_notification_inbox')
  assert.equal(writes.length,expected===200?1:0)
 }
})


test('duplicate or malformed access snapshots never fall through to a portal assignment',async()=>{
 for(const records of [[valid('staff'),valid('staff')],[{...valid('staff'),approved:'true'}],{row:valid('staff')}]){
  const f=setup({records})
  const result=await finalOperationsActionResponse(request(inbox),f.db,inbox)
  assert.equal(result.status,503)
  assert.deepEqual(f.calls.map(x=>x.name),['user','upt_current_session_context'])
 }
})

test('delegated Administration can work an inbox but cannot approve or apply a roster',async()=>{
 for(const [action,intent] of [[planning,'approve'],[planning,'reject'],[planning.replace('changeStatus','shiftAction'),'apply']]){
  const f=setup()
  const response=await finalOperationsActionResponse(request(action,undefined,{action:intent,id:person,note:'fixture'}),f.db,action)
  assert.equal(response.status,422)
  assert.deepEqual(f.calls.map(x=>x.name),['user','upt_current_session_context'])
 }
 const action=planning.replace('changeStatus','shiftAction')
 const f=setup({role:'admin',admin:false})
 assert.equal((await finalOperationsActionResponse(request(action,undefined,{action:'apply',id:person}),f.db,action)).status,422)
 assert.deepEqual(f.calls.map(x=>x.name),['user','upt_current_session_context','upt_is_admin'])
})

const draftId='54f0685e-598a-408f-9891-bd2b7994e16b'
const draftFields={
 event_id:draftId,name:' Fictional production meeting ',venue:' Community hall ',
 start_at:'2028-07-26T19:00:00+02:00',end_at:'2028-07-26T22:30:00+02:00',
}
const draftRpcArgs={
 p_event_id:draftId,p_name:'Fictional production meeting',p_venue:'Community hall',
 p_start_at:'2028-07-26T17:00:00.000Z',p_end_at:'2028-07-26T20:30:00.000Z',
}
test('Worker Administration can save both an edited address and a draft from an older client without wiping its location',async()=>{
 for(const [fields,name,argumentsExpected] of [
  [{},'upt_administration_save_event_draft',draftRpcArgs],
  [{address:' Fixture Avenue 9 ',latitude:'50.85',longitude:'+4.35'},
   'upt_administration_save_located_event_draft',{...draftRpcArgs,p_address:'Fixture Avenue 9',p_latitude:50.85,p_longitude:4.35}],
  [{address:'',latitude:'',longitude:''},'upt_administration_save_located_event_draft',
   {...draftRpcArgs,p_address:null,p_latitude:null,p_longitude:null}],
 ]){
  const f=setup({write:()=>Promise.resolve({data:draftId,error:null})})
  const response=await finalOperationsActionResponse(request(draft,undefined,{...draftFields,...fields}),f.db,draft)
  assert.equal(response.status,200)
  assert.deepEqual(await response.json(),{redirect:'/portals/administration/modules/events?draft='+draftId})
  assert.deepEqual(f.calls.filter(call=>!accessOps.has(call.name)&&call.name!=='user'),[{name,args:argumentsExpected}])
 }
})

test('incomplete coordinates, invalid calendar dates, and a reversed schedule never save a draft',async()=>{
 for(const revision of [
  {address:'Fixture Avenue 9',latitude:'50.85'},
  {address:'Fixture Avenue 9',latitude:'',longitude:'4.35'},
  {address:'Fixture Avenue 9',latitude:'91.0',longitude:'4.35'},
  {address:'a'.repeat(501),latitude:'',longitude:''},
  {start_at:'2028-02-30T12:00:00Z'},
  {end_at:'2028-07-26T10:00:00+02:00'},
 ]){
  const f=setup({write:()=>assert.fail('an invalid draft cannot be written')})
  const response=await finalOperationsActionResponse(request(draft,undefined,{...draftFields,...revision}),f.db,draft)
  assert.equal(response.status,422,JSON.stringify(revision))
  assert.equal((await response.json()).code,'action_failed')
 }
})

test('an uncertain event draft receipt keeps the recovery guidance in the employee locale without automatic retry',async()=>{
 for(const [headers,expected,receipt] of [
  [{Cookie:'theme=dark; uptilldawn-language=fr', 'Accept-Language':'nl'},/brouillons d’événement/,{data:null,error:null}],
  [{'Accept-Language':'de-CH'},/Veranstaltungsentwürfe/,{data:'d8436586-d50d-4261-9608-9a2171816b4c',error:null}],
  [{'Accept-Language':'en-US'},/event drafts/,{data:draftId}],
  [{},/evenementconcepten/,{data:draftId,error:{code:'timeout'}}],
 ]){
  let retries,operationCount=0
  const wrapper={retry(enabled){retries=enabled;return wrapper},abortSignal(signal){
   assert.ok(signal instanceof AbortSignal)
   return Promise.resolve(receipt)
  }}
  const f=setup({write:()=>{operationCount++;return wrapper}})
  const response=await finalOperationsActionResponse(request(draft,undefined,draftFields,headers),f.db,draft)
  assert.equal(response.status,409)
  assert.equal(response.headers.get('Cache-Control'),'private, no-store')
  const result=await response.json()
  assert.equal(result.code,'event_draft_save_unconfirmed')
  assert.match(result.error,expected)
  assert.equal(result.redirect,undefined)
  assert.equal(retries,false)
  assert.equal(operationCount,1)
 }
})

test('Worker event creation normalizes the repeated Belgian hour with explicit offsets and only follows a returned draft',async()=>{
 const selection={name:'  Fictional autumn venue  ',venue:' ',
  start_at:'2028-10-29T02:30:00+02:00',end_at:'2028-10-29T02:30:00+01:00'}
 const expected={p_event_id:null,p_name:'Fictional autumn venue',p_venue:null,
  p_start_at:'2028-10-29T00:30:00.000Z',p_end_at:'2028-10-29T01:30:00.000Z'}
 for(const [receipt,status,code] of [
  [{data:draftId.toUpperCase(),error:null},200,null],
  [{data:null,error:{code:'23514'}},422,'action_failed'],
  [{data:{id:draftId},error:null},409,'event_draft_save_unconfirmed'],
  [new Error('Synthetic connection lost'),409,'event_draft_save_unconfirmed'],
 ]){
  const f=setup({write:()=>receipt instanceof Error?Promise.reject(receipt):Promise.resolve(receipt)})
  const response=await finalOperationsActionResponse(request(draft,undefined,selection),f.db,draft)
  assert.equal(response.status,status)
  const result=await response.json()
  if(status===200)assert.deepEqual(result,{redirect:'/portals/administration/modules/events?draft='+draftId})
  else assert.deepEqual([result.code,result.redirect],[code,undefined])
  assert.deepEqual(f.calls.filter(call=>!accessOps.has(call.name)&&call.name!=='user'),
   [{name:'upt_administration_save_event_draft',args:expected}])
 }
 for(const fields of [
  {...selection,event_id:'not selected'},{...selection,name:['One','Two']},
  {...selection,venue:new File(['Fixture address'],'venue.txt')},
  {...selection,start_at:'2028-10-29T02:30:00'},{...selection,start_at:'2028-10-29T02:30:00+29:00'},
  {...selection,start_at:selection.end_at,end_at:selection.start_at},
 ]){
  const f=setup({write:()=>assert.fail('never save the misconfigured draft')})
  const response=await finalOperationsActionResponse(request(draft,undefined,fields),f.db,draft)
  assert.equal(response.status,422)
  assert.deepEqual(f.calls.filter(call=>!accessOps.has(call.name)&&call.name!=='user'),[])
 }
})

test('promotion evidence review distinguishes a confirmed final choice, definite refusal and unavailable receipt',async()=>{
 const id='app/(app)/portals/administration/promotion-discipline/page.tsx#reviewEvidence'
 for(const [choice,receipt,expected,language] of [
  ['verified',{data:null,error:null},200,'fr'],
  ['rejected',{data:null,error:null},200,'de'],
  ['inconclusive',{data:null,error:null},200,'en'],
  ['verified',{data:null,error:{code:'22023'}},422,'en'],
  ['inconclusive',{data:true,error:null},409,'fr'],
  ['rejected',new Error('Synthetic receipt interrupted'),409,'de'],
  ['verified',{data:null},409,'en'],
 ]){
  const writes=[]
  const f=setup({role:'admin',write:(name,args)=>{
   writes.push([name,args])
   return receipt instanceof Error?Promise.reject(receipt):Promise.resolve(receipt)
  }})
  const req=request(id,undefined,{evidence_id:draftId,status:choice,reason:'  Manual review completed  '},{
   Cookie:'theme=dark; uptilldawn-language='+language,'Accept-Language':'nl',
  })
  const response=await finalOperationsActionResponse(req,f.db,id)
  assert.equal(response.status,expected)
  const result=await response.json()
  if(expected===200)assert.equal(result.refresh,true)
  else assert.equal(result.refresh,undefined)
  if(expected===409){
   assert.equal(result.code,'promotion_moderation_unconfirmed')
   assert.match(result.error,{fr:/confirm/,de:/bestätigt/,en:/confirm/}[language])
  }
  assert.deepEqual(writes,[['upt_admin_review_promotion_evidence',{
   p_evidence:draftId,p_status:choice,p_details:'Manual review completed',
  }]])
 }
 for(const fields of [{status:'pending',reason:'Still awaiting information'},
  {status:'verified',reason:'short'}]){
  const f=setup({role:'admin',write:()=>assert.fail('no moderation when the input is incomplete')})
  const response=await finalOperationsActionResponse(request(id,undefined,{...fields,evidence_id:draftId}),f.db,id)
  assert.equal(response.status,422)
 }
})
