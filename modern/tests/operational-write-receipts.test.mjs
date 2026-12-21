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
 globalThis.__receiptFixture={db:{auth:{async getUser(){return state.actorRead?state.actorRead():{data:{user:{id:person}}}},async getSession(){calls.push(['session']);return typeof state.session==='function'?state.session():state.session}},rpc(name,args){
  calls.push([name,args]);return name==='upt_current_session_context'?(typeof state.identity==='function'?state.identity():Promise.resolve(state.identity)):(typeof state.ack==="function"?state.ack():Promise.resolve(state.ack))
 }}}
 t.after(()=>delete globalThis.__receiptFixture)
 return {calls,state,active}
}
const input={operationId:operation,channelId:channel,body:'  Fixture message  ',replyTo:responseId}
test('display-only mode never opens a work or chat write',async t=>{
 const {calls}=fixture(t)
 await assert.rejects(readonly.confirmOwnTask(assignment),/migration_writes_not_enabled/)
 await assert.rejects(readonly.updateOwnTaskStatus(assignment,'IN PROGRESS'),/migration_writes_not_enabled/)
 await assert.rejects(readonly.sendOwnChatMessage(input),/migration_writes_not_enabled/)
 await assert.rejects(readonly.markOwnChatRead(channel),/migration_writes_not_enabled/)
 await assert.rejects(readonly.markOwnChatRead(''),/invalid_identifier/)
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


for(const blocked of ['session','identity']){
 test('a stalled '+blocked+' check does not hold a task confirmation open or dispatch it after a timeout',async t=>{
  const {state,calls,active}=fixture(t)
  const entered=Promise.withResolvers(),transport=Promise.withResolvers()
  const original=state[blocked]
  let signal
  state[blocked]=()=>{
   if(blocked==='session'){entered.resolve();return transport.promise}
   const query={
    retry(enable){assert.equal(enable,false);return query},
    abortSignal(value){signal=value;return query},
    then(resolve,reject){entered.resolve();return transport.promise.then(resolve,reject)},
   }
   return query
  }
  t.mock.timers.enable({apis:['setTimeout']})
  try{
   let result
   const pending=writes.confirmOwnTask(assignment).then(()=>{result='confirmed'},error=>{result=error.message})
   await entered.promise
   t.mock.timers.tick(3500)
   await new Promise(resolve=>setImmediate(resolve))
   assert.equal(result,'authorization_unavailable')
   if(blocked==='identity')assert.equal(signal.aborted,true)
   assert.equal(calls.some(([name])=>name==='upt_confirm_task_assignment'),false)
   transport.resolve(original)
   await pending
   await new Promise(resolve=>setImmediate(resolve))
   assert.deepEqual(calls,blocked==='session'?[['session']]:[['session'],['upt_current_session_context',undefined]])
   state[blocked]=original;state.identity={data:[active],error:null};state.ack={data:assignment,error:null}
   await writes.confirmOwnTask(assignment)
   assert.deepEqual(calls.filter(([name])=>name==='upt_confirm_task_assignment'),[
    ['upt_confirm_task_assignment',{p_assignment:assignment}],
   ])
  }finally{state.ack={data:assignment,error:null};transport.resolve(original);t.mock.timers.reset()}
 })
}

test('chat replay waits for recovery after a timed-out identity check, then drains the original operations in order',async t=>{
 const {state,calls}=fixture(t)
 for(const [key,value] of Object.entries({indexedDB:memoryDB(),navigator:{onLine:true}})){
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,key)
  Object.defineProperty(globalThis,key,{configurable:true,value})
  t.after(()=>descriptor?Object.defineProperty(globalThis,key,descriptor):delete globalThis[key])
 }
 const [first,second]=[
  await chat.enqueueText(person,channel,'First offline note'),
  await chat.enqueueText(person,channel,'Second offline note'),
 ].sort((a,b)=>a.createdAt-b.createdAt)
 const original=state.identity
 const entered=Promise.withResolvers(),transport=Promise.withResolvers()
 state.identity=()=>{entered.resolve();return transport.promise}
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const stalled=chat.flushOwnText(person)
  await entered.promise
  t.mock.timers.tick(3500)
  assert.equal(await stalled,0)
  assert.deepEqual((await chat.pendingText(person)).map(row=>[row.id,row.attempts,row.lastError]),[
   [first.id,1,'retry_needed'],[second.id,0,null],
  ])
  const writeCalls=()=>calls.filter(([name])=>name==='upt_send_chat_message_operation_v2').map(([,args])=>[args.p_operation,args.p_body])
  assert.deepEqual(writeCalls(),[])
  transport.resolve(original)
  state.identity=original
  assert.equal(await chat.flushOwnText(person),2)
  assert.deepEqual(await chat.pendingText(person),[])
  assert.deepEqual(writeCalls(),[[first.id,first.body],[second.id,second.body]])
 }finally{transport.resolve(original);t.mock.timers.reset()}
})

