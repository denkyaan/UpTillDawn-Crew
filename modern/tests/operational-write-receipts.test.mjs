import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'
import {memoryDB} from './fixtures/in-memory-indexed-db.mjs'

const person='10000000-0000-4000-8000-000000000001'
const channel='10000000-0000-4000-8000-000000000002'
const operation='10000000-0000-4000-8000-000000000003'
const responseId='10000000-0000-4000-8000-000000000004'
const assignment='10000000-0000-4000-8000-000000000005'
const source=new URL('../src/lib/operational-writes.ts',import.meta.url).href
const outbox=new URL('../src/lib/chat-outbox.ts',import.meta.url).href
const fakeDb='data:text/javascript,export const supabase=()=>globalThis.__receiptFixture.db'
const hooks=registerHooks({
 resolve(specifier,ctx,next){
  if(ctx.parentURL===outbox){
   if(specifier==='./operational-writes')return next(source,ctx)
   if(specifier==='./supabase')return {url:fakeDb,shortCircuit:true}
  }
  if (ctx.parentURL?.split('?')[0]===source) {
   if(specifier==='./supabase')return {url:fakeDb,shortCircuit:true}
   if(specifier==='../shared/identity')return next(new URL('../shared/identity.ts',source).href,ctx)
  }
  return next(specifier,ctx)
 },
 load(url,ctx,next){
  const result=next(url,ctx)
  if(url.split('?')[0]!==source)return result
  const code=String(result.source)
  const needle='import.meta.env.VITE_MIGRATION_ALLOW_WRITES'
  assert.ok(code.includes(needle))
  return {...result,source:code.replace(needle,url.endsWith('?display-only')?'"false"':'"true"')}
 }
})
const writes=await import(source)
const readonly=await import(source+'?display-only')
const chat=await import(outbox)
test.after(()=>hooks.deregister())

function fixture(t){
 const calls=[],active={id:person,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false}
 const state={session:{data:{session:{user:{id:person}}},error:null},identity:{data:[active],error:null},ack:{data:responseId,error:null}}
 globalThis.__receiptFixture={db:{auth:{async getUser(){return {data:{user:{id:person}}}},async getSession(){calls.push(['session']);return state.session}},async rpc(name,args){
  calls.push([name,args]);return name==='upt_current_session_context'?state.identity:state.ack
 }}}
 t.after(()=>delete globalThis.__receiptFixture)
 return {calls,state,active}
}
const input={operationId:operation,channelId:channel,body:'  Fixture message  ',replyTo:responseId}
test('display-only mode never opens a work or chat write',async t=>{
 const {calls}=fixture(t)
 await assert.rejects(readonly.confirmOwnTask(assignment),/migration_writes_not_enabled/)
 await assert.rejects(readonly.sendOwnChatMessage(input),/migration_writes_not_enabled/)
 assert.deepEqual(calls,[])
})
test('blank inputs and out-of-range messages stop before reading the session',async t=>{
 const {calls}=fixture(t)
 await assert.rejects(writes.confirmOwnTask(''),/invalid_identifier/)
 await assert.rejects(writes.updateOwnTaskStatus(assignment,'unknown'),/invalid_task_status/)
 for(const body of ['', '   ', 'a'.repeat(4001)])await assert.rejects(writes.sendOwnChatMessage({...input,body}),/invalid_message/)
 assert.deepEqual(calls,[])
})
test('missing or failed session has no write side effects',async t=>{
 const {calls,state}=fixture(t)
 state.session={data:{session:null},error:null}
 await assert.rejects(writes.markOwnChatRead(channel),/authentication_required/)
 assert.deepEqual(calls,[['session']])
})
test('identity reads must confirm the active person before the requested operation',async t=>{
 const {calls,state,active}=fixture(t)
 for(const data of [null,[],[active,active],[active,{...active,approved:false}],[{...active,approved:false}],[{...active,account_blocked:true}],[{...active,id:responseId}]]){
  state.identity={data,error:null}; calls.length=0
  await assert.rejects(writes.markOwnChatRead(channel),/authorization_failed/)
  assert.deepEqual(calls,[['session'],['upt_current_session_context',undefined]])
 }
})
test('task confirmation, task progress and marking a chat read call the exact operation once',async t=>{
 const {calls,state}=fixture(t)
 state.ack={data:assignment,error:null}
 await writes.confirmOwnTask(assignment)
 await writes.updateOwnTaskStatus(assignment,'COMPLETED')
 state.ack={data:null,error:null}
 await writes.markOwnChatRead(channel)
 assert.deepEqual(calls.filter(([key])=>!['session','upt_current_session_context'].includes(key)),[
  ['upt_confirm_task_assignment',{p_assignment:assignment}],
  ['upt_update_task_status',{p_assignment:assignment,p_status:'COMPLETED'}],
  ['upt_mark_chat_read',{p_channel:channel}]
 ])
})
test('unconfirmed task and read responses are not reported as successful',async t=>{
 const {state}=fixture(t)
 state.ack={data:null,error:{message:'fixture unavailable'}}
 await assert.rejects(writes.confirmOwnTask(assignment),/task_confirmation_rejected/)
 await assert.rejects(writes.updateOwnTaskStatus(assignment,'IN PROGRESS'),/task_status_rejected/)
 await assert.rejects(writes.markOwnChatRead(channel),/chat_read_rejected/)
})
test('the chat receipt preserves a single operation and accepts the UUID returned by the RPC',async t=>{
 const {calls}=fixture(t)
 assert.equal(await writes.sendOwnChatMessage(input),responseId)
 assert.deepEqual(calls.slice(2),[['upt_send_chat_message_operation_v2',{
  p_operation:operation,p_channel:channel,p_body:'Fixture message',p_reply_to:responseId,p_mention_ids:[]
 }]])
})
test('a missing or malformed chat receipt never acknowledges an outbox send',async t=>{
 const {calls,state}=fixture(t)
 for(const data of [null,'','pending','00000000-0000-0000-0000-000000000000']){
  state.ack={data,error:null}
  calls.length=0
  await assert.rejects(writes.sendOwnChatMessage(input),/chat_send_rejected/)
  assert.equal(calls.filter(([name])=>name==='upt_send_chat_message_operation_v2').length,1)
 }
})

