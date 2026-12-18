import test from 'node:test'
import assert from 'node:assert/strict'
import {readBillingProfile} from '../lib/administration/billing-profile-receipt.ts'

test('billing only opens an empty edit form for a confirmed absent singleton',async()=>{
 const row={singleton:true,name:'Fixture organisation'}
 assert.deepEqual(await readBillingProfile(async()=>({data:row,error:null})),{available:true,profile:row})
 assert.deepEqual(await readBillingProfile(async()=>({data:null,error:null})),{available:true,profile:null})
 for(const reply of [{data:null,error:{code:'offline'}},{data:null},{error:null},{data:[],error:null},{data:{singleton:false},error:null}]){
  assert.deepEqual(await readBillingProfile(async()=>reply),{available:false})
 }
 assert.deepEqual(await readBillingProfile(()=>{throw Error('transport failed')}),{available:false})
})

test('billing profile does not stay suspended or accept a stale response after its deadline',async()=>{
 let captured,resolveRead
 const result=await readBillingProfile(signal=>{
  captured=signal
  return new Promise(resolve=>{resolveRead=resolve})
 },20)
 assert.equal(captured.aborted,true)
 resolveRead({data:{singleton:true},error:null})
 assert.deepEqual(result,{available:false})
})
