import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const page=readFileSync('app/(app)/portals/administration/finance/page.tsx','utf8')
test('reminder creation validates overdue invoices against credit-adjusted balances',()=>{
 const action=page.slice(page.indexOf('async function createPaymentReminder('),page.indexOf('async function editPaymentReminderDraft('))
 const settlement=page.slice(page.indexOf('async function reminderOutstanding('),page.indexOf('function belgianToday('))
 assert.match(settlement,/loadFinancialSettlement\(supabase,documentId\)/)
 assert.match(action,/overdueCustomerInvoice\(invoice,today\)/)
 assert.match(action,/await reminderOutstanding\(/)
 assert.match(action,/outstanding===null\)redirect\(location\+'\?reminderUnconfirmed=1'\)/)
 assert.match(action,/eligiblePaymentReminder\(invoice,today,outstanding\)/)
 assert.ok(action.indexOf('if(outstanding===null)')<action.indexOf('eligiblePaymentReminder('))
 assert.ok(action.indexOf('await reminderOutstanding(')<action.indexOf(".from('admin_payment_reminders').insert"))
})
