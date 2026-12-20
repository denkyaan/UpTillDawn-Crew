import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {peppolInput} from './fixtures/peppol-input.mjs'
import {nativePeppolPreparation} from '../modern/src/api/native-admin-document-routes.ts'

const source=new URL('../app/api/administration/peppol/prepare/route.ts',import.meta.url).href
const loader=new URL('../lib/administration/peppol-server.ts',import.meta.url).href
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===source){
  if(id==='@/lib/administration/access')return {url:'data:text/javascript,'+
   encodeURIComponent('export const administrationAccess=async()=>globalThis.peppolRouteFixture;export const sameOrigin=request=>request.headers.get("origin")===new URL(request.url).origin'),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 }
 if(context.parentURL===loader){
  if(id==='server-only')return {url:'data:text/javascript,export%20%7B%7D',shortCircuit:true}
  if(id==='./peppol')return next(new URL('../lib/administration/peppol.ts',import.meta.url).href,context)
 }
 return next(id,context)
}})
const {GET,POST}=await import(source).finally(()=>hook.deregister())

const id='11111111-1111-4111-8111-111111111111'
const other='22222222-2222-4222-8222-222222222222'
const origin='https://fixture.invalid'
const invoice=peppolInput()
const seed={
 admin_financial_documents:[{...invoice.document,id,counterparty_id:other}],
 admin_billing_profile:[{...invoice.seller,approved_by:other,approved_at:'2026-03-16'}],
 admin_counterparties:[{...invoice.buyer,id:other}],
 admin_financial_lines:invoice.lines,
 admin_financial_payments:[],
}
async function invoke(runtime,{download=false,records={},denied,requested=id,body,headers={},broken=false,controller,hold,loadStarted,signals=[],creditSource,incomplete}={}){
 const calls=[]
 const db={from(table){
  calls.push(table)
  const data={...seed,...records}[table]
  let signal,selectedId
  const pause=()=>{if(hold?.table===table){loadStarted?.resolve();return hold.late.promise}}
  const reply=(value,isCredit=false)=>incomplete?.table===table&&Boolean(incomplete.credit)===isCredit
   ?incomplete.error===undefined?value:{...value,error:incomplete.error}
   :{...value,error:null}
  const query={select:()=>query,eq(name,value){if(name==='id')selectedId=value;return query},order:()=>query,limit:()=>query,
   retry(enabled){assert.equal(enabled,false);return query},
   abortSignal(value){signal=value;signals.push(value);return query},
   async maybeSingle(){assert.ok(signal instanceof AbortSignal);if(broken)throw Error('private fixture error');await pause();const isCredit=table==='admin_financial_documents'&&Boolean(creditSource&&selectedId===creditSource.requested);return reply({data:isCredit?creditSource.reply:data?.[0]??null},isCredit)},
   then(resolve,reject){assert.ok(signal instanceof AbortSignal);return Promise.resolve(pause()).then(()=>reply({data,count:data.length})).then(resolve,reject)}}
  return query
 }}
 globalThis.peppolRouteFixture=denied?{ok:false,status:denied}:{ok:true,db}
 const request=new Request(origin+'/api/administration/peppol/prepare?documentId='+requested,download?
  {method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},body:body??JSON.stringify({documentId:requested}),signal:controller?.signal}:{signal:controller?.signal})
 try{
  return {r:runtime==='Main'?await nativePeppolPreparation(db,request,download):await (download?POST(request):GET(request)),calls}
 }finally{delete globalThis.peppolRouteFixture}
}
for(const runtime of ['Next','Main'])test(runtime+' Peppol preparation returns the exact confirmed preview and local XML without sending an invoice',async()=>{
 const preview=await invoke(runtime)
 assert.equal(preview.r.status,200)
 assert.equal(preview.r.headers.get('cache-control'),'private, no-store')
 assert.deepEqual(await preview.r.json(),{document:{id,kind:invoice.document.kind,status:invoice.document.status,
  number:invoice.document.document_number},ready:true,issues:[]})
 const file=await invoke(runtime,{download:true})
 assert.equal(file.r.status,200)
 assert.match(file.r.headers.get('content-disposition'),/^attachment; filename="peppol-/)
 assert.match(await file.r.text(),/<cbc:PayableAmount currencyID="EUR">24\.20<\/cbc:PayableAmount>/)
})
test('Original Peppol request errors do not read dossiers or generate a file',async()=>{
 for(const [options,status,error] of [
  [{denied:403},403,'access_denied'],
  [{download:true,headers:{Origin:''}},403,'forbidden'],
  [{download:true,headers:{'Content-Type':'text/plain'}},400,'invalid_document'],
  [{download:true,body:' '.repeat(8193)},400,'invalid_document'],
  [{requested:'incomplete'},400,'invalid_document']
 ]){
  const {r,calls}=await invoke('Next',options)
  assert.equal(r.status,status)
  assert.deepEqual(await r.json(),{error})
  assert.deepEqual(calls,[])
 }
})
for(const runtime of ['Next','Main']){
 test(runtime+' refuses Peppol previews and XML for a different dossier or an unavailable read',async()=>{
  for(const download of [false,true])for(const options of [
   {records:{admin_financial_documents:[{...seed.admin_financial_documents[0],id:other}]}},
   {broken:true},
  ]){
   const {r,calls}=await invoke(runtime,{...options,download})
   assert.equal(r.status,503)
   assert.deepEqual(await r.json(),{error:'unavailable'})
   assert.equal(r.headers.get('content-disposition'),null)
   assert.deepEqual(calls,['admin_financial_documents'])
  }
 })
}

for(const runtime of ['Next','Main'])for(const stage of ['admin_financial_documents','admin_financial_lines']){
 test(runtime+' cancels the exact Peppol reads without emitting XML or starting late queries: '+stage,async()=>{
  const controller=new AbortController(),loadStarted=Promise.withResolvers(),late=Promise.withResolvers(),signals=[]
  const result=invoke(runtime,{download:true,hold:{table:stage,late},loadStarted,controller,signals})
  await loadStarted.promise
  controller.abort()
  const {r,calls}=await result
  assert.equal(r.status,503)
  assert.deepEqual(await r.json(),{error:'unavailable'})
  assert.equal(r.headers.get('content-disposition'),null)
  late.resolve()
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(calls.length,stage==='admin_financial_documents'?1:5)
  assert.ok(signals.every(signal=>signal.aborted))
  assert.equal(new Set(signals).size,1)
 })
}

for(const runtime of ['Next','Main']){
 test(runtime+' refuses an invoice identifier that is not a string',async()=>{
  for(const documentId of [[id],[[id]],{value:id},null,17]){
   const {r,calls}=await invoke(runtime,{download:true,body:JSON.stringify({documentId})})
   assert.equal(r.status,400,JSON.stringify(documentId))
   assert.equal(r.headers.get('content-disposition'),null)
   assert.deepEqual(await r.json(),{error:'invalid_document'})
   assert.deepEqual(calls,[])
  }
 })
 test(runtime+' does not download XML with an invalid stored amount or payment',async()=>{
  for(const records of [
   {admin_financial_documents:[{...seed.admin_financial_documents[0],gross_amount:[invoice.document.gross_amount]}]},
   {admin_financial_lines:[{...invoice.lines[0],unit_price:[invoice.lines[0].unit_price]}]},
   {admin_financial_payments:[{id:other,amount:['0.10']}]},
  ])for(const download of [false,true]){
   const {r}=await invoke(runtime,{records,download})
   assert.equal(r.status,download?422:200)
   assert.equal(r.headers.get('content-disposition'),null)
   const result=await r.json()
   assert.equal(result.ready,false)
   assert.ok(result.issues.some(issue=>issue.code==='invalid'))
  }
 })
}

test('both Peppol runtimes stop instead of turning malformed party fields into invoice XML',async()=>{
 for(const runtime of ['Next','Main'])for(const [table,sample] of [
  ['admin_billing_profile',{...seed.admin_billing_profile[0],name:{display:'Seller'}}],
  ['admin_counterparties',{...seed.admin_counterparties[0],street_address:['Wrong street']}],
  ['admin_counterparties',{...seed.admin_counterparties[0],postal_code:1000}],
  ['admin_counterparties',[]],
 ]){
  for(const download of [false,true]){
   const {r}=await invoke(runtime,{download,records:{[table]:[sample]}})
   assert.equal(r.status,503)
   assert.equal(r.headers.get('content-disposition'),null)
   assert.equal(r.headers.get('cache-control'),'private, no-store')
   assert.equal((await r.json()).error,'unavailable')
  }
 }
})

test('both runtimes require the referenced invoice before a credit note can yield XML',async()=>{
 const linked='33333333-3333-4333-8333-333333333333'
 const creditNote={...seed.admin_financial_documents[0],kind:'credit_note',
  document_number:'FIX-CREDIT-02',due_date:null,original_invoice_id:linked}
 const original={...seed.admin_financial_documents[0],id:linked,document_number:'FIX-INVOICE-02'}
 for(const runtime of ['Next','Main'])for(const [reply,status] of [
  [original,200],[{...original,id:other},503],[null,422],[{...original,counterparty_id:id},422],
 ]){
  const {r,calls}=await invoke(runtime,{download:true,records:{admin_financial_documents:[creditNote]},creditSource:{requested:linked,reply}})
  assert.equal(r.status,status,runtime)
  assert.equal(calls.filter(table=>table==='admin_financial_documents').length,2)
  if(status===200)assert.match(await r.text(),/<cac:InvoiceDocumentReference><cbc:ID>FIX-INVOICE-02<\/cbc:ID>/)
  else{
   assert.equal(r.headers.get('content-disposition'),null)
   const result=await r.json()
   if(status===503)assert.equal(result.error,'unavailable')
   else assert.ok(result.issues.some(issue=>issue.path==='document.original_invoice'))
  }
 }
})


for(const runtime of ['Next','Main'])test(runtime+' needs explicit successful receipts from every Peppol data source',async()=>{
 const linked='33333333-3333-4333-8333-333333333333'
 const creditNote={...seed.admin_financial_documents[0],kind:'credit_note',
  document_number:'FIX-CREDIT-03',due_date:null,original_invoice_id:linked}
 const original={...seed.admin_financial_documents[0],id:linked,document_number:'FIX-INVOICE-03'}
 const base={records:{admin_financial_documents:[creditNote]},creditSource:{requested:linked,reply:original}}
 for(const target of [
  ...Object.keys(seed).map(table=>({table})),{table:'admin_financial_documents',credit:true}
 ])for(const download of [false,true])for(const error of [undefined,false]){
  const {r,calls}=await invoke(runtime,{...base,download,incomplete:{...target,error}})
  assert.equal(r.status,503,JSON.stringify(target))
  assert.equal(r.headers.get('content-disposition'),null)
  assert.deepEqual(await r.json(),{error:'unavailable'})
  assert.equal(calls.length,target.table==='admin_financial_documents'&&!target.credit?1:6)
 }
})

test('both Peppol routes refuse a complete but unrelated customer and keep a missing customer actionable',async()=>{
 for(const runtime of ['Next','Main'])for(const [customer,code,previewCode] of [
  [{...invoice.buyer,id},503,503],[invoice.buyer,503,503],
  [{...invoice.buyer,id:42},503,503],[null,422,200],
 ]){
  const records={admin_counterparties:customer?[customer]:[]}
  for(const download of [false,true]){
   const {r}=await invoke(runtime,{download,records})
   assert.equal(r.status,download?code:previewCode)
   assert.equal(r.headers.get('content-disposition'),null)
   const result=await r.json()
   if(customer)assert.deepEqual(result,{error:'unavailable'})
   else assert.ok(result.issues.some(issue=>issue.path==='buyer.name'))
  }
 }
})

test('both Peppol routes decline malformed line and payment records without delivering XML',async()=>{
 for(const runtime of ['Next','Main'])for(const table of ['admin_financial_lines','admin_financial_payments'])
 for(const invalid of [null,undefined,4,'123',[]])for(const download of [false,true]){
  const records={[table]:[...(seed[table]??[]),invalid]}
  const {r}=await invoke(runtime,{download,records})
  assert.equal(r.status,503,JSON.stringify({runtime,table,invalid,download}))
  assert.equal(r.headers.get('cache-control'),'private, no-store')
  assert.equal(r.headers.get('content-disposition'),null)
  assert.deepEqual(await r.json(),{error:'unavailable'})
 }
 const {r}=await invoke('Main',{download:true,records:{admin_financial_payments:[{id:other,amount:'0.20'}]}})
 assert.equal(r.status,200)
 assert.match(await r.text(),/PayableAmount currencyID="EUR">24\.00</)
})

test('both Peppol routes decline repeated or unconfirmed invoice lines and payments even when the exact count matches',async()=>{
 const paid='034e7b42-2629-4ad3-b899-885535703034'
 const doubled={...seed.admin_financial_documents[0],net_amount:'40.00',tax_amount:'8.40',gross_amount:'48.40'}
 for(const runtime of ['Next','Main'])for(const download of [false,true])for(const records of [
  {admin_financial_payments:[{id:paid,amount:'0.20'},{id:paid.toUpperCase(),amount:'0.20'}]},
  {admin_financial_documents:[doubled],admin_financial_lines:[invoice.lines[0],invoice.lines[0]]},
  {admin_financial_payments:[{amount:'0.20'}]},
  {admin_financial_lines:[{...invoice.lines[0],id:' '}]},
 ]){
  const {r}=await invoke(runtime,{download,records})
  assert.equal(r.status,503,JSON.stringify({runtime,download,table:Object.keys(records).at(-1)}))
  assert.equal(r.headers.get('content-disposition'),null)
  assert.deepEqual(await r.json(),{error:'unavailable'})
 }
})

for(const runtime of ['Next','Main'])test(runtime+' returns one actionable missing delivery field and never offers XML until corrected',async()=>{
 const draft={...seed.admin_financial_documents[0],delivery_date:'2026-10-30',delivery_country:null}
 for(const download of [false,true]){
  const {r}=await invoke(runtime,{download,records:{admin_financial_documents:[draft]}})
  assert.equal(r.status,download?422:200)
  assert.equal(r.headers.get('content-disposition'),null)
  const data=await r.json()
  assert.equal(data.ready,false)
  assert.deepEqual(data.issues,[{path:'document.delivery_country',code:'required'}])
 }
 const {r}=await invoke(runtime,{download:true,records:{admin_financial_documents:[{...draft,delivery_country:'BE'}]}})
 assert.equal(r.status,200)
 assert.match(await r.text(),/<cac:Delivery>.*<cbc:IdentificationCode>BE<\/cbc:IdentificationCode>/)
})


test('Main Peppol file preparation reports an unavailable saved selection without generating or sending XML',async()=>{
 for(const options of [
  {download:true,headers:{'Content-Type':'text/plain'}},
  {download:true,body:'{'},
  {download:true,body:JSON.stringify({documentId:null})},
  {download:true,body:JSON.stringify(null)},
  {requested:'incomplete'},
 ]){
  const {r,calls}=await invoke('Main',options)
  assert.equal(r.status,400)
  assert.deepEqual(await r.json(),{error:'invalid_document'})
  assert.equal(r.headers.get('content-disposition'),null)
  assert.deepEqual(calls,[])
 }
 for(const download of [false,true]){
  const {r,calls}=await invoke('Main',{download,records:{admin_financial_documents:[]}})
  assert.equal(r.status,404)
  assert.deepEqual(await r.json(),{error:'not_found'})
  assert.deepEqual(calls,['admin_financial_documents'])
 }
})
