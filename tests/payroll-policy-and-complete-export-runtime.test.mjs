import test from 'node:test'
import assert from 'node:assert/strict'
import {payrollCsv,PAYROLL_POLICY_VERSION} from '../modern/src/shared/payroll-csv.ts'
import {hoursExportReader} from '../lib/timesheets/export-pages.ts'

const base={
 session_id:'fixture-session',event_id:'fixture-event',event_name:'Crew "A"',user_id:'fixture-person',
 full_name:'Fictieve medewerker',timesheet_status:'approved',started_at:'2026-03-16T18:00:00.500Z',
 ended_at:'2026-03-16T20:00:00.500Z',gross_seconds:'7200',break_seconds:'4500',net_seconds:'6900',
 policy_version:PAYROLL_POLICY_VERSION,
}

test('reconciled payroll preserves paid break, deducted excess, absence of optional name and CSV quoting',()=>{
 const rows=payrollCsv([base,{...base,session_id:'fixture-locked',full_name:null,timesheet_status:'locked',
  started_at:'2026-03-16T18:00:00Z',ended_at:'2026-03-16T18:00:00Z',gross_seconds:0,break_seconds:'0',net_seconds:0}]).trimEnd().split('\r\n')
 assert.equal(rows.length,3)
 assert.match(rows[1],/"Crew ""A""".*"2026-03-16T18:00:00\.500Z";"2026-03-16T20:00:00\.500Z";"7200";"4500";"300";"6900";"1\.916667"$/)
 assert.match(rows[2],/;"";"locked".*;"0";"0";"0";"0";"0\.000000"$/)
})

test('reconciled payroll cannot export estimated durations or contradictory review rows',()=>{
 const invalid=[
  {gross_seconds:-1},{gross_seconds:7200.25},{gross_seconds:'7.2e3'},
  {break_seconds:''},{net_seconds:'9007199254740993'},
  {started_at:'2026-02-30T18:00:00Z'},{started_at:'2026-03-16T18:00:00+01:00'},
  {ended_at:'2026-03-16T17:59:59.500Z'},{ended_at:'2026-03-16T20:00:00.750Z'},{ended_at:'2026-03-16T19:59:59.500Z'},
  {break_seconds:'7201'},{net_seconds:'7201'},{net_seconds:'1000'},
  {event_name:' '},{event_id:''},{session_id:''},{user_id:' '},{timesheet_status:'submitted'},
  {policy_version:undefined},
 ]
 for(const change of invalid)assert.throws(()=>payrollCsv([{...base,...change}]),/Invalid approved payroll row/,JSON.stringify(change))
 assert.throws(()=>payrollCsv([base,{...base,full_name:'Fictieve tweede medewerker'}]),/Invalid approved payroll row/)
})

test('the hours snapshot shares one export limit and allows a new independent export',async()=>{
 const signal=new AbortController().signal
 const read=hoursExportReader(signal)
 const batch=(name,count)=>async(from,to)=>({
  count,error:null,
  data:Array.from({length:Math.min(count-from,to-from+1)},(_,i)=>({id:name+'-'+(from+i)})),
 })
 for(const [name,count] of [['previous',15000],['current',15000],['corrections',6000]]){
  const rows=await read(batch(name,count))
  assert.equal(rows.length,count)
  assert.equal(rows.at(-1).id,name+'-'+(count-1))
 }
 const calls=[]
 await assert.rejects(read((from,to)=>{calls.push([from,to]);return batch('additional',501)(from,to)}),/hours_export_too_large/)
 assert.deepEqual(calls,[[0,499]],'no extra pages are read once the combined limit is exceeded')
 assert.deepEqual(await hoursExportReader(signal)(batch('new-export',1)),[{id:'new-export-0'}])
})

test('hours export cannot mistake an unreadable count or a missing row for a complete snapshot',async()=>{
 for(const count of [null,undefined,-1,1.25,'1'])await assert.rejects(
  hoursExportReader(new AbortController().signal)(async()=>({data:[],error:null,count})),/hours_export_unavailable/,
 )
 await assert.rejects(
  hoursExportReader(new AbortController().signal)(async()=>({data:[null],error:null,count:1})),/hours_export_unavailable/,
 )
})
