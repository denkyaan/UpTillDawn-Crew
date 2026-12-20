import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {financeContactFields} from '../lib/administration/finance-contact-form.ts'
const sql=readFileSync('supabase/migrations/20261027234500_administration_counterparty_billing_details.sql','utf8')
const page=readFileSync('app/(app)/portals/administration/finance/page.tsx','utf8')
test('billing migration restricts bank formats, addresses and payment terms',()=>{
 for(const field of ['street_address','postal_code','city','country_code','iban','bic','payment_terms_days'])assert.match(sql,new RegExp(field))
 assert.match(sql,/between 0 and 365/)
 assert.match(sql,/admin_counterparty_iban_format/)
})
test('create and edit counterparty include billing details',()=>{
 const create=page.slice(page.indexOf('async function createCounterparty('),page.indexOf('async function updateCounterparty('))
 const edit=page.slice(page.indexOf('async function updateCounterparty('),page.indexOf('async function createDraft('))
 assert.match(create,/financeContactFields\(formData\)/)
 assert.match(edit,/financeContactFields\(formData\)/)
 assert.match(create,/\.insert\(\{id,\.\.\.fields\}\)/)
 assert.match(edit,/\.update\(fields\)/)
 const form=new FormData()
 for(const [name,value] of Object.entries({
  name:'Fixture supplier',kind:'supplier',street_address:'Fixture Lane 10',postal_code:'9000',city:'Ghent',
  country_code:'be',iban:'BE68 5390 0754 7034',bic:'GKCC BE BB',payment_terms_days:'30',
  enterprise_number:'0555000000',vat_number:'BE0555000000',peppol_endpoint:'0208:0555000000',
 }))form.set(name,value)
 const fields=financeContactFields(form)
 assert.deepEqual(fields,{
  name:'Fixture supplier',kind:'supplier',email:null,street_address:'Fixture Lane 10',postal_code:'9000',city:'Ghent',
  country_code:'BE',iban:'BE68539007547034',bic:'GKCCBEBB',payment_terms_days:30,
  enterprise_number:'0555000000',vat_number:'BE0555000000',peppol_endpoint:'0208:0555000000',
 })
 assert.match(page,/name="payment_terms_days"/)
 assert.match(page,/<BillingAddressFields locale=\{locale\}/)
 const addressFields=readFileSync("components/administration/billing-address-fields.tsx","utf8")
 assert.match(addressFields,/name="street_address"/)
 for(const name of ["postal_code","city","country_code"])assert.ok(addressFields.includes(`name="${name}"`))
 assert.match(page,/name="iban"/)
})
