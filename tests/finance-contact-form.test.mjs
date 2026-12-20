import test from 'node:test'
import assert from 'node:assert/strict'
import {financeContactFields,financeContactId} from '../lib/administration/finance-contact-form.ts'

test('finance contact form keeps normalized optional billing fields and zero-day terms',()=>{
 const form=new FormData()
 for(const [name,value] of Object.entries({
  name:' Fixture customer ',kind:' customer ',email:' billing@example.invalid ',street_address:' Fixture Street 3 ',
  postal_code:' 1000 ',city:' Fixture City ',country_code:' be ',iban:' be00 1234 5678 9012 ',
  bic:' test be00 abc ',payment_terms_days:' 0 ',vat_number:' TEST-TAX ',
  enterprise_number:' TEST-COMPANY ',peppol_endpoint:' 0000:TEST ',
 }))form.set(name,value)
 assert.deepEqual(financeContactFields(form),{
  name:'Fixture customer',kind:'customer',email:'billing@example.invalid',street_address:'Fixture Street 3',
  postal_code:'1000',city:'Fixture City',country_code:'BE',iban:'BE00123456789012',
  bic:'TESTBE00ABC',payment_terms_days:0,vat_number:'TEST-TAX',enterprise_number:'TEST-COMPANY',peppol_endpoint:'0000:TEST',
 })
 form.delete('payment_terms_days')
 form.set('kind','both')
 form.set('name','x'.repeat(200))
 assert.equal(financeContactFields(form).payment_terms_days,null)
 form.set('bic','testbe00')
 form.set('city',' ')
 assert.equal(financeContactFields(form).bic,'TESTBE00')
 assert.equal(financeContactFields(form).city,null)
 form.append('name','x'.repeat(200))
 assert.equal(financeContactFields(form),null)
})

test('finance contact edits require just one valid identifier',()=>{
 const form=new FormData()
 assert.equal(financeContactId(form),null)
 form.set('counterparty_id','invalid')
 assert.equal(financeContactId(form),null)
 const id='00000000-0000-4000-8000-000000000001'
 form.set('counterparty_id',id)
 assert.equal(financeContactId(form),id)
 form.append('counterparty_id','00000000-0000-4000-8000-000000000002')
 assert.equal(financeContactId(form),null)
})
