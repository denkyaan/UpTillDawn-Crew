import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmEventConfiguration,EventConfigurationUnconfirmed} from '../lib/events/event-configuration-receipt.ts'

const id='aaaaaaaa-bbbb-4ccc-8ddd-000000000001'
const original='aaaaaaaa-bbbb-4ccc-8ddd-000000000002'

test('only a new nonzero UUID confirms an event configuration write',async()=>{
 assert.equal(await confirmEventConfiguration(async()=>({data:id,error:null}),{sourceId:original}),id)
 for(const data of [false,null,{},'pending','00000000-0000-0000-0000-000000000000',original.toUpperCase()]){
  let count=0
  await assert.rejects(confirmEventConfiguration(async()=>{count++;return {data,error:null}},{sourceId:original}),EventConfigurationUnconfirmed)
  assert.equal(count,1)
 }
})
test('known SQL rejection differs from transport errors, timeouts and cancellation',async()=>{
 assert.equal(await confirmEventConfiguration(async()=>({data:null,error:{code:'P0001'}})),null)
 await assert.rejects(confirmEventConfiguration(async()=>({data:id,error:{code:'transport'}})),EventConfigurationUnconfirmed)
 let signal,calls=0
 await assert.rejects(confirmEventConfiguration(value=>{signal=value;calls++;return new Promise(()=>{})},{budget:5}),EventConfigurationUnconfirmed)
 assert.equal(signal.aborted,true)
 assert.equal(calls,1)
 const prior=AbortSignal.abort()
 await assert.rejects(confirmEventConfiguration(async()=>{calls++;return {data:id,error:null}},{signal:prior}),EventConfigurationUnconfirmed)
 assert.equal(calls,1)
})
test('a UUID without an explicit successful response does not trigger event setup or repeat a write',async()=>{
 for(const error of [undefined,false,0,'']){
  let calls=0
  await assert.rejects(confirmEventConfiguration(async()=>{
   calls++
   return error===undefined?{data:id}:{data:id,error}
  }),EventConfigurationUnconfirmed)
  assert.equal(calls,1)
 }
})
