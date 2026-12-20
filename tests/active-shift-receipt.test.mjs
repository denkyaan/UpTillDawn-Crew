import test from 'node:test'
import assert from 'node:assert/strict'
import {findScheduledActiveShift,isExactActiveShift,isOpenWorkSessionReceipt} from '../lib/operations/active-shift-receipt.ts'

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

test('only an exact active session or a confirmed empty row can drive the work screen',()=>{
 const open={id:'a-signed-session',event_id:'event',user_id:'operator',shift_id:null,started_at:'2026-12-19T13:00:00+01:00',ended_at:null}
 assert.equal(isOpenWorkSessionReceipt(null,'operator'),true)
 assert.equal(isOpenWorkSessionReceipt(open,'operator'),true)
 assert.equal(isOpenWorkSessionReceipt({...open,shift_id:'assigned-shift'},'operator'),true)
 for(const corruption of [undefined,[],{}, {...open,id:' '},{...open,event_id:''},{...open,user_id:'other'},
  {...open,shift_id:42},{...open,started_at:'not a date'},{...open,ended_at:open.started_at},{...open,ended_at:undefined}]){
  assert.equal(isOpenWorkSessionReceipt(corruption,'operator'),false)
 }
})

test('an active shift never inherits an impossible calendar start from a rolled-over date',()=>{
 const open={id:'open',event_id:'event',user_id:'operator',shift_id:null,ended_at:null}
 assert.equal(isOpenWorkSessionReceipt({...open,started_at:'2026-02-29T10:00:00+01:00'},'operator'),false)
 assert.equal(isOpenWorkSessionReceipt({...open,started_at:'2028-02-29T10:00:00.123456+01:00'},'operator'),true)
})