test('normal task progress and reopen preserve the exact status without broadening the write',async t=>{
 const {state,calls}=fixture(t)
 state.ack={data:assignment,error:null}
 for(const status of ['NOT STARTED','IN PROGRESS','COMPLETED','IN PROGRESS']){
  calls.length=0
  await writes.updateOwnTaskStatus(assignment,status)
  assert.deepEqual(calls,[
   ['session'],['upt_current_session_context',undefined],
   ['upt_update_task_status',{p_assignment:assignment,p_status:status}],
  ])
 }
})

test('temporary session and identity errors never accept stale data accompanied by an error',async t=>{
 const {state,calls,active}=fixture(t)
 const restore=state.session
 state.session={data:restore.data,error:{message:'Offline session storage unavailable'}}
 await assert.rejects(writes.markOwnChatRead(channel),/authentication_required/)
 assert.deepEqual(calls,[['session']])
 state.session=restore
 state.identity={data:[active],error:{message:'Read interrupted'}}
 calls.length=0
 await assert.rejects(writes.markOwnChatRead(channel),/authorization_failed/)
 assert.deepEqual(calls,[['session'],['upt_current_session_context',undefined]])
})

for(const phase of ['signed actor read','message receipt']){
 test('an interrupted '+phase+' releases the current chat sync without losing or replaying the draft',async t=>{
  const {state,calls}=fixture(t)
  for(const [key,value] of Object.entries({indexedDB:memoryDB(),navigator:{onLine:true}})){
   const descriptor=Object.getOwnPropertyDescriptor(globalThis,key)
   Object.defineProperty(globalThis,key,{configurable:true,value})
   t.after(()=>descriptor?Object.defineProperty(globalThis,key,descriptor):delete globalThis[key])
  }
  const first=await chat.enqueueText(person,channel,'First waiting crew message')
  const second=await chat.enqueueText(person,channel,'Second waiting crew message')
  const entered=Promise.withResolvers(),transport=Promise.withResolvers()
  const ack={data:responseId,error:null}
  const actor={data:{user:{id:person}},error:null}
  let dispatchSignal
  if(phase==='signed actor read')state.actorRead=()=>{entered.resolve();return transport.promise}
  else state.ack=()=>{
   const request={
    retry(enable){assert.equal(enable,false);return request},
    abortSignal(signal){dispatchSignal=signal;return request},
    then(resolve,reject){entered.resolve();return transport.promise.then(resolve,reject)},
   }
   return request
  }
  const recorded=()=>calls.filter(([name])=>name==='upt_send_chat_message_operation_v2').map(([,args])=>[args.p_operation,args.p_body])
  t.mock.timers.enable({apis:['setTimeout']})
  try{
   let result
   const pending=chat.flushOwnText(person).then(value=>{result=value})
   await entered.promise
   t.mock.timers.tick(10000)
   // The retry marker is durably stored before flush resolves.
   for(let turn=0;turn<8&&result===undefined;turn++)await new Promise(resolve=>setImmediate(resolve))
   assert.equal(result,0,'a stalled acknowledgement must settle as zero newly confirmed messages')
   if(phase==='message receipt')assert.equal(dispatchSignal.aborted,true)
   assert.deepEqual(await chat.pendingText(person),[
    {...first,attempts:1,lastError:'retry_needed'},second,
   ])
   const attempted=phase==='message receipt'?[[first.id,first.body]]:[]
   assert.deepEqual(recorded(),attempted)
   transport.resolve(phase==='signed actor read'?actor:ack)
   await pending
   await new Promise(resolve=>setImmediate(resolve))
   assert.deepEqual(recorded(),attempted,'late completion must never dispatch the next message')
   t.mock.timers.reset()
   state.actorRead=()=>actor
   state.ack=ack
   assert.equal(await chat.flushOwnText(person),2)
   assert.deepEqual(recorded(),[...attempted,[first.id,first.body],[second.id,second.body]])
   assert.deepEqual(await chat.pendingText(person),[])
  }finally{transport.resolve(phase==='signed actor read'?actor:ack);t.mock.timers.reset()}
 })
}

