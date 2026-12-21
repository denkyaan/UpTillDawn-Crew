import test from 'node:test'
import assert from 'node:assert/strict'
import {peppolInput,peppolSamples} from '../../tests/fixtures/peppol-input.mjs'
import app from '../src/api/worker.ts'
import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'

const key=n=>'71000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor, bank, invoice, payment, settledBank, sale, refund, event, settlement, attachment]=Array.from({length:10},(_,i)=>key(i+1))
const prefix='/api/administration'
const register=prefix+'/bank-statements', settlements=prefix+'/provider-settlements'
const file=prefix+'/finance/attachments/'+attachment
const peppol=prefix+'/peppol/prepare'
const peppolInvoice={...peppolInput().document,id:invoice,counterparty_id:key(11)}
const baseLine=peppolInput().lines[0]
const cappedPayments=Array.from({length:1001},(_,i)=>({id:'capped-payment-'+(i+1),amount:'0.01'}))
const manyLines=Array.from({length:1000},(_,i)=>({...baseLine,id:'line-'+i,quantity:'1',unit_price:'1',vat_rate:'21'}))
const largeInvoice={...peppolInvoice,net_amount:'1000.00',tax_amount:'210.00',gross_amount:'1210.00'}
const peppolRows={admin_financial_documents:[peppolInvoice],admin_financial_lines:[baseLine],admin_financial_payments:[],
 admin_billing_profile:[{...peppolInput().seller,approved_by:actor,approved_at:'2028-01-01'}],
 admin_counterparties:[{...peppolInput().buyer,id:key(11)}]}
const storagePath=actor+'/fixture-invoice.pdf'
const database=new URL(MAIN_QA_DATABASE)
const env={SUPABASE_URL:database.origin,SUPABASE_ANON_KEY:'sb_publishable_route_fixture',
 UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true',UPT_MIGRATION_RUNTIME_TARGET:'main-standalone',
 UPT_MIGRATION_ALLOW_WRITES:'false'}
const epoch=()=>Math.floor(Date.now()/1000)
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const token=encode({alg:'HS256',typ:'JWT'})+'.'+encode({sub:actor,exp:epoch()+3600})+'.synthetic'
const session={access_token:token,refresh_token:'fixture-refresh',expires_at:epoch()+3600,
 user:{id:actor,app_metadata:{},user_metadata:{}}}
const cookie='sb-'+database.hostname.split('.')[0]+'-auth-token=base64-'+encode(session)
const credit=(id,n)=>({id,transaction_id:'fixture-deposit-'+n,booked_on:'2028-02-29',
 direction:'credit',currency:'EUR',amount_cents:'1875',payment_reference:'Fixture payout',
 posted_payment_id:null,ignored_at:null})
const transaction=(id,status,amount_cents)=>({id,event_id:event,provider:'sumup',transaction_id:id,
 status,amount_cents,currency:'EUR'})
