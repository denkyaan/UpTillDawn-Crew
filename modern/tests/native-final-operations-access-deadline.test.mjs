import test from 'node:test'
import assert from 'node:assert/strict'
import {encode} from '../../lib/migration/wire.ts'
import {finalOperationsActionResponse} from '../src/api/native-final-operations-actions.ts'
import {MAIN_ORIGIN} from '../src/api/runtime-scope.ts'

const person='02a29b08-f5b3-4f40-8ae4-c0d8c652a063'
const inbox='app/(app)/portals/administration/modules/[slug]/page.tsx#markAllAdministrationNotificationsRead'
const planning='app/(app)/portals/administration/rosters/page.tsx#changeStatus'
const accessOps=new Set(['upt_current_session_context','upt_is_admin','upt_my_portal_assignments'])
const delegate={portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}
const valid=role=>({id:person,role,effective_role:role,approved:true,account_blocked:false,is_owner:false})
function request(action,signal,values={}){
 const form=new FormData()
 for(const [key,value] of Object.entries(values))form.set(key,value)
 const body=new FormData()
 body.set('_id',action);body.set('_args',JSON.stringify(encode([form],body)))
 return new Request(MAIN_ORIGIN+'/api/migration/actions',{method:'POST',
  headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin'},body,signal})
}
function setup({role='staff',hold,assignment=delegate,records=[valid(role)],admin=role==='admin'}={}){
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
   if(!accessOps.has(name))return Promise.resolve(ok(1))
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
