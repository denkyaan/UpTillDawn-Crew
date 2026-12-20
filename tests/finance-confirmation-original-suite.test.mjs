import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmFinanceDraftAttempt,validFinanceDraftAttempt} from '../lib/administration/finance-draft-attempt.ts'
import {confirmFinancePayment,financePaymentReceipt} from '../lib/administration/finance-payment-receipt.ts'

const key='a1000000-0000-4000-8000-000000000001'
const owner='a1000000-0000-4000-8000-000000000002'
const documentId='b2000000-0000-4000-8000-000000000003'
const success=data=>({data,error:null})
const failed=code=>({data:null,error:{code}})
const disconnected=()=>{throw new Error('Synthetic connection closed')}
const draft={id:key,kind:'quote',title:'Fixture stage hire',contact_id:null}
const draftRecord={...draft,created_by:owner,status:'draft'}
const payment={id:key,documentId,cents:1599,paidOn:'2026-03-01',reference:'fixture-259'}
const paymentRecord={
 id:key.toUpperCase(),document_id:documentId.toUpperCase(),
 amount:'15.99',paid_on:payment.paidOn,bank_reference:payment.reference,
}

test('Original finance draft confirms the same attempt from a complete persisted receipt, never by repeating insertion',async()=>{
 assert.equal(validFinanceDraftAttempt(key),true)
 for(const value of [null,undefined,1234,'',key.toUpperCase(),key.replace('-4000-','-7000-')]){
  assert.equal(validFinanceDraftAttempt(value),false)
 }
 for(const [initial,observed,outcome,reads] of [
  [success([{id:key}]),null,'saved',0],
  ...['23502','23503','23514','42501','22P02'].map(code=>[failed(code),null,'rejected',0]),
  [failed('23505'),success(draftRecord),'saved',1],
  [success([]),success(draftRecord),'saved',1],
  [success([null]),success(draftRecord),'saved',1],
  [disconnected,success(draftRecord),'saved',1],
  [undefined,success(draftRecord),'saved',1],
  [failed('PGRST000'),success(null),'unconfirmed',1],
  [success([]),success([draftRecord]),'unconfirmed',1],
  [success([]),success({...draftRecord,created_by:documentId}),'unconfirmed',1],
  [success([]),success({...draftRecord,contact_id:documentId}),'unconfirmed',1],
  [success([]),success({...draftRecord,title:'Previous quotation'}),'unconfirmed',1],
  [success([]),failed('PGRST000'),'unconfirmed',1],
  [success([]),disconnected,'unconfirmed',1],
 ]){
  const events=[]
  const observe=(name,fixture)=>async signal=>{
   assert.equal(signal.aborted,false)
   events.push(name)
   return typeof fixture==='function'?fixture():fixture
  }
  assert.equal(await confirmFinanceDraftAttempt(draft,owner,observe('insert',initial),observe('read',observed)),outcome)
  assert.deepEqual(events,reads?['insert','read']:['insert'])
 }
})

test('Original finance ledger distinguishes no transaction from a contradictory or unreadable payment record',async()=>{
 for(const [value,outcome] of [
  [success(paymentRecord),'saved'],
  [success({...paymentRecord,amount:15.99}),'saved'],
  [success(null),'missing'],
  [failed('PGRST000'),'unconfirmed'],
  [undefined,'unconfirmed'],
  [success([]),'unconfirmed'],
  [success(undefined),'unconfirmed'],
  [success('saved'),'unconfirmed'],
  [success({...paymentRecord,id:42}),'unconfirmed'],
  [success({...paymentRecord,id:documentId}),'unconfirmed'],
  [success({...paymentRecord,document_id:null}),'unconfirmed'],
  [success({...paymentRecord,paid_on:null}),'unconfirmed'],
  [success({...paymentRecord,bank_reference:42}),'unconfirmed'],
  [success({...paymentRecord,amount:null}),'unconfirmed'],
  [success({...paymentRecord,amount:'15.999'}),'unconfirmed'],
  [success({...paymentRecord,document_id:owner}),'conflict'],
  [success({...paymentRecord,amount:'15.98'}),'conflict'],
  [success({...paymentRecord,paid_on:'2026-03-02'}),'conflict'],
  [success({...paymentRecord,bank_reference:null}),'conflict'],
  [success({...paymentRecord,bank_reference:'another receipt'}),'conflict'],
 ]){
  let reads=0
  assert.equal(await financePaymentReceipt(payment,async signal=>{
   assert.equal(signal.aborted,false)
   reads++
   return value
  }),outcome)
  assert.equal(reads,1)
 }
 assert.equal(await financePaymentReceipt({...payment,reference:null},async()=>success({...paymentRecord,bank_reference:null})),'saved')
})

test('Original finance payment confirmation distinguishes an explicitly refused absent booking from an uncertain or already saved one',async()=>{
 for(const [initial,observed,outcome] of [
  [success({id:key}),success(null),'unconfirmed'],
  [disconnected,success(null),'unconfirmed'],
  [disconnected,success(paymentRecord),'saved'],
  [failed('23505'),success(null),'conflict'],
  [failed('23505'),success(paymentRecord),'saved'],
  [failed('23514'),failed('PGRST002'),'unconfirmed'],
  [failed('PGRST002'),success(null),'unconfirmed'],
  [success(null),success({...paymentRecord,amount:16}),'conflict'],
 ]){
  const events=[]
  assert.equal(await confirmFinancePayment(payment,async()=>{
   events.push('write')
   return typeof initial==='function'?initial():initial
  },async()=>{events.push('read');return observed}),outcome)
  assert.deepEqual(events,['write','read'])
 }
})

test('leaving Original finance view stops follow-up locally without marking an interrupted draft or payment as saved',async()=>{
 for(const confirm of [
  (write,read,signal)=>confirmFinanceDraftAttempt(draft,owner,write,read,signal),
  (write,read,signal)=>confirmFinancePayment(payment,write,read,signal),
 ]){
  const view=new AbortController(),started=Promise.withResolvers(),transport=Promise.withResolvers()
  const pending=confirm(signal=>{started.resolve(signal);return transport.promise},()=>assert.fail('abandoned workspace must not start another read'),view.signal)
  const active=await started.promise
  assert.equal(active.aborted,false)
  view.abort()
  assert.equal(await pending,'unconfirmed')
  assert.equal(active.aborted,true)
  transport.resolve(success({id:key}))
 }
})
