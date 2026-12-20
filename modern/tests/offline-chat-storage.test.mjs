import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {memoryDB} from './fixtures/in-memory-indexed-db.mjs'
const bridge='globalThis.__offlineChatFixture'
const auth='data:text/javascript,export const supabase=()=>({auth:{getUser:()=>'+bridge+'.user()}})'
const writes='data:text/javascript,export const MIGRATION_WRITES_ENABLED=true;export const sendOwnChatMessage=(message)=>'+bridge+'.send(message)'
const hooks=registerHooks({resolve(specifier,context,next){
 if(context.parentURL?.endsWith('/chat-outbox.ts')){
  if(specifier==='./operational-writes')return {url:writes,shortCircuit:true}
  if(specifier==='./supabase')return {url:auth,shortCircuit:true}
 }
 return next(specifier,context)
}})
const chat=await import('../src/lib/chat-outbox.ts')
const cache=await import('../src/lib/local-cache.ts')
function setup(t){
 const net={onLine:false}
 const session={user:async()=>({data:{user:{id:'crew'}}}),send:async()=>{}}
 for(const [k,v] of Object.entries({indexedDB:memoryDB(),navigator:net,__offlineChatFixture:session})){
  const prev=Object.getOwnPropertyDescriptor(globalThis,k)
  Object.defineProperty(globalThis,k,{configurable:true,value:v})
  t.after(()=>prev?Object.defineProperty(globalThis,k,prev):delete globalThis[k])
 }
 t.mock.method(Date,'now',()=>1000000000)
 return {net,session}
}
function deferred(){
 let resolve,reject
 const promise=new Promise((yes,no)=>{resolve=yes;reject=no})
 return {promise,resolve,reject}
}
test('discarded chat text stays discarded if the background send loses confirmation',async t=>{
 const {net,session}=setup(t)
 const item=await chat.enqueueText('crew','general','Te verwijderen')
 const sent=deferred(), response=deferred()
 session.send=value=>{sent.resolve(value);return response.promise}
 net.onLine=true
 const running=chat.flushOwnText('crew')
 assert.equal((await sent.promise).operationId,item.id)
 assert.equal(await chat.discardPendingText('crew',item.id),true)
 response.reject(Error('connection interrupted'))
 assert.equal(await running,0)
 assert.deepEqual(await chat.pendingText('crew'),[])
})
test('unconfirmed text is retained in order and retried with its original operation ID',async t=>{
 const {net,session}=setup(t)
 const first=await chat.enqueueText('crew','general','   Bericht 1 ')
 const second=await chat.enqueueText('crew','general','Bericht 2')
 await chat.enqueueText('other','private','Andere gebruiker')
 const sent=[]
 let fail=true
 session.send=async message=>{sent.push(message);if(fail)throw Error('response lost')}
 assert.equal(await chat.flushOwnText('crew'),0)
 net.onLine=true
 assert.equal(await chat.flushOwnText('crew'),0)
 assert.deepEqual((await chat.pendingText('crew')).map(x=>[x.id,x.body,x.attempts,x.lastError]),[[first.id,'Bericht 1',1,'retry_needed'],[second.id,'Bericht 2',0,null]])
 fail=false
 assert.deepEqual(await Promise.all([chat.flushOwnText('crew'),chat.flushOwnText('crew')]),[2,2])
 assert.deepEqual(sent.map(x=>x.operationId),[first.id,first.id,second.id])
 assert.equal((await chat.pendingText('other')).length,1)
})
test('a session change or loss of connection preserves queued messages',async t=>{
 const {net,session}=setup(t)
 const first=await chat.enqueueText('crew','general','Eerste')
 const second=await chat.enqueueText('crew','general','Tweede')
 const started=deferred(), done=deferred()
 session.send=message=>{started.resolve(message);return done.promise}
 net.onLine=true
 const active=chat.flushOwnText('crew')
 assert.equal((await started.promise).operationId,first.id)
 await assert.rejects(chat.flushOwnText('other'),{message:'offline_user_mismatch'})
 net.onLine=false
 done.resolve()
 assert.equal(await active,1)
 net.onLine=true
 session.user=async()=>({data:{user:null}})
 await assert.rejects(chat.flushOwnText('crew'),{message:'offline_user_mismatch'})
 assert.deepEqual((await chat.pendingText('crew')).map(x=>[x.id,x.attempts]),[[second.id,0]])
})
test('expired text is dropped while the per-user offline queue is bounded',async t=>{
 setup(t)
 const now=1000000000
 const stale=await chat.enqueueText('crew','general','Oud')
 const other=await chat.enqueueText('other','general','Apart')
 Date.now.mock.mockImplementation(()=>now+7*86400_000)
 for(let i=0;i<50;i++)await chat.enqueueText('crew','general','Bericht '+i)
 await assert.rejects(chat.enqueueText('crew','general','Te veel'),{message:'outbox_full'})
 await assert.rejects(chat.enqueueText('other','general',' '),{message:'invalid_message'})
 await assert.rejects(chat.enqueueText('other','general','x'.repeat(4001)),{message:'invalid_message'})
 assert.equal((await chat.pendingText('crew')).length,50)
 Date.now.mock.mockImplementation(()=>now)
 assert.equal((await chat.pendingText('crew')).some(x=>x.id===stale.id),false)
 assert.equal((await chat.pendingText('other'))[0].id,other.id)
 await chat.purgeOutboxUser('crew')
 assert.deepEqual(await chat.pendingText('crew'),[])
 assert.equal((await chat.pendingText('other'))[0].id,other.id)
})
test('offline snapshots expire at twelve hours and purging removes only current-user entries',async t=>{
 setup(t)
 const now=1000000000
 for(const kind of ['events','tasks','chat-list'])await cache.writeSnapshot('crew',kind,[kind])
 await cache.writeSnapshot('other','tasks',['unrelated'])
 Date.now.mock.mockImplementation(()=>now+43200000-1)
 assert.deepEqual(await cache.readSnapshot('crew','tasks'),['tasks'])
 Date.now.mock.mockImplementation(()=>now+43200000)
 assert.equal(await cache.readSnapshot('crew','tasks'),null)
 Date.now.mock.mockImplementation(()=>now)
 await cache.purgeSnapshotUser('crew')
 for(const kind of ['events','tasks','chat-list'])assert.equal(await cache.readSnapshot('crew',kind),null)
 assert.deepEqual(await cache.readSnapshot('other','tasks'),['unrelated'])
 Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:undefined})
 assert.equal(await cache.readSnapshot('crew','events'),null)
 await cache.writeSnapshot('crew','events',[])
 await cache.purgeSnapshotUser('crew')
})
test.after(()=>hooks.deregister())
test('a later message removed during background replay is skipped before sending',async t=>{
 const {net,session}=setup(t)
 const first=await chat.enqueueText('crew','general','Eerste')
 const removed=await chat.enqueueText('crew','general','Niet versturen')
 const last=await chat.enqueueText('crew','general','Laatste')
 const started=deferred(), response=deferred(), sent=[]
 session.send=async message=>{
  sent.push(message.operationId)
  if(message.operationId===first.id){started.resolve();await response.promise}
 }
 net.onLine=true
 const running=chat.flushOwnText('crew')
 await started.promise
 assert.equal(await chat.discardPendingText('crew',removed.id),true)
 response.resolve()
 assert.equal(await running,2)
 assert.deepEqual(sent,[first.id,last.id])
})

