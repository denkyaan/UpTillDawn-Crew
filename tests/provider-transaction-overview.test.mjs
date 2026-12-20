import test from 'node:test'
import assert from 'node:assert/strict'
import {readProviderTransactionOverview} from '../lib/administration/provider-transaction-overview.ts'
import {reportProviderTransactions,eventPayRecordedCoverage} from '../lib/administration/provider-transaction-report.ts'

const eventId='00000000-0000-4000-8000-000000000001'
const row={id:'00000000-0000-4000-8000-000000000002',event_id:eventId,provider:'eventpay',
 transaction_id:'T1',category:'bar',sale_reference:'R1',status:'paid',amount_cents:800,currency:'EUR',
 occurred_at:'2026-12-10T20:00:00Z',imported_at:'2026-12-10T20:01:00Z'}
const actual=rows=>({transactionCount:rows.length,report:reportProviderTransactions(rows),eventPayRecordedCoverage:eventPayRecordedCoverage(rows)})
test('provider overview accepts the actual report contract for empty and populated results',()=>{
 const cancelled={...row,imported_at:undefined}
 for(const payload of [actual([]),actual([row]),actual([cancelled]),actual([{...row,status:'pending'}])]){
  assert.equal(readProviderTransactionOverview(payload),payload)
 }
})
test('provider overview rejects partial reports before any financial figure is rendered',()=>{
 for(const failure of [
  value=>{value.report=null},value=>{value.transactionCount=-1},value=>{value.report.totals.bar=null},
  value=>{value.report.totals.tickets=Number.MAX_SAFE_INTEGER},
  value=>{value.report.exceptions.conflicts=null},value=>{value.report.exceptions.pending=[{}]},
  value=>{value.report.events=[null]},value=>{value.report.events[0].eventId='unknown'},
  value=>{value.report.events[0].refundedCents=null},
  value=>{value.report.events.push(value.report.events[0])},
  value=>{value.eventPayRecordedCoverage=null},value=>{value.eventPayRecordedCoverage[0].count=0},
  value=>{value.eventPayRecordedCoverage[0].lastTransactionAt=null},
  value=>{value.eventPayRecordedCoverage[0].lastRecordedAt='not a date'},
  value=>{value.eventPayRecordedCoverage.push(value.eventPayRecordedCoverage[0])},
  value=>{value.transactionCount=0},
  value=>{value.report.acceptedCount=0},
  value=>{value.report.events[0].acceptedTransactions=2},
  value=>{value.report.events[0].netCents.bar=801},
  value=>{value.report.totals.bar=0},
  value=>{value.eventPayRecordedCoverage[0].count=2},
 ]){
  const payload=actual([row])
  failure(payload)
  assert.throws(()=>readProviderTransactionOverview(payload),/Invalid/)
 }
})

test('a report cannot claim to be empty while carrying unresolved transaction records',()=>{
 const pending=actual([{...row,status:'pending',provider:'sumup',category:'merch'}])
 assert.equal(readProviderTransactionOverview(pending),pending)
 pending.transactionCount=0
 assert.throws(()=>readProviderTransactionOverview(pending),/Invalid/)
})

test('EventPay overview rejects invalid database times before showing terminal activity',()=>{
 for(const key of ['lastTransactionAt','lastRecordedAt']){
  for(const time of ['2026-02-29T22:30:00Z','2026-12-10T24:00:00+01:00','2026-12-10']){
   const payload=actual([row])
   payload.eventPayRecordedCoverage[0][key]=time
   assert.throws(()=>readProviderTransactionOverview(payload),/Invalid EventPay recording coverage/)
  }
 }
 const payload=actual([row])
 payload.eventPayRecordedCoverage[0].lastRecordedAt='2026-12-10T23:10:21.123456+01:00'
 assert.equal(readProviderTransactionOverview(payload),payload)
})

test('case differences cannot turn one EventPay event into two otherwise balanced records',()=>{
 const first='ab000000-0000-4000-8000-000000000001',second='ab000000-0000-4000-8000-000000000002'
 const payload=actual([{...row,event_id:first},{...row,id:'00000000-0000-4000-8000-000000000003',event_id:second,transaction_id:'T2',sale_reference:'R2'}])
 assert.equal(readProviderTransactionOverview(payload),payload)
 const repeatCoverage=structuredClone(payload)
 repeatCoverage.eventPayRecordedCoverage[1].eventId=first.toUpperCase()
 assert.throws(()=>readProviderTransactionOverview(repeatCoverage),/Invalid EventPay recording coverage/)
 const repeatTotals=structuredClone(payload)
 repeatTotals.report.events[1].eventId=first.toUpperCase()
 assert.throws(()=>readProviderTransactionOverview(repeatTotals),/Invalid provider event totals/)
})

test('mixed-case UUID representations count as one event and retain both verified movements',()=>{
 const event='ab000000-0000-4000-8000-000000000001'
 const payload=actual([
  {...row,event_id:event},
  {...row,event_id:event.toUpperCase(),id:'00000000-0000-4000-8000-000000000003',status:'refunded',amount_cents:300},
 ])
 assert.equal(payload.report.events.length,1)
 assert.equal(payload.report.events[0].eventId,event)
 assert.equal(payload.report.totals.bar,500)
 assert.equal(payload.eventPayRecordedCoverage.length,1)
 assert.equal(payload.eventPayRecordedCoverage[0].count,2)
 assert.equal(readProviderTransactionOverview(payload),payload)
})
