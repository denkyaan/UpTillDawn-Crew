import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmedTimeCorrection,readConfirmedCorrectionTimes} from '../lib/crew/time-correction-receipt.ts'

const id='883bbebc-ffea-4419-8eac-51932808bd87'
const audit='698fb92d-7225-4db4-bf00-3c5a79e3ecc6'
const receipt=(data,status=200,error=null)=>({data,status,error})
const started_at='2024-02-29T22:30:15.001325+01:00'
const ended_at='2024-02-29T22:00:16Z'
const row={id,started_at,ended_at}

test('time correction success requires a successful response and a nonempty audit record ID',()=>{
 assert.equal(confirmedTimeCorrection(receipt(audit)),true)
 for(const result of [null,{},receipt(null),receipt([audit]),receipt({id:audit}),
  receipt('00000000-0000-0000-0000-000000000000'),receipt('not-an-id'),receipt(audit,503),
  receipt(audit,200,{code:'PGRST116'}),receipt(audit,200.5),{data:audit,error:null}])
  assert.equal(confirmedTimeCorrection(result),false)
})

test('reconciliation unlocks only for the exact saved work session and real times',()=>{
 assert.deepEqual(readConfirmedCorrectionTimes(receipt(row),id),{started_at,ended_at})
 assert.deepEqual(readConfirmedCorrectionTimes(receipt({...row,ended_at:null}),id),{started_at,ended_at:null})
 for(const bad of [{...row,id:audit}, {...row,started_at:'2026-02-31T12:00:00Z'},
  {...row,started_at:'1900-02-29T10:00:00Z'},{...row,started_at:'2024-00-01T10:00:00Z'},
  {...row,started_at:'2024-02-29T24:00:00Z'}, {...row,started_at:'2024-02-29T22:00:00+99:00'},
  {...row,started_at:'2024-02-29 12:00:00'}, {...row,started_at:undefined},{...row,ended_at:started_at},
  {...row,ended_at:'2024-02-29T21:29:00Z'}, {...row,ended_at:'2024-04-31T08:00:00Z'}, {...row,ended_at:undefined},
  {id}, [row], null])assert.equal(readConfirmedCorrectionTimes(receipt(bad),id),null)
 for(const result of [null,receipt(row,503),receipt(row,200,{code:'PGRST116'})])
  assert.equal(readConfirmedCorrectionTimes(result,id),null)
})

test('a confirmed work session can end within the same millisecond but not before its start',()=>{
 const started_at='2024-02-29T22:30:15.001325+01:00'
 const ended_at='2024-02-29T21:30:15.001326Z'
 assert.deepEqual(readConfirmedCorrectionTimes(receipt({id,started_at,ended_at}),id),{started_at,ended_at})
 for(const end of ['2024-02-29T21:30:15.001325Z','2024-02-29T21:30:15.001324Z']){
  assert.equal(readConfirmedCorrectionTimes(receipt({id,started_at,ended_at:end}),id),null)
 }
})
