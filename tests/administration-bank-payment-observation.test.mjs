import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmedBankPayments,confirmedBankReminders} from '../lib/administration/bank-payment-observation.ts'

const id='77aa86bc-306a-4f69-be21-2fcff741642d'
const ok=data=>({data,error:null})
const payment={id,amount:'12.15',paid_on:'2028-02-29'}
const reminder={id,subject:'Synthetic reminder',recipient_email:'fixture@example.invalid',status:'draft'}

test('payment summaries distinguish a validated empty sample from a failed response',()=>{
 for(const read of [confirmedBankPayments,confirmedBankReminders]){
  assert.deepEqual(read(ok([])),[])
  for(const sample of [null,{error:'disconnected',data:[]},ok({partial:true}),ok([null]),ok(Array(51).fill({id}))])
   assert.equal(read(sample),null)
 }
})

test('payment summaries reject invalid dates, impossible amounts, and duplicate rows',()=>{
 assert.deepEqual(confirmedBankPayments(ok([payment])),[payment])
 assert.deepEqual(confirmedBankPayments(ok([{...payment,amount:0.01}])),[{...payment,amount:0.01}])
 for(const change of [{paid_on:'2026-02-29'},{amount:'Infinity'},{amount:-10},{amount:'0.00'},{amount:'0.001'},{id:'invalid'}])
  assert.equal(confirmedBankPayments(ok([{...payment,...change}])),null)
 assert.equal(confirmedBankPayments(ok([payment,{...payment,id:id.toUpperCase()}])),null)
})

test('reminder summaries keep drafts and decisions but reject partial and duplicate snapshots',()=>{
 for(const status of ['draft','approved','cancelled']){
  const row={...reminder,status}
  assert.deepEqual(confirmedBankReminders(ok([row])),[row])
 }
 for(const change of [{status:'sent'},{subject:'   '},{recipient_email:null},{id:'invalid'}])
  assert.equal(confirmedBankReminders(ok([{...reminder,...change}])),null)
 assert.equal(confirmedBankReminders(ok([reminder,reminder])),null)
})
