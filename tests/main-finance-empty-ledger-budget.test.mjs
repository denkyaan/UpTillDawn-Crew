import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const finance=readFileSync('app/(app)/portals/administration/finance/page.tsx','utf8')
test('Empty finance ledger skips unnecessary document-related RLS queries without losing summary and new-document workflows',()=>{
 assert.match(finance,/const ledgerSummary=await withRequestDeadline\(7500,[\s\S]*?\.rpc\('upt_administration_finance_summary'\)\.abortSignal\(signal\)/)
 assert.match(finance,/if\(!ledgerSummary\|\|ledgerSummary\.error\|\|!ledgerSummary\.data\)return <main/)
 assert.match(finance,/data-finance-ledger-unavailable/)
 assert.match(finance,/const lines=balances&&documentScope\.length\?await readCompleteRowPages\(/)
 assert.match(finance,/const noFinancialDocuments=Number\(ledgerSummary\.data\.documents\)===0/)
 assert.match(finance,/const readRelated=[\s\S]*?if\(!documentScope\.length\)return \[\][\s\S]*?return readCompleteRowPages/)
 assert.match(finance,/const scanPaths=storedPaths\.slice\(0,420\)/)
 for(const table of ['admin_financial_payments','admin_payment_reminders','admin_financial_attachments'])
  assert.match(finance,new RegExp("readRelated<\\w+>\\('"+table+"'"))
 assert.match(finance,/noFinancialDocuments\?\{data:\[\],error:null\}:await .*\.rpc\('upt_administration_document_balances'/)
 assert.match(finance,/from\('admin_counterparties'\)\.select/)
 assert.match(finance,/from\('events'\)\.select/)
 assert.match(finance,/return <main className="mx-auto max-w-5xl/)
 for(const action of ['createDraft','createCounterparty','updateCounterparty','recordFinancialPayment','createPaymentReminder','uploadFinancialAttachment'])
  assert.ok(finance.includes('action={'+action+'}'),action+' workflow lost')
 assert.match(finance,/currentPortalAssignments\(\)/)
 assert.match(finance,/!canOpenPortal\('administration'/)
})
