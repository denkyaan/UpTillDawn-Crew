import test from 'node:test'
import assert from 'node:assert/strict'
import {boundedSalesScopeRead} from '../lib/sales/sales-scope-read.ts'

test('sales event selection reads once, rejects failure and ignores a late result',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let signal,finish
 const late=new Promise(resolve=>{finish=resolve})
 const calls=[]
 const result=boundedSalesScopeRead(()=>{
  calls.push('read')
  return Object.assign(late,{
   retry(value){calls.push(value);return this},
   abortSignal(signalValue){signal=signalValue;return this}
  })
 })
 await Promise.resolve()
 assert.deepEqual(calls,['read',false])
 t.mock.timers.tick(3400)
 assert.deepEqual(await result,{data:null,error:true})
 assert.equal(signal.aborted,true)
 finish({data:[{id:'later'}],error:null})
 await Promise.resolve()
 assert.deepEqual(calls,['read',false])
})

test('sales event selection keeps a confirmed empty list distinct from an interruption',async()=>{
 const confirmed={data:[],error:null}
 assert.deepEqual(await boundedSalesScopeRead(()=>Promise.resolve(confirmed)),confirmed)
 assert.deepEqual(await boundedSalesScopeRead(()=>{throw Error('fixture')}),{data:null,error:true})
})
