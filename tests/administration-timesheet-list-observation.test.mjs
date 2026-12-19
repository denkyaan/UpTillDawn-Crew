import assert from 'node:assert/strict'
import test from 'node:test'
import {confirmTimesheetList,confirmTimesheetTotal} from '../lib/administration/timesheet-list-observation.ts'

test('timesheet rows distinguish genuine emptiness from missing, malformed and errored responses',()=>{
 const rows=[{id:'confirmed'}]
 assert.equal(confirmTimesheetList(rows,null),rows)
 assert.deepEqual(confirmTimesheetList([],null),[])
 for(const malformed of [null,undefined,{},[null],[0],[[]]])assert.equal(confirmTimesheetList(malformed,null),null)
 assert.equal(confirmTimesheetList(rows,{message:'fixture error'}),null)
})
test('total must be explicit, valid and consistent with any confirmed page rows',()=>{
 assert.equal(confirmTimesheetTotal(0,1,25,0),0)
 assert.equal(confirmTimesheetTotal(26,2,25,1),26)
 assert.equal(confirmTimesheetTotal(0,2,25,0),0)
 assert.equal(confirmTimesheetTotal(25,2,25,0),25)
 assert.equal(confirmTimesheetTotal(26,2,25,0),null)
 assert.equal(confirmTimesheetTotal(1,1,25,0),null)
 for(const count of [null,undefined,-1,1.5,NaN,Infinity,'26',24,25])assert.equal(confirmTimesheetTotal(count,2,25,1),null)
})
