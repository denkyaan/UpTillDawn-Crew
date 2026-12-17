import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmsTimesheetAction,timesheetActionReceipt} from '../lib/timesheets/action-outcome.ts'

const id='41c1d478-d738-4648-8824-f9ccf21ca701'
const other='d4e22682-f91f-4d6e-85ea-677123ef9161'

test('timesheet submission receipt carries a valid ID and never changes an existing sheet ID',()=>{
 for(const data of [undefined,null,'not-a-uuid',' '+id,0,[id],{id}])assert.equal(timesheetActionReceipt('submitted',null,{data,error:null}),null)
 assert.equal(timesheetActionReceipt('submitted',id,{data:other}),null)
 assert.equal(timesheetActionReceipt('submitted',id,{data:id,error:{message:'unconfirmed'}}),null)
 assert.equal(timesheetActionReceipt('submitted',id,null),null)
 assert.equal(timesheetActionReceipt('submitted',null,{data:id}),id)
 assert.equal(timesheetActionReceipt('submitted',id,{data:id}),id)
})

test('review, rejection and lock accept only the void receipt for the known sheet',()=>{
 for(const status of ['approved','rejected','locked']){
  assert.equal(timesheetActionReceipt(status,id,{data:null,error:null}),id)
  assert.equal(timesheetActionReceipt(status,id,{}),null)
  for(const data of [undefined,false,0,other,{}])assert.equal(timesheetActionReceipt(status,id,{data,error:null}),null)
  assert.equal(timesheetActionReceipt(status,id,{data:null,error:new Error('failed')}),null)
  assert.equal(timesheetActionReceipt(status,null,{data:null}),null)
 }
})

test('only the exact event, sheet, person and requested outcome confirm the readback',()=>{
 for(const status of ['submitted','approved','rejected','locked']){
  const row={id,event_id:'event',user_id:'person',status}
  assert.equal(confirmsTimesheetAction(row,id,'event','person',status),true)
  for(const stale of [undefined,null,{...row,id:other},{...row,event_id:'other-event'},{...row,user_id:'other-person'},{...row,status:'open'},{...row,status:status==='approved'?'rejected':'approved'}]){
   assert.equal(confirmsTimesheetAction(stale,id,'event','person',status),false)
  }
  assert.equal(confirmsTimesheetAction(row,null,'event','person',status),false)
 }
})
