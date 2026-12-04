import test from 'node:test'
import assert from 'node:assert/strict'
import {parseInvoiceLineForm} from '../lib/administration/invoice-line-form.ts'

function form(overrides={}){
 const fields=new FormData()
 for(const [name,value] of Object.entries({description:'  Precision  ',quantity:'1.234',unit_price:'0.0123',vat_rate:'21.12',...overrides}))
  fields.set(name,value)
 return fields
}
test('invoice line forms preserve the exact allowed numeric precision',()=>{
 assert.deepEqual(parseInvoiceLineForm(form()),{description:'Precision',quantity:1.234,unit_price:0.0123,vat_rate:21.12})
 assert.deepEqual(parseInvoiceLineForm(form({quantity:'100000',unit_price:'999999999.0000',vat_rate:'100.00'})),{
  description:'Precision',quantity:100000,unit_price:999999999,vat_rate:100
 })
})
test('over-precision, coercion and out-of-bounds inputs are rejected rather than rounded',()=>{
 for(const bad of [{quantity:'1.2345'},{unit_price:'1.23456'},{vat_rate:'21.123'},{unit_price:'0x10'},{quantity:'1e2'},{unit_price:'Infinity'},{vat_rate:'100.01'},{quantity:'0'},{description:' '},{unit_price:''},{unit_price:'999999999.0001'}])
  assert.equal(parseInvoiceLineForm(form(bad)),null,JSON.stringify(bad))
})
