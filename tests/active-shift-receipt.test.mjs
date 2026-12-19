import test from 'node:test'
import assert from 'node:assert/strict'
import {findScheduledActiveShift,isExactActiveShift} from '../lib/operations/active-shift-receipt.ts'

const expected={id:'shift-a',userId:'actor-a',eventId:'event-a'}
const row={id:expected.id,user_id:expected.userId,event_id:expected.eventId,workplace_id:'post-a'}

test('active shift receipt accepts only the own, current event and an identified workplace',()=>{
 assert.equal(isExactActiveShift(row,expected),true)
 for(const observed of [
  null,[],{},false,{...row,id:'shift-b'},{...row,user_id:'actor-b'},{...row,event_id:'event-b'},
  {...row,workplace_id:null},{...row,workplace_id:'  '},{...row,status:'cancelled'},
 ])assert.equal(isExactActiveShift(observed,expected),false)
})

test('duplicate scheduled rows require the exact-shift fallback even with one valid row',()=>{
 const other={...row,id:'shift-b'}
 assert.equal(findScheduledActiveShift([other,row],expected),row)
 assert.equal(findScheduledActiveShift([other],expected),null)
 assert.equal(findScheduledActiveShift([row,{...row,event_id:'event-b'}],expected),null)
 assert.equal(findScheduledActiveShift([{...row,event_id:'event-b'}],expected),null)
 assert.equal(findScheduledActiveShift([row,row],expected),null)
})
