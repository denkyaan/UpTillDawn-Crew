import test from 'node:test'
import assert from 'node:assert/strict'
import {nativePeppolPreparation} from '../src/api/native-admin-document-routes.ts'
import {peppolInput,peppolSamples,peppolActionableIssues} from '../../tests/fixtures/peppol-input.mjs'

const source='https://fixture.invalid'
const invoice='11111111-1111-4111-8111-111111111111'
const originals='22222222-2222-4222-8222-222222222222'
const customer='33333333-3333-4333-8333-333333333333'
function fixture(input,observe=(_table,result)=>result){
 const requests=[]
 const data={
  admin_billing_profile:[{...input.seller,approved_by:input.profileApproved?'fixture':null,approved_at:'2026-03-16'}],
  admin_financial_documents:[
   {...input.document,id:invoice,counterparty_id:customer,original_invoice_id:input.original?originals:null},
   ...(input.original?[{...input.original,id:originals,counterparty_id:input.original.counterparty_id===input.counterparty_id?customer:'other'}]:[]),
  ],
  admin_counterparties:[{...input.buyer,id:customer}],
  admin_financial_lines:input.lines,
  admin_financial_payments:(input.payments??[]).map((amount,index)=>({id:'paid-'+index,amount})),
 }
 const db={from(table){
  const filters=[]
  let signal,select,count
  const q={select(fields,options){select=fields;count=options?.count;return q},
   eq(key,value){filters.push([key,value]);return q},
   order(){return q},limit(max){assert.equal(max,1000);return q},
   retry(enabled){assert.equal(enabled,false);return q},abortSignal(next){signal=next;return q},
   async maybeSingle(){
    assert.ok(signal instanceof AbortSignal)
    requests.push({table,select,filters})
    const id=filters.find(([key])=>key==='id')?.[1]
    return observe(table,{data:(id?data[table].find(row=>row.id===id):data[table][0])??null,error:null})
   },
   then(resolve,reject){
    assert.ok(signal instanceof AbortSignal)
    requests.push({table,select,filters})
    assert.equal(count,'exact')
    assert.deepEqual(filters,[['document_id',invoice]])
    return Promise.resolve().then(()=>observe(table,{data:data[table],count:data[table].length,error:null})).then(resolve,reject)
   },
  }
  return q
 }}
 return {requests,run(download){
  const request=new Request(source+'/api/administration/peppol/prepare?documentId='+invoice,download?{
   method:'POST',headers:{Origin:source,'Content-Type':'application/json'},body:JSON.stringify({documentId:invoice})
  }:undefined)
  return nativePeppolPreparation(db,request,download)
 }}
}

const payable={
 'invoice-standard':'24.20','invoice-Z':'20.00','invoice-E':'20.00','invoice-AE':'20.00',
 'invoice-K':'20.00','invoice-G':'20.00','invoice-O':'20.00','credit-standard':'24.20',
 'credit-no-due-date':'24.20','invoice-prepaid':'14.20','invoice-paid':'0.00',
 'invoice-mixed-rates':'34.80','invoice-fractional':'0.81','invoice-group-rounding':'0.07',
 'invoice-optional-registrations':'24.20','credit-prepaid-to-recipient':'20.00',
}
for(const [name,input] of Object.entries(peppolSamples()))test('Worker prepares correct local invoice or credit XML: '+name,async()=>{
 const preview=fixture(input)
 const response=await preview.run(false)
 assert.equal(response.status,200)
 assert.equal(response.headers.get('cache-control'),'private, no-store')
 assert.deepEqual(await response.json(),{document:{id:invoice,kind:input.document.kind,status:input.document.status,number:input.document.document_number},ready:true,issues:[]})
 const exportRun=fixture(input)
 const file=await exportRun.run(true)
 assert.equal(file.status,200)
 assert.equal(file.headers.get('content-disposition'),'attachment; filename="peppol-'+input.document.document_number+'.xml"')
 const xml=await file.text()
 assert.ok(xml.includes('<cbc:PayableAmount currencyID="EUR">'+payable[name]+'</cbc:PayableAmount>'))
 assert.ok(xml.includes(input.original?'<cac:BillingReference>':'<cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>'))
 if(input.original){
  assert.ok(xml.includes(input.original.document_number))
  assert.ok(exportRun.requests.some(({table,filters})=>table==='admin_financial_documents'&&filters[0][1]===originals))
 }
 if(name==='invoice-K')assert.ok(xml.includes('<cbc:ActualDeliveryDate>2026-10-29</cbc:ActualDeliveryDate>'))
 if(name==='invoice-E')assert.ok(xml.includes('<cbc:TaxExemptionReason>Example exemption for validation</cbc:TaxExemptionReason>'))
 if(name==='invoice-O')assert.ok(!xml.includes('<cbc:Percent>'))
 if(name==='invoice-prepaid')assert.ok(xml.includes('<cbc:PrepaidAmount currencyID="EUR">10.00</cbc:PrepaidAmount>'))
})

