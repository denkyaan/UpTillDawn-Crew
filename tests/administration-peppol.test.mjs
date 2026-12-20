import test from 'node:test'
import assert from 'node:assert/strict'
import {preparePeppol,peppolDecimal,belgianEnterpriseValid,peppolEndpointValid} from '../lib/administration/peppol.ts'
import {peppolInput,peppolSamples} from './fixtures/peppol-input.mjs'

for(const [name,input] of Object.entries(peppolSamples()))test('Peppol prepares '+name,()=>{
 const result=preparePeppol(input);assert.deepEqual(result.issues,[]);assert.ok(result.xml?.startsWith('<?xml'));const payable=(Number(input.document.gross_amount)-(input.payments??[]).reduce((sum,value)=>sum+Number(value),0)).toFixed(2);assert.ok(result.xml.includes('<cbc:PayableAmount currencyID="EUR">'+payable+'</cbc:PayableAmount>'))
})
test('Peppol requires explicit zero-VAT treatment and approved company/invoice data',()=>{
 const input=peppolInput();input.profileApproved=false;input.document.status='draft';input.lines[0].vat_rate='0';input.lines[0].vat_category=null
 const result=preparePeppol(input);assert.equal(result.xml,null)
 for(const path of ['seller.approved','document.status','lines.1.vat_category'])assert.ok(result.issues.some(issue=>issue.path===path))
})
test('Peppol escapes names and references and rejects XML control characters',()=>{
 const input=peppolInput();input.document.buyer_reference='X<&"';input.lines[0].description='A < B & C'
 assert.ok(preparePeppol(input).xml.includes('X&lt;&amp;&quot;'))
 assert.ok(preparePeppol(input).xml.includes('A &lt; B &amp; C'))
 input.seller.name='Bad\u0000name';assert.equal(preparePeppol(input).xml,null)
 input.seller.name='Bad\ud800name';assert.equal(preparePeppol(input).xml,null)
})
test('Peppol catches changed headers and the historical per-line VAT rounding difference',()=>{
 const input=peppolSamples()['invoice-group-rounding'];input.document.tax_amount='0.02';input.document.gross_amount='0.08'
 assert.ok(preparePeppol(input).issues.some(issue=>issue.code==='rounding'))
})
test('Peppol rejects inconsistent company IDs, endpoints, countries and currencies',()=>{
 assert.equal(belgianEnterpriseValid('0000000196'),true);assert.equal(belgianEnterpriseValid('0000000197'),false)
 const input=peppolInput();input.seller.peppol_endpoint='0208:0000000295';input.document.currency='ZZZ';input.buyer.country_code='XX'
 assert.equal(preparePeppol(input).xml,null);assert.ok(preparePeppol(input).issues.some(issue=>issue.code==='mismatch'))
})
test('credit notes must refer to an approved outgoing invoice for the same buyer and currency',()=>{
 const input=peppolSamples()['credit-standard'];input.original.counterparty_id='different-buyer'
 assert.equal(preparePeppol(input).xml,null)
 input.original.counterparty_id='customer-1';input.original.kind='purchase_invoice';assert.equal(preparePeppol(input).xml,null)
})
test('outside-VAT XML omits VAT identifiers and cannot mix taxable lines',()=>{
 const input=peppolSamples()['invoice-O'];const xml=preparePeppol(input).xml
 assert.ok(!xml.includes('<cbc:CompanyID>BE'));assert.ok(xml.includes('VATEX-EU-O'))
 input.lines.push(peppolInput().lines[0]);assert.ok(preparePeppol(input).issues.some(issue=>issue.code==='mixed_outside'))
})
test('decimal arithmetic preserves stored precision and refuses negative, exponential or fractional cents',()=>{
 assert.equal(peppolDecimal('999999999.9999',4),9999999999999n)
 for(const value of ['-1','1e2','1.001','NaN',''])assert.throws(()=>peppolDecimal(value,2))
})
test('foreign recipient identifiers enforce the Peppol common format and checksum rules',()=>{
 for(const [scheme,value]of [['0088','0000000000017'],['0192','000000019'],['0184','DK00000001'],['0096','0000000001'],['0198','DK00000001'],['0208','0000000196'],['0201','abc123'],['0210','00000000001'],['0211','IT00000000018'],['0007','0000000018'],['0151','10000000000'],['9944','NL999999999B01']])assert.equal(peppolEndpointValid(scheme,value),true,scheme)
 for(const [scheme,value]of [['0088','0000000000018'],['0192','000000018'],['0184','DKabc'],['0198','00000001'],['0208','0000000197'],['0210','bad'],['0007','0000000019'],['0151','10000000001'],['9944','NLINVALID']])assert.equal(peppolEndpointValid(scheme,value),false,scheme)
})
test('recorded payments reduce the payable amount and overpayments block export',()=>{
 const input=peppolInput();input.payments=['0.10','0.20'];const xml=preparePeppol(input).xml
 assert.ok(xml.includes('<cbc:PrepaidAmount currencyID="EUR">0.30'))
 assert.ok(xml.includes('<cbc:PayableAmount currencyID="EUR">23.90'))
 input.payments=['24.21'];assert.equal(preparePeppol(input).xml,null)
})

