import test from 'node:test'
import assert from 'node:assert/strict'
import {operationalAttendanceStatus} from '../lib/operations/attendance-decision-receipt.ts'

test('attendance receipts may unlock a retry only for the same acknowledged request',()=>{
 const exact={id:'request',user_id:'staff',event_id:'event',workplace_id:'bar',shift_id:'shift',requested_at:'2026-12-10T09:00:00.001001Z'}
 const pending={...exact,status:'pending'}
 assert.equal(operationalAttendanceStatus({data:pending,error:null},exact),'pending')
 assert.equal(operationalAttendanceStatus({data:{...pending,status:'approved',requested_at:'2026-12-10T10:00:00.001001+01:00'},error:null},exact),'approved')
 assert.equal(operationalAttendanceStatus({data:{...pending,status:'rejected'},error:null},exact),'rejected')
 for(const field of ['id','user_id','event_id','workplace_id','shift_id'])
  assert.equal(operationalAttendanceStatus({data:{...pending,[field]:'other'},error:null},exact),null,field)
 for(const receipt of [null,{data:pending},{data:pending,error:new Error()}, {data:null,error:null},
  {data:{...pending,requested_at:'2026-12-10T09:00:00.001002Z'},error:null},
  {data:{...pending,status:'cancelled'},error:null}])
  assert.equal(operationalAttendanceStatus(receipt,exact),null)
 const legacy={...exact,shift_id:null,workplace_id:null}
 assert.equal(operationalAttendanceStatus({data:{...legacy,status:'pending'},error:null},legacy),'pending')
})
