import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmedReportTimesheetCount,reportTimesheetSampleSize} from '../lib/administration/report-timesheet-sample.ts'

const id=n=>'6ebe57fe-949f-4e31-bb5f-'+String(n).padStart(12,'0')
const statuses=['open','submitted','approved','rejected','locked']
const reports=Array.from({length:reportTimesheetSampleSize},(_,i)=>({id:id(i),status:statuses[i%statuses.length]}))
const confirmed=data=>({data,error:null})

test('report sample counts verified distinct timesheets, including an acknowledged empty or full bounded sample',()=>{
 assert.equal(confirmedReportTimesheetCount(confirmed([])),0)
 assert.equal(confirmedReportTimesheetCount(confirmed(reports.slice(0,5))),5)
 assert.equal(confirmedReportTimesheetCount(confirmed(reports)),100)
})
test('report sample refuses unavailable, malformed and repeated sheets rather than displaying zero or an inflated count',()=>{
 assert.equal(confirmedReportTimesheetCount(null),null)
 for(const error of [undefined,false,0,'',new Error('fixture outage')])
  assert.equal(confirmedReportTimesheetCount({data:reports.slice(0,1),error}),null)
 for(const data of [
  null,{},[null],[{id:0,status:'open'}],[{id:' ',status:'open'}],
  [{id:id(1),status:null}],[{id:id(1),status:'unknown'}],
  [reports[0],reports[0]],
  [reports[0],{...reports[0],id:reports[0].id.toUpperCase(),status:'locked'}],
  [...reports,{id:id(101),status:'submitted'}],
 ])assert.equal(confirmedReportTimesheetCount(confirmed(data)),null)
})
