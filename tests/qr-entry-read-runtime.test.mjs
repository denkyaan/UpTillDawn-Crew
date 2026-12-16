import test from 'node:test'
import assert from 'node:assert/strict'
import {readQrEntry} from '../lib/qr-entry-read.ts'
const id='11111111-1111-4111-8111-111111111111'
const user={data:{user:{id}},error:null}
const approved={id,approved:true,account_blocked:false}

test('QR entry preserves normal sign-in and approved/denied access under a confirmed profile',async()=>{
 for(const [data,expected] of [
  [[approved],'ready'],
  [[{...approved,approved:false}],'restricted'],
  [[{...approved,account_blocked:true}],'restricted'],
  [[], 'restricted'],
 ]){
  assert.equal(await readQrEntry(async()=>user,async()=>({data,error:null})),expected)
 }
 for(const error of [null,{name:'AuthSessionMissingError'},{status:401}]){
  assert.equal(await readQrEntry(async()=>({data:{user:null},error}),async()=>assert.fail('profile read without user')),'signIn')
 }
})
test('QR entry stays unavailable instead of redirecting on a temporary signed session or profile error',async()=>{
 assert.equal(await readQrEntry(async()=>({data:{user:null},error:{status:503}}),async()=>assert.fail('profile read without user')),'unavailable')
 for(const result of [{data:null,error:{code:'offline'}},{data:null}, {data:[null]},
  {data:[{...approved,approved:'yes'}]}, {data:[approved,approved]}]){
  assert.equal(await readQrEntry(async()=>user,async()=>result),'unavailable')
 }
})
test('QR entry cancels a stale profile lookup and never treats the late result as approved',async()=>{
 let resolve,lookupSignal
 const pending=readQrEntry(async()=>user,signal=>{
  lookupSignal=signal
  return new Promise(r=>{resolve=r})
 },20)
 assert.equal(await pending,'unavailable')
 assert.equal(lookupSignal.aborted,true)
 resolve({data:[approved]})
})
