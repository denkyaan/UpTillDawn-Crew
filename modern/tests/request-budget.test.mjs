import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as tick} from 'node:timers/promises'
import {readBudgetStatus,withReadBudget} from '../src/lib/request-budget.ts'

const deferred=()=>Promise.withResolvers()

test('three active reads drain in FIFO order after resolve or reject',async()=>{
 const started=[], wait=Array.from({length:5},deferred)
 const reads=wait.map((item,index)=>withReadBudget(new AbortController().signal,()=>{
  started.push(index)
  return item.promise
 }))
 try{
  await tick()
  assert.deepEqual(started,[0,1,2])
  assert.deepEqual(readBudgetStatus(),{active:3,queued:2})
  const failure=assert.rejects(reads[1],{message:'offline'})
  wait[1].reject(new Error('offline'))
  await failure
  await tick()
  assert.deepEqual(started,[0,1,2,3])
  wait[0].resolve('first')
  assert.equal(await reads[0],'first')
  await tick()
  assert.deepEqual(started,[0,1,2,3,4])
 }finally{wait.forEach(item=>item.resolve());await Promise.allSettled(reads);await tick()}
 assert.deepEqual(readBudgetStatus(),{active:0,queued:0})
})

test('queued cancellation frees capacity and does not send the read',async()=>{
 const wait=deferred()
 const controller=new AbortController()
 const active=Array.from({length:3},()=>withReadBudget(new AbortController().signal,()=>wait.promise))
 let executions=0
 const execute=()=>{executions++;return Promise.resolve()}
 const queued=withReadBudget(controller.signal,execute)
 const waiting=Array.from({length:15},()=>withReadBudget(new AbortController().signal,execute))
 try{
  assert.deepEqual(readBudgetStatus(),{active:3,queued:16})
  await assert.rejects(withReadBudget(new AbortController().signal,execute),{message:'request_budget_busy'})
  controller.abort()
  await assert.rejects(queued,{name:'AbortError'})
  assert.deepEqual(readBudgetStatus(),{active:3,queued:15})
  await assert.rejects(withReadBudget(controller.signal,execute),{name:'AbortError'})
  assert.equal(executions,0)
  waiting.push(withReadBudget(new AbortController().signal,execute))
 }finally{wait.resolve();await Promise.allSettled([...active,...waiting,queued]);await tick()}
 assert.equal(executions,16)
 assert.deepEqual(readBudgetStatus(),{active:0,queued:0})
})

test('an aborted request keeps its active slot until its transport settles',async()=>{
 const wait=deferred()
 const transport=new AbortController()
 const reading=withReadBudget(transport.signal,()=>wait.promise)
 const fillers=Array.from({length:2},()=>withReadBudget(new AbortController().signal,()=>wait.promise))
 let started=false
 const next=withReadBudget(new AbortController().signal,async()=>{started=true})
 try{
  await tick()
  const failed=assert.rejects(reading,{name:'AbortError'})
  transport.abort()
  await tick()
  assert.equal(started,false)
  assert.deepEqual(readBudgetStatus(),{active:3,queued:1})
  assert.deepEqual(await Promise.race([failed.then(()=>true),tick().then(()=>false)]),true)
  wait.resolve('late transport response')
  await failed
  await next
  assert.equal(started,true)
 }finally{wait.resolve();await Promise.allSettled([reading,...fillers,next]);await tick()}
 assert.deepEqual(readBudgetStatus(),{active:0,queued:0})
})

test('abort between scheduling and the transport microtask never invokes transport',async()=>{
 const controller=new AbortController()
 let calls=0
 const result=withReadBudget(controller.signal,async()=>{calls++})
 const failed=assert.rejects(result,{name:'AbortError'})
 controller.abort()
 await failed
 await tick()
 assert.equal(calls,0)
 assert.deepEqual(readBudgetStatus(),{active:0,queued:0})
})

test('a late transport rejection frees the slot but does not replace the abort result',async()=>{
 const held=deferred()
 const controller=new AbortController()
 const cancelled=withReadBudget(controller.signal,()=>held.promise)
 const fillers=Array.from({length:2},()=>withReadBudget(new AbortController().signal,()=>held.promise))
 const trailing=withReadBudget(new AbortController().signal,async()=>'next')
 try{
  await tick()
  const abortResult=assert.rejects(cancelled,{name:'AbortError'})
  controller.abort()
  await abortResult
  assert.deepEqual(readBudgetStatus(),{active:3,queued:1})
  held.reject(new Error('late disconnect'))
  assert.equal(await trailing,'next')
  await assert.rejects(cancelled,{name:'AbortError'})
 }finally{
  held.resolve()
  await Promise.allSettled([cancelled,...fillers,trailing])
  await tick()
 }
 assert.deepEqual(readBudgetStatus(),{active:0,queued:0})
})

test('a synchronous loader failure frees exactly one slot and preserves the queued read order',async()=>{
 const holding=deferred()
 const hold=[0,1,2].map(()=>withReadBudget(new AbortController().signal,()=>holding.promise))
 const starts=[]
 const read=(n,load)=>withReadBudget(new AbortController().signal,()=>{
  starts.push(n)
  return load()
 })
 const failure=read(0,()=>{throw new Error('invalid local loader input')})
 const recovered=read(1,()=>Promise.resolve('confirmed'))
 try{
  const rejected=assert.rejects(failure,{message:'invalid local loader input'})
  await tick()
  assert.deepEqual(readBudgetStatus(),{active:3,queued:2})
  assert.deepEqual(starts,[])
  holding.resolve('transport finished')
  await rejected
  assert.equal(await recovered,'confirmed')
  assert.deepEqual(starts,[0,1])
 }finally{holding.resolve();await Promise.allSettled([...hold,failure,recovered]);await tick()}
 assert.deepEqual(readBudgetStatus(),{active:0,queued:0})
})