test('structured values must not silently become invoice amounts or recorded payments',()=>{
 for(const value of [[1],[[1]],{toString(){return '1'}},true,1n])assert.throws(()=>peppolDecimal(value,2),/Invalid decimal/)
 for(const [mutate,path] of [
  [input=>{input.lines[0].quantity=[input.lines[0].quantity]},'lines.1.amount'],
  [input=>{input.lines[0].unit_price=[input.lines[0].unit_price]},'lines.1.amount'],
  [input=>{input.lines[0].vat_rate=[input.lines[0].vat_rate]},'lines.1.amount'],
  [input=>{input.document.net_amount=[input.document.net_amount]},'document.totals'],
  [input=>{input.document.tax_amount=[input.document.tax_amount]},'document.totals'],
  [input=>{input.document.gross_amount=[input.document.gross_amount]},'document.totals'],
  [input=>{input.payments=[['0.10']]},'document.totals'],
 ]){
  const input=peppolInput()
  mutate(input)
  const result=preparePeppol(input)
  assert.equal(result.xml,null,path)
  assert.ok(result.issues.some(issue=>issue.path===path&&issue.code==='invalid'),path)
 }
 assert.equal(peppolDecimal(1.25,2),125n)
 assert.equal(peppolDecimal('1.2500',2),125n)
})

test('invoice preparation keeps invalid dates, classifications and payment details actionable',()=>{
 const cases=[
  ['document.kind','unsupported',x=>{x.document.kind='purchase_invoice'}],
  ['document.document_number','required',x=>{x.document.document_number='   '}],
  ['document.issue_date','invalid',x=>{x.document.issue_date='2026-02-29'}],
  ['document.due_date','invalid',x=>{x.document.due_date='2026-10-29'}],
  ['document.buyer_reference','required',x=>{delete x.document.buyer_reference}],
  ['document.notes','invalid',x=>{x.document.notes='x'.repeat(2001)}],
  ['document.delivery_date','invalid',x=>{x.document.delivery_date='2026-01-32';x.document.delivery_country='BE'}],
  ['document.delivery_country','invalid',x=>{x.document.delivery_date='2026-10-30';x.document.delivery_country='ZZ'}],
  ['document.delivery_date','required',x=>{x.document.delivery_country='BE'}],
  ['seller.country_code','unsupported',x=>{x.seller.country_code='NL'}],
  ['seller.iban','invalid',x=>{x.seller.iban='invalid'}],
  ['seller.iban','invalid',x=>{x.seller.iban='BE69539007547034'}],
  ['seller.enterprise_number','required',x=>{x.seller.enterprise_number=''}],
  ['seller.vat_number','mismatch',x=>{x.seller.vat_number='BE0000000295'}],
  ['seller.vat_number','invalid',x=>{x.seller.vat_number='123'}],
  ['lines','required',x=>{x.lines=[]}],
  ['lines.1.description','required',x=>{x.lines[0].description=''}],
  ['lines.1.amount','invalid',x=>{x.lines[0].quantity='0'}],
  ['lines.1.amount','invalid',x=>{x.lines[0].vat_rate='100.01'}],
  ['lines.1.vat_category','invalid',x=>{x.lines[0].vat_category='Q'}],
  ['lines.1.vat_category','invalid',x=>{x.lines[0].vat_rate='0'}],
  ['lines.1.vat_exemption_reason','required',x=>{x.lines[0].vat_category='E';x.lines[0].vat_rate='0'}],
  ['lines.1.vat_exemption_reason','invalid',x=>{x.lines[0].vat_exemption_reason='Not applicable to standard rate'}],
  ['lines.1.unit_code','invalid',x=>{x.lines[0].unit_code='BAD'}],
  ['document.totals','invalid',x=>{x.lines[0].unit_price='0';Object.assign(x.document,{net_amount:'0',tax_amount:'0',gross_amount:'0'})}],
 ]
 for(const [path,code,change] of cases){
  const example=peppolInput()
  change(example)
  const {issues,xml}=preparePeppol(example)
  assert.equal(xml,null,path)
  assert.ok(issues.some(issue=>issue.path===path&&issue.code===code),path+': '+code)
 }
 const example=peppolInput()
 delete example.document.buyer_reference
 example.document.order_reference='EVENT <42>'
 example.lines[0].unit_code=null
 example.lines[0].vat_category=null
 const {issues,xml}=preparePeppol(example)
 assert.deepEqual(issues,[])
 assert.match(xml,/<cac:OrderReference><cbc:ID>EVENT &lt;42&gt;<\/cbc:ID><\/cac:OrderReference>/)
 assert.match(xml,/InvoicedQuantity unitCode="C62">2</)
})

test('Peppol reports the exact missing delivery field without blaming the one already supplied',()=>{
 const input=peppolInput()
 input.document.delivery_date='2026-10-30'
 const issues=preparePeppol(input).issues.filter(issue=>issue.path.startsWith('document.delivery_'))
 assert.deepEqual(issues,[{path:'document.delivery_country',code:'required'}])
})

test('Peppol does not duplicate invalid payment and delivery fields',()=>{
 const input=peppolSamples()['invoice-K']
 input.document.delivery_date='2026-01-32'
 input.document.delivery_country='ZZ'
 input.seller.iban='invalid'
 const result=preparePeppol(input)
 assert.equal(result.xml,null)
 for(const path of ['document.delivery_date','document.delivery_country','seller.iban'])
  assert.deepEqual(result.issues.filter(issue=>issue.path===path),[{path,code:'invalid'}])
})
