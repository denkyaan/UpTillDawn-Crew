import test from 'node:test'
import assert from 'node:assert/strict'
import {readArtistBooking} from '../lib/administration/artist-booking-read.ts'

const id='7a200000-0000-4000-8000-000000000001',event='7a200000-0000-4000-8000-000000000002',other='7a200000-0000-4000-8000-000000000003'
const read=(data,error=null,status=200)=>readArtistBooking(async()=>({data,error,status}),id,event)
const booking={id,event_id:event,artist_name:'Local fixture'}

test('accepts only the requested booking and event scope',async()=>{
 assert.deepEqual(await read(booking),{kind:'ready',booking})
 for(const row of [null,{...booking,id:other},{...booking,event_id:other}])
  assert.deepEqual(await read(row),{kind:'missing'})
 assert.deepEqual(await read({...booking,event_id:null}),{kind:'unavailable'})
 assert.deepEqual(await read(undefined),{kind:'unavailable'})
})

test('keeps transport failures retryable without exposing a row on denial',async()=>{
 for(const denied of [{data:booking,error:{code:'42501'},status:400},{data:booking,error:null,status:403},{data:null,error:null,status:401}])
  assert.deepEqual(await read(denied.data,denied.error,denied.status),{kind:'missing'})
 for(const [error,status] of [[{code:'PGRST000'},503],[null,503],[{code:'PGRST116'},406]])
  assert.deepEqual(await read(null,error,status),{kind:'unavailable'})
 assert.deepEqual(await readArtistBooking(async()=>{throw Error('Fixture')},id,event),{kind:'unavailable'})
})

test('a stalled one-shot booking read is cancelled without taking a late result',async()=>{
 const deferred=Promise.withResolvers()
 let calls=0,signal
 const result=await readArtistBooking(s=>{calls++;signal=s;return deferred.promise},id,event,20)
 assert.equal(signal.aborted,true)
 assert.equal(calls,1)
 assert.deepEqual(result,{kind:'unavailable'})
 deferred.resolve({data:booking,error:null,status:200})
})