const ledger={id:settlement,bank_statement_id:settledBank,provider:'sumup',event_id:event,gross_cents:1975,fee_cents:100,payout_cents:1875,note:'Fixture independently checked',approved_at:'2028-02-29T20:01:00Z'}
const originalFetch=globalThis.fetch
function readFixture(t,{grant=true,administrator=false,active=true,failure,missingCount,rows={},pageCap={},
 scan='clean',signed=true,gate}={}){
 const calls=[]
 globalThis.fetch=async (input,init)=>{
  const req=new Request(input,init)
  const url=new URL(req.url)
  assert.equal(url.origin,database.origin,'Only mocked database traffic is expected')
  assert.equal(req.headers.get('authorization'),'Bearer '+token)
  const object=url.pathname.split('/').at(-1)
  calls.push({object,url,prefer:req.headers.get('prefer')})
  const delayed=await gate?.(object,req.signal,url)
  if(delayed)return delayed
  if(failure===object)return Response.json({code:'fixture_unavailable',message:'Should not surface'},{status:400})
  if(url.pathname.startsWith('/rest/v1/rpc/')){
   assert.equal(req.method,'POST')
   if(object==='upt_current_session_context')return Response.json([{id:actor,role:administrator?'admin':'staff',
    approved:active,account_blocked:!active,is_owner:false}])
   if(object==='upt_can_manage_administration')return Response.json(grant)
   if(object==='upt_is_admin')return Response.json(administrator)
   if(object==='upt_my_portal_assignments')return Response.json(rows[object]??[])
   throw Error('Unexpected non-read RPC: '+object)
  }
  if(url.pathname.startsWith('/storage/v1/object/sign/')){
   assert.equal(req.method,'POST')
   assert.equal(url.pathname,'/storage/v1/object/sign/admin-financial-attachments/'+storagePath)
   assert.deepEqual(await req.json(),{expiresIn:60})
   return Response.json(signed?{signedURL:'/object/sign/admin-financial-attachments/'+storagePath+'?token=fixture-only'}:{})
  }
  assert.equal(req.method,'GET')
  if(object==='admin_financial_attachments'){
   assert.equal(url.searchParams.get('id'),'eq.'+attachment)
   return Response.json(rows[object]??[{storage_path:storagePath,original_name:'fixture-invoice.pdf'}])
  }
  if(object==='upload_security_scans'){
   assert.equal(url.searchParams.get('storage_path'),'eq.'+storagePath)
   return Response.json(scan===null?[]:[{status:scan}])
  }
  const sources={
   admin_bank_statement_transactions:[credit(bank,1),credit(settledBank,2)],
   admin_financial_documents:[{id:invoice,document_number:'FIX-01',status:'issued',kind:'sales_invoice',currency:'EUR'}],
   admin_financial_payment_balances:[{document_id:invoice,outstanding_amount:'23.50'}],
   admin_financial_payments:[{id:payment,document_id:invoice,amount:'1.25',paid_on:'2028-02-29',bank_reference:'OLD-1'}],
   admin_provider_transactions:[transaction(sale,'paid','2200'),transaction(refund,'refunded',225)],
   admin_provider_bank_settlements:[ledger],
   admin_provider_bank_settlement_items:[{provider_transaction_id:sale}]
  }
  assert.ok(Object.hasOwn(sources,object)||Object.hasOwn(rows,object),object)
  const data=rows[object]??sources[object]
  const offset=Number(url.searchParams.get('offset')??0)
  const limit=Number(url.searchParams.get('limit')??data.length)
  const page=data.slice(offset,offset+Math.min(limit,pageCap[object]??limit))
  const total=req.headers.get('prefer')?.includes('count=exact')?data.length:'*'
  const contentRange=page.length?`${offset}-${offset+page.length-1}/${total}`:'*/'+total
  const singleton=(req.headers.get('accept')??'').includes('application/vnd.pgrst.object')
  return Response.json(singleton?page[0]??null:page,{headers:missingCount===object?{}:{'content-range':contentRange}})
 }
 t.after(()=>{globalThis.fetch=originalFetch})
 return calls
}
const read=(path,headers={Cookie:cookie})=>app.request(new Request(MAIN_ORIGIN+path,{headers}),{},env)
async function assertFailure(response,status,error){
 assert.equal(response.status,status)
 assert.deepEqual(await response.json(),{error})
 assert.equal(response.headers.get('location'),null)
}
function privateResponse(response){
 assert.equal(response.headers.get('cache-control'),'private, no-store')
 assert.equal(response.headers.get('x-content-type-options'),'nosniff')
}
for(const [label,setup,status,count] of [
 ['blocked profile',{active:false},401,1],['missing administration grant',{grant:false},403,2],
 ['permissions service unavailable',{failure:'upt_can_manage_administration'},503,2]
]){
 test('Main finance route grants: '+label,async t=>{
  const calls=readFixture(t,setup)
  for(const path of [register,settlements,file]){
   const offset=calls.length
   await assertFailure(await read(path),status,'access_denied')
   assert.deepEqual(calls.slice(offset).map(x=>x.object),
    ['upt_current_session_context','upt_can_manage_administration'].slice(0,count))
  }
 })
}
test('Main bank register shows exact cents and known settlement without offering approval to administration staff',async t=>{
 const calls=readFixture(t)
 const response=await read(register)
 assert.equal(response.status,200)
 privateResponse(response)
 const value=await response.json()
 assert.deepEqual(value.statements.map(x=>[x.id,x.amount_cents,x.provider_settled]),[[bank,1875,false],[settledBank,1875,true]])
 assert.deepEqual(value.invoices,[{id:invoice,number:'FIX-01',kind:'sales_invoice',outstandingCents:2350}])
 assert.deepEqual(value.existingPayments,[{id:payment,documentId:invoice,documentNumber:'FIX-01',
  amountCents:125,paidOn:'2028-02-29',bankReference:'OLD-1',kind:'sales_invoice'}])
 assert.equal(value.canApprove,false)
 assert.equal(calls.find(x=>x.object==='admin_financial_payment_balances').url.searchParams.get('document_id'),'in.('+invoice+')')
})
for(const [setup,error] of [
 [{missingCount:'admin_bank_statement_transactions'},'statement_or_invoice_data_unavailable'],
 [{failure:'admin_financial_payment_balances'},'invoice_balance_data_unavailable'],
 [{rows:{admin_financial_payments:[{id:payment,document_id:invoice,amount:'1.25',paid_on:'???',bank_reference:'OLD-1'}]}},
  'invalid_bank_reconciliation_data']
]){
 test('Main bank route returns no totals on '+error,async t=>{
  readFixture(t,setup)
  const response=await read(register)
  privateResponse(response)
  await assertFailure(response,503,error)
 })
}
test('Main provider settlement excludes already settled rows and preserves a refund in integer cents',async t=>{
 const calls=readFixture(t,{administrator:true})
 const response=await read(settlements)
 privateResponse(response)
 assert.equal(response.status,200)
 const value=await response.json()
 assert.deepEqual(value.bankStatements,[{id:bank,booked_on:'2028-02-29',
  transaction_id:'fixture-deposit-1',amount_cents:1875,payment_reference:'Fixture payout'}])
 assert.deepEqual(value.transactions,[{id:refund,event_id:event,provider:'sumup',transaction_id:refund,
  status:'refunded',amount_cents:225}])
 assert.deepEqual(value.settlements,[ledger])
 assert.equal(value.canApprove,true)
 assert.equal(calls.find(x=>x.object==='admin_bank_statement_transactions').url.searchParams.get('direction'),'eq.credit')
})
for(const [setup,error] of [
 [{failure:'upt_is_admin'},'settlement_register_incomplete'],
 [{missingCount:'admin_provider_bank_settlement_items'},'settlement_register_incomplete'],
 [{rows:{admin_bank_statement_transactions:[{...credit(bank,1),direction:'debit'}]}},'invalid_settlement_register'],
 [{rows:{admin_provider_bank_settlements:[{...ledger,payout_cents:0}]}},'invalid_settlement_register'],
 [{rows:{admin_provider_transactions:[transaction(refund,'refunded','not-a-number')]}},'invalid_settlement_register']
]){
 test('Main provider settlement returns no totals on '+JSON.stringify(setup),async t=>{
  readFixture(t,setup)
  await assertFailure(await read(settlements),503,error)
 })
}
for(const [setup,status,error] of [
 [{rows:{admin_financial_attachments:[]}},404,'attachment_not_found'],
 [{failure:'upload_security_scans'},503,'scan_status_unavailable'],
 [{scan:'pending'},423,'attachment_awaiting_security_scan'],
 [{scan:'suspicious'},410,'attachment_blocked']
]){
 test('Main attachment does not request a storage link: '+error,async t=>{
  const calls=readFixture(t,setup)
  const response=await read(file)
  privateResponse(response)
  await assertFailure(response,status,error)
  assert.ok(!calls.some(x=>x.url.pathname.startsWith('/storage/')))
 })
}
test('Main attachment returns only the short-lived download for a verified clean document',async t=>{
 const calls=readFixture(t)
 const response=await read(file)
 privateResponse(response)
 assert.equal(response.status,303)
 assert.equal(response.headers.get('referrer-policy'),'no-referrer')
 const location=new URL(response.headers.get('location'))
 assert.equal(location.origin,database.origin)
 assert.equal(location.pathname,'/storage/v1/object/sign/admin-financial-attachments/'+storagePath)
 assert.equal(location.searchParams.get('token'),'fixture-only')
 assert.equal(location.searchParams.get('download'),'fixture-invoice.pdf')
 assert.equal(calls.filter(x=>x.url.pathname.startsWith('/storage/')).length,1)
 assert.equal(await response.text(),'')
})
test('Main attachment exposes no download if storage signing does not return a URL',async t=>{
 const calls=readFixture(t,{signed:false})
 const response=await read(file)
 privateResponse(response)
 await assertFailure(response,503,'attachment_download_failed')
 assert.equal(calls.filter(x=>x.url.pathname.startsWith('/storage/')).length,1)
})
test('Main prepares a private link on explicit request without redirecting the browser',async t=>{
 readFixture(t)
 const response=await read(file+'?download=prepare')
 assert.equal(response.status,200)
 privateResponse(response)
 assert.equal(response.headers.get('location'),null)
 assert.equal(response.headers.get('referrer-policy'),'no-referrer')
 const {href}=await response.json()
 const link=new URL(href)
 assert.equal(link.origin,database.origin)
 assert.equal(link.pathname,'/storage/v1/object/sign/admin-financial-attachments/'+storagePath)
 assert.equal(link.searchParams.get('token'),'fixture-only')
 assert.equal(link.searchParams.get('download'),'fixture-invoice.pdf')
})
test('Preparing an attachment with an invalid storage response returns a recoverable error, never a link',async t=>{
 const calls=readFixture(t,{signed:false})
 const response=await read(file+'?download=prepare')
 privateResponse(response)
 await assertFailure(response,503,'attachment_download_failed')
 assert.equal(calls.filter(x=>x.url.pathname.startsWith('/storage/')).length,1)
})

