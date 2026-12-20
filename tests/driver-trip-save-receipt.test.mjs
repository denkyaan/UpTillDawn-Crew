import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmDriverTripSave} from '../lib/operations/driver-trip-save-receipt.ts'

const receipt={
 task_id:'10000000-0000-4000-8000-000000000022',direction:'pickup',guestlist_entry_id:null,
 scheduled_at:'2034-01-02T18:45:00Z',notify_at:'2034-01-02T18:05:00Z',estimated_drive_minutes:25,expected_km:10.4,
}
const skip=()=>assert.fail('read must not run following a confirmed outcome')
test('a confirmed driver save and an explicit database rejection are distinct',async()=>{
 assert.equal(await confirmDriverTripSave(receipt,async()=>({data:null,error:null}),skip),'saved')
 for(const code of ['P0001','22023','23503','23514','42501']){
  assert.equal(await confirmDriverTripSave(receipt,async()=>({data:null,error:{code}}),skip),'rejected')
 }
})
test('an ambiguous driver response is never replayed and must match the exact persisted task',async()=>{
 let writes=0,reads=0
 const result=await confirmDriverTripSave(receipt,async()=>{
  writes++;throw Error('connection interrupted')
 },async signal=>{
  reads++;assert.equal(signal.aborted,false)
  return {data:{...receipt,scheduled_at:'2034-01-02T19:45:00+01:00',expected_km:'10.40'},error:null}
 })
 assert.equal(result,'saved')
 assert.deepEqual({writes,reads},{writes:1,reads:1})
 for(const row of [null,{...receipt,direction:'dropoff'},{...receipt,estimated_drive_minutes:1},
  {...receipt,task_id:'other'},{...receipt,guestlist_entry_id:undefined},{...receipt,expected_km:null},{...receipt,notify_at:'2034-01-02T18:06:00Z'}]){
  assert.equal(await confirmDriverTripSave(receipt,async()=>({error:{code:'timeout'}}),async()=>({data:row,error:null})),'unconfirmed')
 }
 assert.equal(await confirmDriverTripSave(receipt,async()=>({}),async()=>({data:receipt,error:{code:'offline'}})),'unconfirmed')
})
test('a stalled write or read returns without silently claiming or repeating a driver assignment',async()=>{
 let readSignal,attempts=0
 const result=await confirmDriverTripSave(receipt,()=>{
  attempts++;return new Promise(()=>{})
 },signal=>{readSignal=signal;return new Promise(()=>{})},20,20)
 assert.equal(result,'unconfirmed')
 assert.equal(attempts,1)
 assert.equal(readSignal.aborted,true)
})

test('cleanup waits only once and a stalled delete does not prove removal',async()=>{
 const {confirmedTaskCleanup}=await import('../lib/crew/task-assignment-confirmation.ts')
 let calls=0, signal
 assert.equal(await confirmedTaskCleanup(receipt.task_id,req=>{
  calls++;signal=req;return new Promise(()=>{})
 },15),false)
 assert.equal(calls,1)
 assert.equal(signal.aborted,true)
})

test('a void driver detail write with an unexpected payload is not a confirmed save',async()=>{
 for(const data of [undefined,false,[],{saved:false}]){
  let reads=0
  assert.equal(await confirmDriverTripSave(receipt,async()=>({data,error:null}),async()=>{
   reads++;return {data:null,error:null}
  }),'unconfirmed')
  assert.equal(reads,1)
  assert.equal(await confirmDriverTripSave(receipt,async()=>({data,error:null}),
   async()=>({data:receipt,error:null})),'saved')
 }
})

test('driver proof matches PostgreSQL precision and never accepts a calendar rollover',async()=>{
 const expected={...receipt,scheduled_at:'2034-03-01T18:45:00.000001Z'}
 const write=async()=>({data:null,error:{code:'timeout'}})
 const read=data=>async()=>({data,error:null})
 assert.equal(await confirmDriverTripSave(expected,write,read({
  ...expected,scheduled_at:'2034-03-01T19:45:00.000001+01:00',
 })),'saved')
 for(const scheduled_at of ['2034-03-01T18:45:00.000002Z','2034-02-29T18:45:00.000001Z']){
  assert.equal(await confirmDriverTripSave(expected,write,read({...expected,scheduled_at})),'unconfirmed')
 }
 assert.equal(await confirmDriverTripSave(expected,write,read({...expected,notify_at:'2034-01-02T18:05:00.000001Z'})),'unconfirmed')
})
