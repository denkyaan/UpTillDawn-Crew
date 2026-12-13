import test from 'node:test'
import assert from 'node:assert/strict'
import {browserTimeoutSignal} from '../lib/browser-timeout-signal.ts'

test('deadline fallback aborts with the same reason on engines without the native helper',async()=>{
 const original=Object.getOwnPropertyDescriptor(AbortSignal,'timeout')
 Object.defineProperty(AbortSignal,'timeout',{value:undefined,configurable:true})
 try{
  const signal=browserTimeoutSignal(10)
  assert.equal(signal.aborted,false)
  await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))
  assert.equal(signal.aborted,true)
  assert.equal(signal.reason.name,'TimeoutError')
 } finally {
  if(original)Object.defineProperty(AbortSignal,'timeout',original)
  else delete AbortSignal.timeout
 }
})
test('modern browser deadlines remain native',async()=>{
 const signal=browserTimeoutSignal(10)
 assert.equal(signal.aborted,false)
 await new Promise(resolve=>{
  const keepAlive=setTimeout(()=>resolve(),100)
  signal.addEventListener('abort',()=>{clearTimeout(keepAlive);resolve()},{once:true})
 })
 assert.equal(signal.reason.name,'TimeoutError')
})
