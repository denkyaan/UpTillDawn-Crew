import test from 'node:test'
import assert from 'node:assert/strict'
import {confirmFinancialDocumentSample,confirmInvoiceRegisterPage} from '../lib/administration/invoice-register-observation.ts'

const invoice={id:'a1000000-0000-4000-8000-000000000001',kind:'sales_invoice',status:'open',gross_amount:'125.50',currency:'EUR',document_number:'2026-03',issue_date:'2024-02-29',due_date:'2024-03-31'}
const second={...invoice,id:'a1000000-0000-4000-8000-000000000002',kind:'purchase_invoice',gross_amount:-30,currency:null,document_number:null,issue_date:null,due_date:null}
const page=(data,count=data?.length??0,offset=0,size=50,error=null)=>confirmInvoiceRegisterPage({data,count,error},offset,size)
const sample=(data,error=null)=>confirmFinancialDocumentSample({data,error})

test('invoice register accepts actual calendar dates, null dates and exactly sized end pages',()=>{
 assert.deepEqual(page([invoice,second],52,50),{data:[invoice,second],count:52})
 assert.deepEqual(page([],10,50),{data:[],count:10})
 for(const patch of [{issue_date:'2023-02-29'},{due_date:'2026-04-31'},{due_date:' 2026-04-30 '},{issue_date:'2026-01-15T12:23:00Z'},{due_date:[]}]){
  assert.equal(page([{...invoice,...patch}]),null,JSON.stringify(patch))
 }
 assert.equal(page([invoice,{...invoice,id:invoice.id.toUpperCase()}]),null,'same UUID is not a second invoice')
})

test('partial, malformed and inconsistent invoices are never shown as a complete invoice page',()=>{
 for(const data of [null,[null],[0],[[]],[{...invoice,kind:'credit_note'}],[{...invoice,status:''}],
  [{...invoice,gross_amount:'1,000.00'}],[{...invoice,gross_amount:Infinity}],[{...invoice,currency:'eur'}],[{...invoice,document_number:12}]]){
  assert.equal(page(data),null)
 }
 for(const count of [NaN,Infinity,-1,1.1,'1',null,2])assert.equal(page([invoice],count),null)
 assert.equal(confirmInvoiceRegisterPage({data:[invoice],count:1},0,50),null)
 assert.equal(page([invoice],1,0,50,{code:'timeout'}),null)
})

test('financial sample distinguishes drafts and confirmed empty from missing or duplicate document data',()=>{
 const draft={...second,kind:'purchase_order',status:'draft',gross_amount:null}
 assert.deepEqual(sample([invoice,draft]),[invoice,draft])
 assert.deepEqual(sample([]),[])
 assert.equal(sample(Array(51).fill(invoice)),null)
 assert.equal(sample([invoice,{...invoice,id:invoice.id.toUpperCase()}]),null)
 for(const patch of [{kind:'  '},{status:'\t'},{due_date:'2026-04-31'},{gross_amount:[]},{gross_amount:'NaN'},{gross_amount:Infinity},{id:'invalid'},{due_date:undefined}]){
  assert.equal(sample([{...invoice,...patch}]),null)
 }
 assert.equal(sample([invoice],{code:'unavailable'}),null)
})