test('the real outbox retains text until the server returns a valid receipt on the same operation',async t=>{
 const {state,calls}=fixture(t)
 for(const [key,value] of Object.entries({indexedDB:memoryDB(),navigator:{onLine:true}})){
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,key)
  Object.defineProperty(globalThis,key,{configurable:true,value})
  t.after(()=>descriptor?Object.defineProperty(globalThis,key,descriptor):delete globalThis[key])
 }
 const item=await chat.enqueueText(person,channel,'Message kept until acknowledged')
 state.ack={data:'pending',error:null}
 assert.equal(await chat.flushOwnText(person),0)
 assert.deepEqual((await chat.pendingText(person)).map(x=>[x.id,x.attempts,x.lastError]),[[item.id,1,'retry_needed']])
 assert.deepEqual(calls.filter(([name])=>name==='upt_send_chat_message_operation_v2').map(([,args])=>args.p_operation),[item.id])
 state.ack={data:responseId,error:null}
 assert.equal(await chat.flushOwnText(person),1)
 assert.deepEqual(await chat.pendingText(person),[])
 assert.deepEqual(calls.filter(([name])=>name==='upt_send_chat_message_operation_v2').map(([,args])=>args.p_operation),[item.id,item.id])
})

test('standalone chat accepts a full-length message and retries the same operation without inserting a reply target',async t=>{
 const {calls,state}=fixture(t)
 const exactBody='  '+'é'.repeat(4000)+'  '
 for(const replyTo of [undefined,null,responseId]){
  for(const [ack,confirmed] of [
   [{data:responseId,error:{message:'fictional worker timeout'}},false],
   [{data:responseId,error:null},true],
  ]){
   calls.length=0
   state.ack=ack
   const pending=writes.sendOwnChatMessage({operationId:operation,channelId:channel,body:exactBody,replyTo})
   if(confirmed)assert.equal(await pending,responseId)
   else await assert.rejects(pending,/chat_send_rejected/)
   assert.deepEqual(calls,[
    ['session'],['upt_current_session_context',undefined],
    ['upt_send_chat_message_operation_v2',{
     p_operation:operation,p_channel:channel,p_body:'é'.repeat(4000),
     p_reply_to:replyTo??undefined,p_mention_ids:[],
    }],
   ])
  }
 }
 for(const fields of [{replyTo:'missing message identifier'},{channelId:'old stale channel'},{operationId:''}]){
  calls.length=0
  await assert.rejects(writes.sendOwnChatMessage({...input,...fields}),/invalid_identifier/)
  assert.deepEqual(calls,[])
 }
})

