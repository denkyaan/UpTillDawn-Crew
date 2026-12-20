import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const page=readFileSync('app/(app)/portals/administration/finance/page.tsx','utf8')
test('draft invoice dates support optional recalculation from payment terms',()=>{
 const action=page.slice(page.indexOf('async function updateInvoiceDates('),page.indexOf('async function createPaymentReminder('))
 assert.match(action,/formData\.get\('use_payment_terms'\)==='on'/)
 assert.match(action,/\.eq\('status','draft'\)\.retry\(false\)\.abortSignal\(signal\)\.maybeSingle\(\)/)
 assert.match(action,/\.select\('id,kind,payment_terms_days'\)/)
 assert.match(action,/party\?\.id!==document\.counterparty_id/)
 assert.match(action,/if\(calculated===null\)redirect/)
 assert.match(action,/financeDueDate\(issueDate,party\.payment_terms_days\)/)
 assert.match(page,/name="use_payment_terms"/)
 assert.match(page,/nl:'Vervaldatum berekenen via betalingstermijn'/)
})