test('outbox pauses on an uncertain actor reply even when old account data is attached',async t=>{
 const {state,calls}=fixture(t)
 for(const [key,value] of Object.entries({indexedDB:memoryDB(),navigator:{onLine:true}})){
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,key)
  Object.defineProperty(globalThis,key,{configurable:true,value})
  t.after(()=>descriptor?Object.defineProperty(globalThis,key,descriptor):delete globalThis[key])
 }
 const item=await chat.enqueueText(person,channel,'Fixture message retained while offline')
 state.actorRead=()=>({data:{user:{id:person}},error:{message:'unconfirmed actor from interrupted session check'}})
 assert.equal(await chat.flushOwnText(person),0)
 assert.deepEqual(calls,[],'no session lookup or message write follows the unacknowledged actor')
 assert.deepEqual(await chat.pendingText(person),[{...item,attempts:1,lastError:'retry_needed'}])
 state.actorRead=()=>({data:{user:{id:person}},error:null})
 assert.equal(await chat.flushOwnText(person),1)
 assert.deepEqual(calls.filter(([rpc])=>rpc==='upt_send_chat_message_operation_v2').map(([,args])=>args.p_operation),[item.id])
 assert.deepEqual(await chat.pendingText(person),[])
})

test('a late standalone session or context read cannot dispatch a queued task confirmation',async t=>{
 const {calls,state}=fixture(t)
 const initialSession=state.session, initialIdentity=state.identity
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  for(const name of ['session','identity']){
   const delayed=Promise.withResolvers(), entered=Promise.withResolvers()
   let signal
   state.session=name==='session'?()=>{entered.resolve();return delayed.promise}:initialSession
   state.identity=name==='identity'?()=>({
    retry(enabled){assert.equal(enabled,false);return this},
    abortSignal(value){signal=value;return this},
    then(resolve,reject){entered.resolve();return delayed.promise.then(resolve,reject)},
   }):initialIdentity
   state.ack={data:assignment,error:null}
   calls.length=0
   const complete=assert.rejects(writes.confirmOwnTask(assignment),/authorization_unavailable/)
   await entered.promise
   t.mock.timers.tick(3500)
   await complete
   if(name==='identity')assert.equal(signal.aborted,true)
   delayed.resolve(name==='session'?initialSession:initialIdentity)
   await new Promise(resolve=>setImmediate(resolve))
   assert.deepEqual(calls,name==='session'?[['session']]:[['session'],['upt_current_session_context',undefined]])
  }
  state.session=initialSession;state.identity=initialIdentity;calls.length=0
  await writes.confirmOwnTask(assignment)
  assert.deepEqual(calls,[['session'],['upt_current_session_context',undefined],['upt_confirm_task_assignment',{p_assignment:assignment}]])
 }finally{t.mock.timers.reset()}
})

test('normal task transitions accept a differently cased UUID but never accept an incomplete or contradictory state',async t=>{
 const {state,calls}=fixture(t)
 const id='10ab0000-0000-4000-8000-000000000005'
 for(const status of ['NOT STARTED','IN PROGRESS','COMPLETED']){
  calls.length=0;state.ack={data:id.toUpperCase(),error:null}
  await writes.updateOwnTaskStatus(id,status)
  assert.deepEqual(calls.at(-1),['upt_update_task_status',{p_assignment:id,p_status:status}])
 }
 for(const receipt of [{data:id,error:{message:'Offline'}},{data:42,error:null},{data:responseId,error:null}]){
  calls.length=0;state.ack=receipt
  await assert.rejects(writes.updateOwnTaskStatus(id,'COMPLETED'),/task_status_rejected/)
  assert.equal(calls.filter(([key])=>key==='upt_update_task_status').length,1)
 }
})
