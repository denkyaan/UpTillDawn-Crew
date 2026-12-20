import assert from 'node:assert/strict'
import test from 'node:test'
import {confirmedEarlyStartReviews} from '../lib/operations/early-start-review-list.ts'

const row={id:'review-a',user_id:'worker-a',shift_id:'shift-a',work_session_id:'session-a',
 status:'pending',adjusted_start:null,reason:'Requested load-in',
 requested_start:'2026-12-19T13:45:00Z',scheduled_start:'2026-12-19T14:00:00Z'}

test('only an actual empty early-start list confirms there are no open items',()=>{
 assert.deepEqual(confirmedEarlyStartReviews([]),[])
 for(const payload of [null,undefined,false,{},'[]',{data:[]}]){
  assert.equal(confirmedEarlyStartReviews(payload),null)
 }
})

test('an intact early-start list retains each exact row in its received order',()=>{
 const values=[row,{...row,id:'review-b',user_id:'worker-b'}]
 assert.equal(confirmedEarlyStartReviews(values),values)
})

test('an incomplete or already handled item never becomes a usable early-start approval',()=>{
 const invalid=[null,[],false,{...row,id:'  '},{...row,user_id:null},{...row,shift_id:''},
  {...row,work_session_id:5},{...row,status:'approved'},{...row,adjusted_start:row.requested_start},
  {...row,reason:null},{...row,requested_start:'unknown'},{...row,scheduled_start:null},
  {...row,scheduled_start:'unknown'},{...row,requested_start:4}]
 for(const item of invalid)assert.equal(confirmedEarlyStartReviews([row,item]),null)
 assert.equal(confirmedEarlyStartReviews([row,{...row}]),null)
})

test('a calendar rollover is not displayed as an actionable requested or scheduled shift time',()=>{
 const leap={...row,requested_start:'2028-02-29T13:45:00.123456+01:00',scheduled_start:'2028-02-29T14:00:00.123456+01:00'}
 assert.deepEqual(confirmedEarlyStartReviews([leap]),[leap])
 for(const field of ['requested_start','scheduled_start']){
  assert.equal(confirmedEarlyStartReviews([{...leap,[field]:'2026-02-29T13:45:00+01:00'}]),null)
 }
})

test('early-start reviews require an actual earlier instant and a reason, including equal displayed milliseconds',()=>{
 for(const requested_start of [
  '2026-12-19T14:00:00Z','2026-12-19T15:00:00+01:00','2026-12-19T14:00:00.000001Z',
  '2026-12-19T19:30:01+05:30',
 ])assert.equal(confirmedEarlyStartReviews([{...row,requested_start}]),null,requested_start)
 for(const reason of ['', ' ', '\n\t'])assert.equal(confirmedEarlyStartReviews([{...row,reason}]),null,reason)
 for(const [requested_start,scheduled_start] of [
  ['2026-12-19T14:00:00Z','2026-12-19T14:00:00.000001Z'],
  ['2026-12-19T15:00:00.000009+01:00','2026-12-19T14:00:00.000010Z'],
  ['2026-10-25T02:45:00+02:00','2026-10-25T02:00:00+01:00'],
 ]){
  const valid={...row,requested_start,scheduled_start}
  assert.deepEqual(confirmedEarlyStartReviews([valid]),[valid])
 }
})
