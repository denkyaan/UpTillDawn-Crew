import test from 'node:test'
import assert from 'node:assert/strict'
import {collectSubtabMetrics} from '../lib/administration/subtab-metric-reads.ts'

const row=count=>({data:null,error:null,count})
const unavailable={data:null,error:true,count:null}
function deferred(){
 let resolve,reject
 const promise=new Promise((res,rej)=>{resolve=res;reject=rej})
 return {promise,resolve,reject}
}
const finishMicrotasks=async()=>{for(let i=0;i<20;i++)await Promise.resolve()}

test('secondary Administration data preserves confirmed siblings through malformed, synchronous and rejected reads',async()=>{
 assert.deepEqual(await collectSubtabMetrics([
  ()=>row(0),()=>{throw new Error('brief read unavailable')},
  ()=>Promise.reject(new Error('one list unavailable')),()=>null,()=>row(8),
 ]),[row(0),unavailable,unavailable,unavailable,row(8)])
 assert.deepEqual(await collectSubtabMetrics([]),[])
})

test('secondary Administration reads stop queued work and preserve only values confirmed before the shared deadline',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const active=Array.from({length:6},deferred)
 const calls=[],signals=[]
 const pending=collectSubtabMetrics(active.map((wait,i)=>signal=>{
  calls.push(i);signals.push(signal);return wait.promise
 }),undefined,50)
 await finishMicrotasks()
 assert.deepEqual(calls,[0,1,2,3])
 active[2].resolve(row(7))
 active[3].reject(new Error('one failed'))
 await finishMicrotasks()
 assert.deepEqual(calls,[0,1,2,3,4,5])
 t.mock.timers.tick(49)
 assert.equal(signals[0].aborted,false)
 t.mock.timers.tick(1)
 const result=await pending
 assert.deepEqual(result,[unavailable,unavailable,row(7),unavailable,unavailable,unavailable])
 assert.ok(signals.every(signal=>signal===signals[0]&&signal.aborted))
 active[0].resolve(row(99))
 await finishMicrotasks()
 assert.deepEqual(result,[unavailable,unavailable,row(7),unavailable,unavailable,unavailable])
})

test('closing Administration does not start queued or previously cancelled metric reads',async()=>{
 const controller=new AbortController()
 const gates=Array.from({length:8},deferred)
 const calls=[]
 const pending=collectSubtabMetrics(gates.map((gate,i)=>()=>{
  calls.push(i);return gate.promise
 }),controller.signal)
 await finishMicrotasks()
 controller.abort()
 assert.deepEqual(await pending,Array(8).fill(unavailable))
 gates.forEach(gate=>gate.resolve(row(2)))
 await finishMicrotasks()
 assert.deepEqual(calls,[0,1,2,3])
 assert.deepEqual(await collectSubtabMetrics([()=>{throw Error('must not start')}],controller.signal),[unavailable])
})
