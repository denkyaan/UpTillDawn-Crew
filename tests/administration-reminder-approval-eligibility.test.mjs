import test from 'node:test'
import assert from 'node:assert/strict'
import {overdueCustomerInvoice} from '../lib/administration/payment-reminder-draft.ts'
import {readFileSync} from 'node:fs'
const page=readFileSync('app/(app)/portals/administration/finance/page.tsx','utf8')
test('reminder approval validates overdue invoices against credit-adjusted balances',()=>{
 const action=page.slice(page.indexOf('async function updatePaymentReminder('),page.indexOf('async function recordFinancialPayment('))
 assert.ok(action.includes("!invoice||invoice.id!==reminder.document_id"))
 assert.ok(action.includes("!overdueCustomerInvoice(invoice,belgianToday())"))
 assert.ok(action.includes('outstanding===null||outstanding<=0.005'))
 assert.ok(action.includes('reminderOutstanding('))
 assert.ok(action.includes("if(status==='approved')"))
 assert.ok(action.includes(".eq('status','draft')"))
})

test('approval eligibility distinguishes customer invoices, overdue calendar days and document status',()=>{
 const today='2028-03-01'
 const invoice={kind:'sales_invoice',status:'approved',due_date:'2028-02-29'}
 for(const variant of [{},{status:'issued'}])assert.equal(overdueCustomerInvoice({...invoice,...variant},today),true)
 for(const variant of [
  {status:'paid'},{status:'review'},{status:'void'},{kind:'purchase_invoice'},
  {due_date:null},{due_date:today},{due_date:'2028-03-02'},{due_date:'2028-02-30'},
 ])assert.equal(overdueCustomerInvoice({...invoice,...variant},today),false)
 assert.equal(overdueCustomerInvoice(invoice,'2028-02-30'),false)
})
