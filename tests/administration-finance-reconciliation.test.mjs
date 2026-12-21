import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {reconcileFinanceInvoice,financialAmountCents,totalFinancialCents} from '../lib/administration/finance-reconciliation.ts'
test('partial payments and credits reconcile in integer cents',()=>{
 assert.deepEqual(reconcileFinanceInvoice(10001,4000,3001,'issued'),{outstandingCents:3000,overpaymentCents:0,issues:[]})
})
test('fully settled invoice with wrong status is flagged',()=>{
 assert.deepEqual(reconcileFinanceInvoice(10000,6000,4000,'issued').issues,['settled_but_not_marked_paid'])
})
test('paid invoice with balance and overpayment are flagged',()=>{
 assert.deepEqual(reconcileFinanceInvoice(10000,9000,0,'paid').issues,['marked_paid_with_balance'])
 assert.deepEqual(reconcileFinanceInvoice(10000,10001,0,'paid').issues,['overpayment'])
})
test('draft, in-review and void invoices never treat recorded payments or credits as legitimate settlement',()=>{
 for(const [status,issue] of [['draft','unapproved_document_has_settlement'],['review','unapproved_document_has_settlement'],['void','void_document_has_settlement']]){
  assert.deepEqual(reconcileFinanceInvoice(10000,0,0,status).issues,[])
  for(const [paid,credited] of [[10000,0],[0,10000],[4000,6000],[10,0]]){
   const actual=reconcileFinanceInvoice(10000,paid,credited,status)
   assert.deepEqual(actual.issues,[issue])
   assert.equal(actual.outstandingCents,10000-paid-credited)
  }
 }
})
test('many stored payments and credits remain exact, including a zero invoice',()=>{
 const paid=totalFinancialCents(Array.from({length:2000},()=> '0.01'))
 const credited=totalFinancialCents(['5.01','4.99'])
 assert.deepEqual(reconcileFinanceInvoice(3000,paid,credited,'paid'),{outstandingCents:0,overpaymentCents:0,issues:[]})
 assert.deepEqual(reconcileFinanceInvoice(0,0,0,'approved'),{outstandingCents:0,overpaymentCents:0,issues:[]})
})
test('invalid cents and overflow fail closed',()=>{
 for(const amount of [-1,0.1,Infinity,NaN,Number.MAX_SAFE_INTEGER+1])
  assert.throws(()=>reconcileFinanceInvoice(amount,0,0,'issued'))
 assert.throws(()=>reconcileFinanceInvoice(100,Number.MAX_SAFE_INTEGER,1,'issued'))
})

test('invoice details and finance CSV both use shared reconciliation',()=>{
 const detail=readFileSync('app/(app)/portals/administration/modules/invoices/[id]/page.tsx','utf8')
 const csv=readFileSync('app/api/administration/finance/export/route.ts','utf8')
 assert.match(detail,/reconcileFinanceInvoice\(invoiceCents,paidCents,creditCents,doc\.status\)/)
 assert.match(detail,/financialAmountCents\(value\)/)
 assert.match(detail,/totalFinancialCents\(values\)/)
 assert.match(detail,/Number\.isSafeInteger\(paidCents\+creditCents\)/)
 assert.doesNotMatch(detail,/Math\.round\([^\n]*\*100\)\s*\/100/)
 assert.match(detail,/reconciliation\.outstandingCents\/100/)
 assert.match(detail,/paymentOnly\.overpaymentCents\/100/)
 assert.match(detail,/Math\.max\(0,paidCents-Math\.max\(0,invoiceCents-creditCents\)\)\/100/)
 assert.match(csv,/reconcileFinanceInvoice\(/)
})

test('monetary parsing accepts exact cents and rejects malformed precision',()=>{
 assert.equal(financialAmountCents('12.34'),1234)
 assert.equal(financialAmountCents(0),0)
 assert.equal(totalFinancialCents(['0.10','0.20','99.70']),10000)
 for(const invalid of [null,undefined,'',false,'NaN',-0.01,0.001,Infinity,Number.MAX_SAFE_INTEGER])
  assert.throws(()=>financialAmountCents(invalid))
 assert.throws(()=>totalFinancialCents([Number.MAX_SAFE_INTEGER/100,1]))
})

test('financial amounts are converted as decimal cents without float tolerance',()=>{
 for(const [amount,cents] of [['0.01',1],['0.10',10],['999999999999.99',99999999999999],['12',1200],[0.1,10],[12.34,1234]]){
  assert.equal(financialAmountCents(amount),cents)
 }
 for(const invalid of ['0.001','1.999','1e2','1,20',' 12.34 ','01.20','-0.01','99999999999999.99',1e-7,1e21]){
  assert.throws(()=>financialAmountCents(invalid),String(invalid))
 }
 assert.equal(totalFinancialCents(Array.from({length:1000},()=> '0.01')),1000)
})
