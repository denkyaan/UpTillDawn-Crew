import test from 'node:test'
import assert from 'node:assert/strict'
import {buildSalesReconciliationReport,salesReconciliationExceptionsCsv} from '../../lib/administration/sales-reconciliation-report.ts'
const paid={provider:'eventpay',transactionId:'settled',eventId:'event',category:'merch',
 amountCents:2500,currency:'EUR',status:'paid',saleReference:'receipt'}
const refund={...paid,transactionId:'refund-1',amountCents:500,status:'refunded'}
const reordered=row=>Object.fromEntries(Object.entries(row).reverse())

test('equivalent provider movements from differently ordered JSON fields remain duplicates, not conflicts',()=>{
 const report=buildSalesReconciliationReport([
  {...paid,status:'pending'},reordered(refund),paid,reordered(paid),refund,
  {...refund,amountCents:600}, // A different amount for the same refund still needs review.
 ])
 assert.equal(report.acceptedCount,2)
 assert.equal(report.totals.merch,2000)
 assert.equal(report.events[0].paidCents.merch,2500)
 assert.equal(report.events[0].refundedCents.merch,500)
 assert.deepEqual(report.exceptions,{
  conflicts:['eventpay:refund-1'],duplicates:['eventpay:settled','eventpay:settled','eventpay:refund-1'],
  unmatched:[],pending:[],
 })
 const csv=salesReconciliationExceptionsCsv(report)
 assert.equal(csv.match(/"conflicts";"eventpay:refund-1"/g)?.length,1)
 assert.equal(csv.match(/"duplicates";"eventpay:settled"/g)?.length,2)
})
