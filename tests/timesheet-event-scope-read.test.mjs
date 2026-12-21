import test from 'node:test'
import assert from 'node:assert/strict'
import {observeEventTimesheets} from '../lib/timesheets/event-scope-read.ts'
const id=n=>'aa113355-1111-4333-8777-'+n.toString(16).padStart(12,'0')
const [event,other,actor,teammate]=[1,2,10,11].map(id)
const row={id:id(12),event_id:event,user_id:actor,status:'open',rejection_reason:null,updated_at:'2028-02-29T18:00:00.123456+00:00'}
const colleague={...row,id:id(13),user_id:teammate,status:'approved'}

test('timesheet controls distinguish confirmed empty and all exact lifecycle states',()=>{
 assert.deepEqual(observeEventTimesheets([],event,actor),[])
 for(const status of ['open','submitted','approved','rejected','locked']){
  const sheet={...row,status,rejection_reason:status==='rejected'?'Shift end needs correction.':null}
  assert.deepEqual(observeEventTimesheets([sheet],event,actor),[sheet])
 }
 assert.equal(observeEventTimesheets(null,event,actor),null)
 assert.equal(observeEventTimesheets({},event),null)
})
test('timesheet observation never substitutes another sheet, event, member or invalid state',()=>{
 for(const rows of [[null],[{...row,id:'unconfirmed'}],[{...row,event_id:other}],[{...row,user_id:'unknown'}],
  [{...row,status:''}],[{...row,status:'pending'}],[{...row,rejection_reason:{summary:'Invalid'}}],
  [{...row,updated_at:'2028-02-30T18:00:00Z'}],[{...row,updated_at:null}],
  [row,{...row,id:colleague.id,user_id:actor.toUpperCase()}],[row,{...colleague,id:row.id.toUpperCase()}]]){
  assert.equal(observeEventTimesheets(rows,event),null)
 }
 assert.equal(observeEventTimesheets([colleague],event,actor),null)
 assert.deepEqual(observeEventTimesheets([colleague],event),[colleague])
})
test('team timesheets render exact latest-first microseconds and preserve deterministic ties',()=>{
 const later={...colleague,updated_at:'2028-02-29T19:00:00.123457+01:00'}
 const earlier={...colleague,updated_at:'2028-02-29T18:00:00.123455Z'}
 const tie={...colleague,updated_at:'2028-02-29T19:00:00.123456+01:00'}
 const newerDay={...colleague,updated_at:'2028-03-01T00:01:00Z'}
 assert.deepEqual(observeEventTimesheets([row,later],event),[later,row])
 assert.deepEqual(observeEventTimesheets([earlier,row],event),[row,earlier])
 assert.deepEqual(observeEventTimesheets([tie,row],event),[row,tie])
 assert.deepEqual(observeEventTimesheets([row,newerDay],event),[newerDay,row])
})