test('offline replay stops before the next message after an account switch and later preserves each queue',async t=>{
 const {net,session}=setup(t)
 const sent=[]
 const a=await chat.enqueueText('crew','general','Crew first')
 const b=await chat.enqueueText('crew','general','Crew next')
 const c=await chat.enqueueText('second','desk','Separate desk message')
 assert.equal(await chat.discardPendingText('crew',c.id),false)
 assert.equal(await chat.discardPendingText('crew','missing'),false)
 session.send=async message=>{
  sent.push(message.operationId)
  if(message.operationId===a.id)session.user=async()=>({data:{user:{id:'second'}}})
 }
 net.onLine=true
 await assert.rejects(chat.flushOwnText('crew'),{message:'offline_user_mismatch'})
 assert.deepEqual(await chat.pendingText('crew'),[b])
 assert.deepEqual(await chat.pendingText('second'),[c])
 assert.deepEqual(sent,[a.id])
 assert.equal(await chat.flushOwnText('second'),1)
 assert.deepEqual(await chat.pendingText('crew'),[b])
 session.user=async()=>({data:{user:{id:'crew'}}})
 assert.equal(await chat.flushOwnText('crew'),1)
 assert.deepEqual(sent,[a.id,c.id,b.id])
 assert.deepEqual(await chat.pendingText('crew'),[])
})

test('interrupted local snapshot transactions settle and release the database',async t=>{
 setup(t)
 for(const [operation,invoke,mode] of [
  ['read',()=>cache.readSnapshot('crew','events'),'readonly'],
  ['read after a provisional value',()=>cache.readSnapshot('crew','events'),'readonly'],
  ['write',()=>cache.writeSnapshot('crew','events',['setup']),'readwrite'],
  ['purge',()=>cache.purgeSnapshotUser('crew'),'readwrite'],
 ]){
  let closed=0,transactions=0
  Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:{open(){
   const request={}
   request.result={
    close(){closed++},
    transaction(store,access){
     assert.equal(store,'snapshots');assert.equal(access,mode)
     transactions++
     const value={result:{key:'crew:events',savedAt:Date.now(),value:['stale event']}}
     const transaction={
      error:new DOMException('Browser interrupted local storage','AbortError'),
      objectStore:()=>({get:()=>value,put(){},delete(){}}),
     }
     queueMicrotask(()=>{
      if(operation==='read after a provisional value')value.onsuccess?.()
      transaction.onabort?.()
     })
     return transaction
    },
   }
   queueMicrotask(()=>request.onsuccess())
   return request
  }}})
  const terminal=await Promise.race([
   invoke().then(()=>({resolved:true}),error=>({error})),
   new Promise(resolve=>setImmediate(()=>resolve({waiting:true}))),
  ])
  assert.equal(terminal.error?.name,'AbortError',operation)
  assert.equal(closed,1,operation)
  assert.equal(transactions,1,operation)
 }
})
