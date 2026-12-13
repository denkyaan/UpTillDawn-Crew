import test from 'node:test'
import assert from 'node:assert/strict'
import {creditNoteSourceOptionId,isCreditNoteSource} from '../lib/administration/credit-note-source.ts'

const candidate={id:'abe10000-0000-4000-8000-000000000001',kind:'sales_invoice',status:'issued',currency:'EUR',gross_amount:'20.00',document_number:'ARCHIVE-1'}
test('the original invoice must be valid and match the EUR credit draft',()=>{
 for(const kind of ['sales_invoice','purchase_invoice'])for(const status of ['approved','issued','paid']){
  const invoice={...candidate,kind,status}
  assert.equal(isCreditNoteSource(invoice),true)
  assert.equal(creditNoteSourceOptionId(invoice),candidate.id)
 }
 for(const invoice of [null,'invoice',{...candidate,kind:'credit_note'},{...candidate,status:'review'},{...candidate,status:'void'},{...candidate,currency:'USD'}]){
  assert.equal(isCreditNoteSource(invoice),false)
  assert.equal(creditNoteSourceOptionId(invoice),null)
 }
})
test('unverified option metadata cannot enter the catalogue',()=>{
 for(const options of [{id:'missing'},{id:null},{document_number:5},{gross_amount:null},{gross_amount:' '},{gross_amount:Infinity},{gross_amount:'unknown'}])
  assert.equal(creditNoteSourceOptionId({...candidate,...options}),null)
 assert.equal(creditNoteSourceOptionId({...candidate,gross_amount:0,document_number:null}),candidate.id)
})
