import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parsePayrollReadiness,PAYROLL_EXPORT_LIMIT} from '../lib/administration/payroll-readiness.ts'
import {payrollCsv} from '../lib/administration/payroll-export.ts'
import {administrationCsvResponse} from '../modern/src/api/native-administration-exports.ts'

const ready={state:'ready',approved:3,submitted:2,rejected:1,sessions:4}

test('readiness only enables export for a bounded, coherent signed summary',()=>{
 assert.deepEqual(parsePayrollReadiness(ready),ready)
 assert.equal(parsePayrollReadiness({...ready,sessions:PAYROLL_EXPORT_LIMIT})?.state,'ready')
 for(const bad of [
  undefined,null,[],{}, {...ready,state:'future_state'}, {...ready,sessions:0},{...ready,sessions:PAYROLL_EXPORT_LIMIT+1},
  {...ready,approved:0},{...ready,submitted:-1},{...ready,rejected:NaN},{...ready,approved:Number.MAX_SAFE_INTEGER+1},
  {...ready,sessions:'4'},{...ready,approved:1.5},{...ready,state:'no_approved',sessions:0},
  {...ready,state:'no_sessions',sessions:4},
 ])assert.equal(parsePayrollReadiness(bad),null)
 for(const state of ['no_sessions','correction_required','too_large'])
  assert.deepEqual(parsePayrollReadiness({...ready,state,sessions:0}),{...ready,state,sessions:0})
 assert.deepEqual(parsePayrollReadiness({...ready,state:'no_approved',sessions:0,approved:0}),{...ready,state:'no_approved',sessions:0,approved:0})
})

test('portal obtains event-wide aggregates, preserves reviewer privilege and fails closed before exposing CSV',()=>{
 const page=readFileSync('app/(app)/portals/administration/timesheets/page.tsx','utf8')
 assert.match(page,/access\.db\.rpc\('upt_administration_payroll_export_readiness',\{p_event:eventFilter\}\)/)
 assert.doesNotMatch(page,/upt_administration_payroll_rows/)
 assert.match(page,/payrollResult&&!payrollResult\.error\?parsePayrollReadiness\(payrollResult\.data\):null/)
 const download=readFileSync('components/administration/payroll-download.tsx','utf8')
 assert.match(page,/readiness\.state==='ready'\s*\?\s*<div[^>]*>\s*<PayrollDownload key=\{eventFilter\} event=\{eventFilter\}/)
 assert.match(download,/const href='\/api\/administration\/payroll\/export\?event='\+encodeURIComponent\(event\)/)
 assert.match(download,/<VerifiedCsvDownload href=\{href\} filename=\{filename\} emptyError="no_approved_timesheets"/)
 const verified=readFileSync('components/administration/verified-csv-download.tsx','utf8')
 assert.match(verified,/fetch\(href,\{cache:'no-store',redirect:'error',signal:controller\.signal\}\)/)
 assert.match(page,/hasPayrollReviewAction=canReview&&/)
 assert.match(page,/href\('submitted',1,eventFilter,null\)/)
 assert.match(page,/href\('rejected',1,eventFilter,null\)/)
 assert.match(page,/data-payroll-status=/)
})

test('canonical database UTC timestamps work with the shared and native CSV entry points',async()=>{
 const row={
  session_id:'4ccd9daa-1b11-4ca7-ac14-03b5438bf5a5',
  event_id:'c71ee6c4-e882-46a5-8519-b01bf4a1f2ba',
  event_name:'Disposable test',
  user_id:'d59ed289-52fd-440a-8fb3-3fb14d3d5eb5',
  full_name:'Synthetic staff',
  timesheet_status:'locked',
  started_at:'2026-03-29T00:00:00.123Z',
  ended_at:'2026-03-29T01:00:00.123Z',
  gross_seconds:3600,break_seconds:900,net_seconds:2700,
 }
 const csv=payrollCsv([row])
 assert.match(csv,/"3600";"900";"2700";"0.750000"/)
 assert.throws(()=>payrollCsv([{...row,started_at:'2026-03-29T01:00:00.123456+01:00'}]),/Invalid approved payroll row/)
 const calls=[]
 const response=await administrationCsvResponse({
  rpc:async(name,args)=>{
   calls.push([name,args])
   return {data:name==='upt_can_manage_administration'?true:[row],error:null}
  },
 },'payroll',row.event_id)
 assert.equal(response.status,200)
 assert.equal(Buffer.from(await response.arrayBuffer()).toString("utf8"),csv)
 assert.deepEqual(calls,[
  ['upt_can_manage_administration',undefined],
  ['upt_administration_payroll_rows',{p_event:row.event_id}],
 ])
})
