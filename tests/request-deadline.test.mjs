import test from 'node:test'
import assert from 'node:assert/strict'
import {getEventListeners} from 'node:events'
import {withRequestDeadline} from '../lib/request-deadline.ts'

test('deadline: a completed or rejected request releases its cancellation listener and timer',async()=>{
 const parent=new AbortController()
 let signal
 assert.equal(await withRequestDeadline(30,local=>{signal=local;return 42},parent.signal),42)
 assert.equal(getEventListeners(parent.signal,'abort').length,0)
 const failure=new Error('READ_FAILED')
 await assert.rejects(withRequestDeadline(30,()=>{throw failure},parent.signal),error=>error===failure)
 assert.equal(getEventListeners(parent.signal,'abort').length,0)
 parent.abort()
 await new Promise(resolve=>setTimeout(resolve,35))
 assert.equal(signal.aborted,false)
})

test('deadline: aborting a parent cancels the in-flight transport without starting another',async()=>{
 const parent=new AbortController(),reason=new DOMException('Left the panel','AbortError')
 let signal,calls=0
 const pending=withRequestDeadline(1_000,requestSignal=>{
  calls++;signal=requestSignal
  return new Promise(()=>{})
 },parent.signal)
 await Promise.resolve()
 parent.abort(reason)
 await assert.rejects(pending,error=>error===reason)
 assert.equal(signal.aborted,true)
 await assert.rejects(withRequestDeadline(1_000,()=>{calls++},parent.signal),error=>error===reason)
 assert.equal(calls,1)
 assert.equal(getEventListeners(parent.signal,'abort').length,0)
})

test('deadline: a stopped request cannot accept a delayed success',async()=>{
 const parent=new AbortController()
 let signal,release
 const pending=withRequestDeadline(12,requestSignal=>{
  signal=requestSignal
  return new Promise(resolve=>{release=resolve})
 },parent.signal)
 await assert.rejects(pending,{name:'TimeoutError'})
 assert.equal(signal.aborted,true)
 release('late success')
 assert.equal(getEventListeners(parent.signal,'abort').length,0)
})

test('deadline: cancellation before the scheduled start never touches transport',async()=>{
 const parent=new AbortController()
 let started=false
 const pending=withRequestDeadline(100,()=>{started=true},parent.signal)
 parent.abort()
 await assert.rejects(pending,{name:'AbortError'})
 assert.equal(started,false)
 assert.equal(getEventListeners(parent.signal,'abort').length,0)
})