function downloadPeppol(documentId=invoice){
 return app.request(new Request(MAIN_ORIGIN+peppol,{method:'POST',
  headers:{Cookie:cookie,Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'},
  body:JSON.stringify({documentId})}),{},env)
}
const inspectPeppol=()=>read(peppol+'?documentId='+invoice)
for(const [label,overrides,cap,missingCount] of [
 ['payment cap truncates an otherwise ready invoice',{admin_financial_payments:cappedPayments},{admin_financial_payments:1000}],
 ['line cap hides a row that would alter the visible total',{admin_financial_documents:[largeInvoice],admin_financial_lines:[...manyLines,{...baseLine,id:'extra'}]},{admin_financial_lines:1000}],
 ['payment count is unknown',{}, {},'admin_financial_payments'],
 ['invoice line count is unknown',{}, {},'admin_financial_lines'],
 ['a partial short page omits even one payment',{admin_financial_payments:[{id:'payment-one',amount:'1.00'},{id:'payment-two',amount:'2.00'}]},{admin_financial_payments:1}],
]){
 test('Main Peppol blocks preview and XML when '+label,async t=>{
  const calls=readFixture(t,{rows:{...peppolRows,...overrides},pageCap:cap,missingCount})
  for(const response of [await inspectPeppol(),await downloadPeppol()]){
   privateResponse(response)
   await assertFailure(response,503,'unavailable')
   assert.equal(response.headers.get('content-disposition'),null)
  }
  for(const table of ['admin_financial_lines','admin_financial_payments']){
   const fetches=calls.filter(x=>x.object===table)
   assert.equal(fetches.length,2,'one bounded query per endpoint and table')
   for(const request of fetches){
    assert.equal(request.prefer,'count=exact')
    assert.equal(request.url.searchParams.get('document_id'),'eq.'+invoice)
    assert.equal(request.url.searchParams.get('limit'),'1000')
   }
  }
 })
}
for(const [label,overrides,payable] of [
 ['no payments',{},'24.20'],
 ['ordinary payments',{admin_financial_payments:[{id:'payment-one',amount:'0.10'},{id:'payment-two',amount:'0.20'}]},'23.90'],
 ['exactly one thousand payments',{admin_financial_payments:cappedPayments.slice(0,1000)},'14.20'],
 ['exactly one thousand invoice lines',{admin_financial_documents:[largeInvoice],admin_financial_lines:manyLines},'1210.00'],
]){
 test('Main Peppol keeps ready preview and exact XML with '+label,async t=>{
  readFixture(t,{rows:{...peppolRows,...overrides}})
  const preview=await inspectPeppol()
  privateResponse(preview)
  assert.equal(preview.status,200)
  assert.deepEqual(await preview.json(),{document:{id:invoice,number:peppolInvoice.document_number,kind:'sales_invoice',status:'approved'},ready:true,issues:[]})
  const response=await downloadPeppol()
  privateResponse(response)
  assert.equal(response.status,200)
  assert.equal(response.headers.get('content-type'),'application/xml; charset=utf-8')
  assert.match(response.headers.get('content-disposition'),/attachment; filename="peppol-TEST-2026-001.xml"/)
  const xml=await response.text()
  assert.ok(xml.includes('<cbc:PayableAmount currencyID="EUR">'+payable+'</cbc:PayableAmount>'))
 })
}
test('The routed Worker requires a string invoice ID and does not read financial records otherwise',async t=>{
 const calls=readFixture(t,{rows:peppolRows})
 for(const value of [[invoice],{id:invoice},null,17]){
  await assertFailure(await downloadPeppol(value),400,'invalid_document')
 }
 assert.ok(calls.length>0)
 assert.ok(calls.every(call=>!call.object.startsWith('admin_financial_')))
})
for(const [label,overrides,field] of [
 ['a structured invoice total',{admin_financial_documents:[{...peppolInvoice,gross_amount:['24.20']}]},'document.totals'],
 ['a structured line quantity',{admin_financial_lines:[{...baseLine,quantity:['2.000']}]},'lines.1.amount'],
 ['a structured recorded payment',{admin_financial_payments:[{id:payment,amount:['0.10']}]},'document.totals'],
 ['a negative quantity',{admin_financial_lines:[{...baseLine,quantity:'-1'}]},'lines.1.amount'],
 ['a zero rate without a category',{admin_financial_lines:[{...baseLine,vat_rate:'0',vat_category:null}]},'lines.1.vat_category'],
 ['an invalid posting date',{admin_financial_documents:[{...peppolInvoice,issue_date:'2027-02-29'}]},'document.issue_date'],
 ['a payment above the invoice total',{admin_financial_payments:[{id:payment,amount:'24.21'}]},'document.totals'],
 ['an unapproved billing profile',{admin_billing_profile:[peppolInput().seller]},'seller.approved'],
 ['a missing seller',{admin_billing_profile:[]},'seller.name'],
 ['a missing counterparty',{admin_counterparties:[]},'buyer.name'],
 ['a seller in an unsupported country',{admin_billing_profile:[{...peppolRows.admin_billing_profile[0],country_code:'NL'}]},'seller.country_code'],
 ['a seller without company registration',{admin_billing_profile:[{...peppolRows.admin_billing_profile[0],enterprise_number:''}]},'seller.enterprise_number'],
 ['a mismatch between the registered seller and VAT',{admin_billing_profile:[{...peppolRows.admin_billing_profile[0],vat_number:'BE0000000295'}]},'seller.vat_number'],
 ['a badly formed seller payment account',{admin_billing_profile:[{...peppolRows.admin_billing_profile[0],iban:'BE01INVALID'}]},'seller.iban'],
 ['a recipient endpoint without its scheme',{admin_counterparties:[{...peppolRows.admin_counterparties[0],peppol_endpoint:'0000000295'}]},'buyer.peppol_endpoint'],
 ...[
  ['a Belgian VAT identifier with the wrong company digits',{vat_number:'BE0000000196'},'buyer.vat_number'],
  ['an invalid EU VAT number',{country_code:'NL',vat_number:'NLinvalid'},'buyer.vat_number'],
  ['a missing recipient postcode',{postal_code:''},'buyer.postal_code'],
 ].map(([label,buyer,field])=>[label,{admin_counterparties:[{...peppolRows.admin_counterparties[0],...buyer}]},field]),

 ...[
  ['a draft invoice',{status:'draft'},'document.status'],
  ['an unsupported document type',{kind:'quote'},'document.kind'],
  ['an empty invoice number',{document_number:' '},'document.document_number'],
  ['an impossible delivery date',{delivery_date:'2027-02-29',delivery_country:'BE'},'document.delivery_date'],
  ['an unrecognized delivery country',{delivery_date:'2026-10-30',delivery_country:'ZZ'},'document.delivery_country'],
  ['a due date before issuance',{due_date:'2026-10-29'},'document.due_date'],
  ['a non-currency identifier',{currency:'ZZZ'},'document.currency'],
  ['missing invoice references',{buyer_reference:null,order_reference:null},'document.buyer_reference'],
  ['a delivery date without a country',{delivery_date:'2026-10-30',delivery_country:null},'document.delivery_country'],
  ['a delivery country without a date',{delivery_date:null,delivery_country:'BE'},'document.delivery_date'],
  ['an invalid note control character',{notes:'Fixture\u0000text'},'document.notes'],
 ].map(([label,document,field])=>[label,{admin_financial_documents:[{...peppolInvoice,...document}]},field]),
 ...[
  ['an empty description',{description:' '},'lines.1.description'],
  ['a zero quantity',{quantity:'0'},'lines.1.amount'],
  ['a VAT percentage above 100',{vat_rate:'100.01'},'lines.1.amount'],
  ['an unknown tax category',{vat_rate:'0',vat_category:'X'},'lines.1.vat_category'],
  ['a standard-tax line with a zero rate',{vat_rate:'0',vat_category:'S'},'lines.1.vat_category'],
  ['an exempt line without its reason',{vat_rate:'0',vat_category:'E'},'lines.1.vat_exemption_reason'],
  ['a standard-tax line with an exemption reason',{vat_exemption_reason:'Exempt fixture'},'lines.1.vat_exemption_reason'],
  ['a malformed tax exemption text',{vat_rate:'0',vat_category:'E',vat_exemption_reason:'Bad\u0000reference'},'lines.1.vat_exemption_reason'],
  ['an invalid unit of measure',{unit_code:'not-a-unit'},'lines.1.unit_code'],
 ].map(([label,line,field])=>[label,{admin_financial_lines:[{...baseLine,...line}]},field]),
]){
 test('Main Peppol flags '+label+' and returns no XML',async t=>{
  readFixture(t,{rows:{...peppolRows,...overrides}})
  for(const [response,status] of [[await inspectPeppol(),200],[await downloadPeppol(),422]]){
   privateResponse(response)
   assert.equal(response.status,status)
   assert.equal(response.headers.get('content-disposition'),null)
   const result=await response.json()
   assert.equal(result.ready,false)
   assert.ok(result.issues.some(issue=>issue.path===field))
  }
 })
}
for(const [sample,payable,category] of [
 ['invoice-Z','20.00','Z'],['invoice-E','20.00','E'],['invoice-AE','20.00','AE'],['invoice-K','20.00','K'],
 ['invoice-G','20.00','G'],['invoice-O','20.00','O'],['invoice-mixed-rates','34.80','S'],
 ['invoice-fractional','0.81','S'],['invoice-group-rounding','0.07','S'],['invoice-paid','0.00','S'],
]){
 test('Main Peppol prepares the exact tax category and payable amount for '+sample,async t=>{
  const sampleData=peppolSamples()[sample]
  readFixture(t,{rows:{...peppolRows,
   admin_financial_documents:[{...peppolInvoice,...sampleData.document,id:invoice,counterparty_id:key(11)}],
   admin_financial_lines:sampleData.lines,
   admin_financial_payments:(sampleData.payments??[]).map((amount,index)=>({id:'sample-payment-'+index,amount})),
   admin_counterparties:[{...sampleData.buyer,id:key(11)}],
  }})
  const response=await downloadPeppol()
  privateResponse(response)
  assert.equal(response.status,200)
  const xml=await response.text()
  assert.ok(xml.includes('<cbc:PayableAmount currencyID="EUR">'+payable+'</cbc:PayableAmount>'))
  assert.ok(xml.includes('<cac:ClassifiedTaxCategory><cbc:ID>'+category+'</cbc:ID>'))
  if(category==='O')assert.ok(!xml.includes('<cbc:CompanyID>BE'))
 })
}
test('A complete invoice with no lines remains unready and does not return XML',async t=>{
 readFixture(t,{rows:{...peppolRows,admin_financial_lines:[]}})
 const pre=await inspectPeppol()
 assert.equal(pre.status,200)
 const value=await pre.json()
 assert.equal(value.ready,false)
 assert.ok(value.issues.some(x=>x.path==='lines'))
 const download=await downloadPeppol()
 assert.equal(download.status,422)
 assert.equal(download.headers.get('content-disposition'),null)
 assert.equal((await download.json()).ready,false)
})
test('A database read error cannot be mistaken for an empty list of payments',async t=>{
 readFixture(t,{rows:peppolRows,failure:'admin_financial_payments'})
 await assertFailure(await inspectPeppol(),503,'unavailable')
 await assertFailure(await downloadPeppol(),503,'unavailable')
})

for(const [label,path,stage,method] of [
 ['bank register',register,'upt_can_manage_administration','GET'],
 ['bank review',register,'upt_can_manage_administration','PATCH'],
 ['attachment lookup',file+'?download=prepare','admin_financial_attachments','GET'],
 ['attachment scan status',file+'?download=prepare','upload_security_scans','GET']
]){
 test('Main '+label+' stops on '+(label==='bank review'?'request cancellation':'a stalled read')+' without acting on a late result',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const controller=new AbortController()
  let started,release
  const blocked=new Promise(resolve=>{started=resolve})
  let first=true
  const calls=readFixture(t,{gate:async (object,signal)=>{
   if(object!==stage||!first)return
   first=false
   return new Promise(resolve=>{release=resolve;started(signal)})
  }})
  const dispatch=()=>app.request(new Request(MAIN_ORIGIN+path,{
   method,headers:{Cookie:cookie,Origin:MAIN_ORIGIN,'Content-Type':'application/json'},
   signal:controller.signal,...(method==='PATCH'?{body:JSON.stringify({id:bank})}:{})
  }),{},{...env,UPT_MIGRATION_ALLOW_WRITES:'true'})
  const result=dispatch()
  const upstream=await blocked
  if(method==='PATCH')controller.abort()
  else t.mock.timers.tick(stage==='upt_can_manage_administration'?5_000:7_000)
  const isGrant=stage==='upt_can_manage_administration'
  await assertFailure(await result,503,isGrant?'access_denied':'attachment_download_failed')
  assert.equal(upstream.aborted,true)
  const last=calls.length
  release(Response.json(isGrant?true:stage==='upload_security_scans'?{status:'clean'}:{storage_path:storagePath,original_name:'fixture-invoice.pdf'}))
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(calls.length,last,'a discarded response must not start another read, write or signing request')
  if(method==='GET')assert.equal((await dispatch()).status,200)
 })
}

