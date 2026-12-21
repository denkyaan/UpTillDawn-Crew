import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmedFinancePaymentHistory,confirmedFinanceReminderHistory} from '../lib/administration/finance-history-rows.ts'

test('finance accepts a confirmed decimal payment and refuses malformed monetary and calendar history',()=>{
 const row={amount:'2.00',paid_on:'2026-03-08',bank_reference:null}
 for(const valid of [row,{...row,amount:0.01},{...row,bank_reference:'Kassa storting'},{...row,paid_on:'2028-02-29'}])
  assert.equal(confirmedFinancePaymentHistory(valid),true)
 for(const unconfirmed of [{amount:'2.001'},{amount:null},{amount:-2},{amount:0},{paid_on:'2026-02-29'},
  {paid_on:'2026-03-08T00:00:00Z'},{paid_on:null},{bank_reference:true},{bank_reference:undefined}])
  assert.equal(confirmedFinancePaymentHistory({...row,...unconfirmed}),false,JSON.stringify(unconfirmed))
})

test('finance accepts only complete readable reminder revisions before showing their edit or approval controls',()=>{
 const row={revision:1,reminder_number:1,status:'draft',recipient_email:'fixture@example.invalid',
  subject:'Relance',body:'Solde restant: 2 EUR.',created_at:'2026-03-08T10:00:00.000123+00:00'}
 for(const valid of [row,{...row,status:'approved',revision:2},{...row,status:'cancelled',reminder_number:9}])
  assert.equal(confirmedFinanceReminderHistory(valid),true)
 for(const unconfirmed of [{revision:0},{revision:1.5},{revision:'2'},{reminder_number:0},{reminder_number:10},{reminder_number:'1'},
  {reminder_number:1.5},{status:'pending'},{recipient_email:42},{recipient_email:'missing-recipient'},
  {subject:9},{subject:'  '},{subject:'a'.repeat(201)},{body:null},{body:'  '},{body:'a'.repeat(10001)},
  {created_at:'2026-02-30T00:00:00Z'},{created_at:null}])
  assert.equal(confirmedFinanceReminderHistory({...row,...unconfirmed}),false,Object.keys(unconfirmed).join(','))
})