test('the outbox retains the previous account draft if the browser session changes after the user read',async t=>{
 const {state,calls,active}=fixture(t)
 for(const [key,value] of Object.entries({indexedDB:memoryDB(),navigator:{onLine:true}})){
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,key)
  Object.defineProperty(globalThis,key,{configurable:true,value})
  t.after(()=>descriptor?Object.defineProperty(globalThis,key,descriptor):delete globalThis[key])
 }
 const item=await chat.enqueueText(person,channel,'Private draft stays with its own account')
 state.session={data:{session:{user:{id:responseId}}},error:null}
 state.identity={data:[{...active,id:responseId}],error:null}
 await assert.rejects(chat.flushOwnText(person),/offline_user_mismatch/)
 assert.deepEqual(calls,[['session']])
 assert.deepEqual((await chat.pendingText(person)).map(row=>[row.id,row.attempts,row.body]),[[item.id,0,item.body]])
 assert.deepEqual(await chat.pendingText(responseId),[])
 state.session={data:{session:{user:{id:person}}},error:null}
 state.identity={data:[active],error:null}
 assert.equal(await chat.flushOwnText(person),1)
 assert.deepEqual(calls.filter(([name])=>name==='upt_send_chat_message_operation_v2').map(([,args])=>args.p_operation),[item.id])
})

test('task status and read markers reject incomplete receipts instead of assuming they were saved',async t=>{
 const {state,calls}=fixture(t)
 for(const [invoke,rpc,args,expected,fail] of [
  [()=>writes.confirmOwnTask(assignment),'upt_confirm_task_assignment',{p_assignment:assignment},assignment,/task_confirmation_rejected/],
  [()=>writes.updateOwnTaskStatus(assignment,'IN PROGRESS'),'upt_update_task_status',{p_assignment:assignment,p_status:'IN PROGRESS'},assignment,/task_status_rejected/],
  [()=>writes.markOwnChatRead(channel),'upt_mark_chat_read',{p_channel:channel},null,/chat_read_rejected/],
 ]){
  for(const [ack,ok] of [
   [{data:expected,error:null},true],
   [{data:expected},false],
   [{data:responseId,error:null},false],
   [{data:undefined,error:null},false],
   [{data:expected,error:{message:'Temporary inbox connection loss'}},false],
  ]){
   calls.length=0
   state.ack=ack
   if(ok)await invoke()
   else await assert.rejects(invoke(),fail)
   assert.deepEqual(calls,[
    ['session'],['upt_current_session_context',undefined],[rpc,args],
   ])
  }
 }
})

test('the offline outbox keeps the original operation when the chat receipt lacks a confirmed error channel',async t=>{
 const {state,calls}=fixture(t)
 for(const [key,value] of Object.entries({indexedDB:memoryDB(),navigator:{onLine:true}})){
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,key)
  Object.defineProperty(globalThis,key,{configurable:true,value})
  t.after(()=>descriptor?Object.defineProperty(globalThis,key,descriptor):delete globalThis[key])
 }
 const pending=await chat.enqueueText(person,channel,'Draft stays until the reply is complete')
 state.ack={data:responseId}
 assert.equal(await chat.flushOwnText(person),0)
 assert.deepEqual((await chat.pendingText(person)).map(x=>[x.id,x.lastError]),[[pending.id,'retry_needed']])
 assert.deepEqual(calls.filter(([name])=>name==='upt_send_chat_message_operation_v2').map(([,args])=>args.p_operation),[pending.id])
 state.ack={data:responseId,error:null}
 assert.equal(await chat.flushOwnText(person),1)
 assert.deepEqual(await chat.pendingText(person),[])
 assert.deepEqual(calls.filter(([name])=>name==='upt_send_chat_message_operation_v2').map(([,args])=>args.p_operation),[pending.id,pending.id])
})

test('task writes accept PostgreSQL canonical UUID case for the exact submitted assignment',async t=>{
 const {state,calls}=fixture(t)
 const exact='a0000000-0000-4000-8000-000000000abc'
 state.ack={data:exact,error:null}
 await writes.confirmOwnTask(exact.toUpperCase())
 await writes.updateOwnTaskStatus(exact.toUpperCase(),'COMPLETED')
 assert.deepEqual(calls.filter(([rpc])=>rpc.startsWith('upt_')&&rpc!=='upt_current_session_context'),[
  ['upt_confirm_task_assignment',{p_assignment:exact.toUpperCase()}],
  ['upt_update_task_status',{p_assignment:exact.toUpperCase(),p_status:'COMPLETED'}],
 ])
})