for(const [path,table,error,cancel] of [
 [register,'admin_financial_documents','statement_or_invoice_data_unavailable',false],
 [settlements,'admin_provider_transactions','settlement_register_incomplete',true]
]){
 test('Main does not continue a stopped financial page read: '+table,async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const controller=new AbortController()
  let started,release
  const blocked=new Promise(resolve=>{started=resolve})
  let first=true
  const calls=readFixture(t,{gate:async (object,signal)=>{
   if(object!==table||!first)return
   first=false
   return new Promise(resolve=>{release=resolve;started(signal)})
  }})
  const pending=app.request(new Request(MAIN_ORIGIN+path,{
   headers:{Cookie:cookie},signal:controller.signal
  }),{},env)
  const upstream=await blocked
  if(cancel)controller.abort()
  else t.mock.timers.tick(8_000)
  const response=await pending
  privateResponse(response)
  await assertFailure(response,503,error)
  assert.equal(upstream.aborted,true)
  const rows=Array.from({length:500},(_,i)=>({id:key(i+30)}))
  release(Response.json(rows,{headers:{'content-range':'0-499/501'}}))
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(calls.filter(x=>x.object===table).length,1)
  assert.equal(calls.filter(x=>x.object==='admin_financial_payment_balances').length,0)
  assert.equal((await read(path)).status,200)
 })
}

