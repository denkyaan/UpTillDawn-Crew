import test from 'node:test'
import assert from 'node:assert/strict'
import {pushRuntime,pushStep,pushTimeout} from '../lib/push-request-deadline.ts'

test('push tasks use a finite default and release their window after successful work',async()=>{
 let observed
 assert.equal(pushTimeout,6000)
 const result=await pushRuntime(async signal=>{
  observed=signal
  assert.equal(signal.aborted,false)
  return pushStep(signal,()=>Promise.resolve('ready'))
 })
 assert.equal(result,'ready')
 assert.equal(observed.aborted,true)
})

test('push readiness timing out never starts the next step when the old registration arrives',async()=>{
 let release,writes=0
 const pending=new Promise(resolve=>{release=resolve})
 await assert.rejects(pushRuntime(async signal=>{
  await pushStep(signal,()=>pending)
  writes++
 },15),/Push operation timed out/)
 release('late')
 await Promise.resolve()
 assert.equal(writes,0)
})

test('push work does not start after aborting a previously queued step',async()=>{
 const controller=new AbortController()
 let reads=0
 const execute=()=>{reads++;return Promise.resolve()}
 const pending=pushStep(controller.signal,execute)
 controller.abort()
 await assert.rejects(pending,/Push operation timed out/)
 await assert.rejects(pushStep(controller.signal,execute),/Push operation timed out/)
 assert.equal(reads,0)
})

test('an immediate push failure still cancels the shared operation signal',async()=>{
 let observed
 await assert.rejects(pushRuntime(async signal=>{
  observed=signal
  throw Error('worker prerequisite failed')
 }),/worker prerequisite failed/)
 assert.equal(observed.aborted,true)
})
