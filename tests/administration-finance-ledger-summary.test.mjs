import test from 'node:test'
import assert from 'node:assert/strict'
import {readFinanceLedgerSummary} from '../lib/administration/finance-summary.ts'

const receipt={documents:'12',drafts:'3',paid_cents:'9223372036854775807',outstanding_cents:'200',overdue_cents:'100',overdue_1_30:'1',overdue_31_60:'0',overdue_61_plus:'0'}
test('decodes an exact ledger snapshot without rounding large integer cents',()=>{
 assert.equal(readFinanceLedgerSummary(receipt),receipt)
 const empty=Object.fromEntries(Object.keys(receipt).map(key=>[key,'0']))
 assert.equal(readFinanceLedgerSummary(empty),empty)
})
test('unavailable or partial money and count values cannot be shown as booked totals',()=>{
 for(const bad of [null,undefined,[],true,{},[receipt]])assert.equal(readFinanceLedgerSummary(bad),null)
 for(const key of Object.keys(receipt)){
  const partial={...receipt};delete partial[key]
  assert.equal(readFinanceLedgerSummary(partial),null,key)
  for(const value of [2n,0,'',null,'-1','1.1','3e2','01',' 2','1\n','9223372036854775808','9'.repeat(60)])
   assert.equal(readFinanceLedgerSummary({...receipt,[key]:value}),null,String(value))
 }
})