const financeExport=prefix+'/finance/export'
const financeExportRows={
 admin_financial_documents:[{id:invoice,document_number:'FIX-01',status:'issued',kind:'sales_invoice',currency:'EUR',
  gross_amount:40,due_date:'2028-03-01',issue_date:'2028-02-01',original_invoice_id:null}],
 admin_financial_payments:[{id:payment,document_id:invoice,amount:10.50}],
}
test('Main finance CSV delivers one reconciled export with complete exact counts',async t=>{
 const calls=readFixture(t,{administrator:true,rows:financeExportRows})
 const r=await read(financeExport)
 assert.equal(r.status,200)
 privateResponse(r)
 assert.equal(r.headers.get('content-disposition'),'attachment; filename="administration-finance.csv"')
 assert.match(await r.text(),/"40\.00";"10\.50";"0\.00";"29\.50"/)
 assert.deepEqual(calls.map(x=>x.object),['upt_current_session_context','admin_financial_documents','admin_financial_payments'])
})
for(const [table,stop] of [['admin_financial_documents','cancel'],['admin_financial_payments','deadline']]){
 test('Main finance CSV stops on '+stop+' during '+table+' without exporting partial rows or restarting',async t=>{
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  const abort=new AbortController()
  const calls=readFixture(t,{administrator:true,rows:financeExportRows,gate:async (object,signal)=>{
   if(object===table){started.resolve(signal);await release.promise}
  }})
  if(stop==='deadline')t.mock.timers.enable({apis:['setTimeout']})
  try{
   const pending=app.request(new Request(MAIN_ORIGIN+financeExport,{headers:{Cookie:cookie},signal:abort.signal}),{},env)
   const transport=await started.promise
   if(stop==='cancel')abort.abort()
   else t.mock.timers.tick(27_000)
   const response=await pending
   assert.equal(response.status,503)
   assert.equal(response.headers.get('cache-control'),'private, no-store')
   assert.equal(response.headers.get('content-disposition'),null)
   assert.equal(transport.aborted,true)
   release.resolve()
   await new Promise(resolve=>setImmediate(resolve))
   assert.deepEqual(calls.map(x=>x.object),['upt_current_session_context','admin_financial_documents',...(table.endsWith('payments')?[table]:[])])
  }finally{release.resolve();if(stop==='deadline')t.mock.timers.reset()}
 })
}