for(const [name,mutate,issue] of [
 ['missing buyer',x=>{x.buyer.name=''},['buyer.name','required']],
 ['missing reference',x=>{x.document.buyer_reference=''},['document.buyer_reference','required']],
 ['rounded monetary total',x=>{x.document.tax_amount='4.19'},['document.totals','rounding']],
 ['unconfirmed invoice',x=>{x.document.status='draft'},['document.status','approval']],
 ['unconfirmed seller',x=>{x.profileApproved=false},['seller.approved','approval']],
 ['overpaid invoice',x=>{x.payments=['24.21']},['document.totals','mismatch']],
 ['unsupported units',x=>{x.lines[0].unit_code='BAD'},['lines.1.unit_code','invalid']],
 ['unclassified zero VAT',x=>{x.lines[0].vat_rate='0';x.lines[0].vat_category=null},['lines.1.vat_category','required']],
 ['absent delivery country',x=>{x.document.delivery_date='2026-10-01'},['document.delivery_country','required']],
 ['non-XML notes',x=>{x.document.notes='a\u0001b'},['document.notes','invalid']],
]){
 test('Worker shows same actionable issue in preview and rejects XML: '+name,async()=>{
  const input=peppolInput()
  mutate(input)
  const f=fixture(input)
  const preview=await f.run(false)
  const download=await f.run(true)
  assert.equal(preview.status,200)
  assert.equal(download.status,422)
  assert.equal(download.headers.get('content-disposition'),null)
  const report=await preview.json()
  assert.deepEqual(await download.json(),report)
  assert.equal(report.ready,false)
  assert.ok(report.issues.some(entry=>entry.path===issue[0]&&entry.code===issue[1]))
 })
}

test('Worker invoice preview and export agree across all actionable local data errors',async()=>{
 for(const [path,code,mutate] of peppolActionableIssues){
  const input=peppolInput()
  mutate(input)
  const f=fixture(input)
  const preview=await f.run(false)
  const download=await f.run(true)
  assert.equal(preview.status,200,path)
  assert.equal(download.status,422,path)
  assert.equal(download.headers.get('content-disposition'),null,path)
  const report=await preview.json()
  assert.deepEqual(await download.json(),report,path)
  assert.equal(report.ready,false,path)
  assert.ok(report.issues.some(entry=>entry.path===path&&entry.code===code),path+': '+code)
 }
})

test('same-workspace invoice preview and download distinguish a deleted draft from unavailable or incomplete records',async()=>{
 for(const [table,alter,status,code] of [
  ['admin_financial_documents',()=>({data:null,error:null}),404,'not_found'],
  ['admin_financial_documents',()=>({data:null,error:{message:'Offline fixture'}}),503,'unavailable'],
  ['admin_financial_documents',()=>{throw new Error('Interrupted read fixture')},503,'unavailable'],
  ['admin_billing_profile',()=>({data:null,error:{message:'Offline fixture'}}),503,'unavailable'],
  ['admin_counterparties',()=>({data:null,error:{message:'Offline fixture'}}),503,'unavailable'],
  ['admin_financial_lines',reply=>({...reply,count:reply.count+1}),503,'unavailable'],
  ['admin_financial_payments',reply=>({...reply,count:reply.count+1}),503,'unavailable'],
 ]){
  for(const download of [false,true]){
   const f=fixture(peppolInput(),(target,reply)=>target===table?alter(reply):reply)
   const result=await f.run(download)
   assert.equal(result.status,status,table)
   assert.deepEqual(await result.json(),{error:code})
   assert.equal(result.headers.get('content-disposition'),null)
   assert.equal(result.headers.get('cache-control'),'private, no-store')
   assert.equal(result.headers.get('location'),null)
   assert.deepEqual(f.requests.find(record=>record.table==='admin_financial_documents').filters,[['id',invoice]])
   if(table==='admin_financial_documents')assert.equal(f.requests.length,1)
  }
 }
 const refreshed=await fixture(peppolInput()).run(true)
 assert.equal(refreshed.status,200)
 assert.match(await refreshed.text(),/<cbc:PayableAmount currencyID="EUR">24\.20<\/cbc:PayableAmount>/)
})

test('an unfinished same-workspace download form does not read invoices or redirect away',async()=>{
 for(const [body,contentType] of [
  [JSON.stringify({documentId:invoice}),'text/plain'],
  ['{"documentId":','application/json'],
  [JSON.stringify(null),'application/json'],
  [JSON.stringify([{documentId:invoice}]),'application/json'],
  [JSON.stringify({documentId:3}),'application/json'],
 ]){
  const request=new Request(source+'/api/administration/peppol/prepare',{
   method:'POST',headers:{Origin:source,'Content-Type':contentType},body,
  })
  const result=await nativePeppolPreparation({from(){assert.fail('Unfinished form accessed invoices')}},request,true)
  assert.equal(result.status,400)
  assert.deepEqual(await result.json(),{error:'invalid_document'})
  assert.equal(result.headers.get('location'),null)
 }
})

test('Worker Peppol preview rejects missing or conflicting document selections before opening invoices',async()=>{
 for(const query of [
  '',
  '?documentId=',
  '?documentId='+invoice+'&documentId='+originals,
  '?documentId='+invoice+'&documentId='+invoice,
 ]){
  const responses=[]
  const db={from(table){responses.push(table);throw new Error('Unconfirmed selection should not load invoices')}}
  const result=await nativePeppolPreparation(db,new Request(source+'/api/administration/peppol/prepare'+query),false)
  assert.equal(result.status,400,query)
  assert.deepEqual(await result.json(),{error:'invalid_document'},query)
  assert.deepEqual(responses,[],query)
  assert.equal(result.headers.get('location'),null)
 }
})
