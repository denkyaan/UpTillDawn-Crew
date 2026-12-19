import test from 'node:test'
import assert from 'node:assert/strict'
import {readQrResource} from '../lib/qr-resource-read.ts'

const user={data:{user:{id:'fixture-user'}}}

test('QR resource distinguishes an available resource, a confirmed missing resource and an anonymous visitor',async()=>{
 assert.deepEqual(await readQrResource(async()=>user,async()=>({data:{route:'/inventory'}})),{status:'ready',route:'/inventory'})
 assert.deepEqual(await readQrResource(async()=>user,async()=>({data:null})),{status:'missing'})
 assert.deepEqual(await readQrResource(async()=>({data:{user:null}}),async()=>assert.fail('read skipped without session')),{status:'signIn'})
})

test('QR resource preserves the scan on temporary session or data failure',async()=>{
 assert.deepEqual(await readQrResource(async()=>({data:{user:null},error:{status:503}}),async()=>assert.fail('read skipped during session outage')),{status:'unavailable'})
 for(const result of [{data:null,error:{code:'offline'}},{data:[]},{data:undefined},{data:{route:null}}]){
  assert.deepEqual(await readQrResource(async()=>user,async()=>result),{status:'unavailable'})
 }
})

test('QR resource does not change location from a response that arrives after its deadline',async()=>{
 let resolve,lookupSignal
 const pending=readQrResource(async()=>user,signal=>{
  lookupSignal=signal
  return new Promise(r=>{resolve=r})
 },20)
 assert.deepEqual(await pending,{status:'unavailable'})
 assert.equal(lookupSignal.aborted,true)
 resolve({data:{route:'/inventory'}})
})