test('Main finance CSV preserves signed Administration delegation and denies unassigned users',async t=>{
 const assignments='upt_my_portal_assignments'
 const calls=readFixture(t,{rows:{...financeExportRows,[assignments]:[
  {portal:'administration',role:'administrative_staff',approved:true,revoked_at:null},
 ]}})
 await assertFailure(await read(financeExport,{}),401,'Unauthorized')
 assert.equal(calls.length,0)
 const r=await read(financeExport)
 assert.equal(r.status,200)
 assert.match(await r.text(),/FIX-01/)
 assert.deepEqual(calls.map(x=>x.object),['upt_current_session_context',assignments,'admin_financial_documents','admin_financial_payments'])
})
test('Main finance CSV does not query any financial rows without confirmed delegation',async t=>{
 const calls=readFixture(t,{rows:financeExportRows})
 const r=await read(financeExport)
 await assertFailure(r,403,'Forbidden')
 assert.equal(r.headers.get('content-disposition'),null)
 assert.deepEqual(calls.map(x=>x.object),['upt_current_session_context','upt_my_portal_assignments'])
})

for(const [scenario,status] of [['correct',200],['different document',503],['missing original',422],['other buyer',422],['draft original',422]]){
 test('Peppol credit note binds its exact source invoice: '+scenario,async t=>{
  const original=key(65),buyer=key(11)
  const creditNote={...peppolInvoice,kind:'credit_note',document_number:'FIX-CREDIT-01',
   due_date:null,original_invoice_id:original,counterparty_id:buyer}
  const source={...peppolInvoice,id:scenario==='different document'?key(66):original,
   status:scenario==='draft original'?'draft':'issued',
   document_number:'FIX-ORIGINAL-01',counterparty_id:scenario==='other buyer'?key(67):buyer}
  const calls=readFixture(t,{rows:{...peppolRows,admin_financial_documents:[creditNote]},gate(object,_signal,url){
   if(object==='admin_financial_documents'&&url.searchParams.get('id')==='eq.'+original){
    assert.match(url.searchParams.get('select'),/^id,kind,status/)
    return Response.json(scenario==='missing original'?[]:[source])
   }
  }})
  const result=await downloadPeppol()
  privateResponse(result)
  assert.equal(result.status,status)
  if(status===200){
   const xml=await result.text()
   assert.match(xml,/<CreditNote /)
   assert.match(xml,/<cac:InvoiceDocumentReference><cbc:ID>FIX-ORIGINAL-01<\/cbc:ID>/)
   assert.doesNotMatch(xml,/<cbc:DueDate>/)
  }else if(status===503)await assertFailure(result,503,'unavailable')
  else assert.ok((await result.json()).issues.some(issue=>issue.path==='document.original_invoice'))
  assert.deepEqual(calls.filter(call=>call.object==='admin_financial_documents').map(call=>call.url.searchParams.get('id')),['eq.'+invoice,'eq.'+original])
 })
}

test('Main finance CSV never exposes a complete-looking file when signed session retrieval is temporarily unavailable',async t=>{
 const identity='upt_current_session_context'
 let confirmed=false
 const calls=readFixture(t,{administrator:true,rows:financeExportRows,gate(object){
  if(object===identity&&!confirmed)return Response.json({code:'57014',message:'Synthetic temporary read interruption'},{status:400})
 }})
 const unavailable=await read(financeExport)
 await assertFailure(unavailable,503,'Service unavailable')
 privateResponse(unavailable)
 assert.equal(unavailable.headers.get('content-disposition'),null)
 assert.deepEqual(calls.map(x=>x.object),[identity])
 confirmed=true
 const retried=await read(financeExport)
 assert.equal(retried.status,200)
 assert.match(await retried.text(),/FIX-01/)
 assert.deepEqual(calls.map(x=>x.object),[identity,identity,'admin_financial_documents','admin_financial_payments'])
})
