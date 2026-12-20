import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {registerHooks} from 'node:module'
import {invoiceCsvHeader} from '../lib/administration/invoice-line-csv.ts'
import {nativeInvoiceLinesImport,nativeTicketSalesImport} from '../modern/src/api/native-final-imports.ts'

const paths={
 invoice:'/api/administration/finance/invoice-lines/import',
 ticket:'/api/administration/ticketing/import',
}
const source=Object.fromEntries(Object.entries(paths).map(([k,p])=>[k,new URL('../app'+p+'/route.ts',import.meta.url).href]))
const slot=Symbol.for('upt.csv.receipts.fixture')
const hook=registerHooks({resolve(id,ctx,next){
 if(Object.values(source).includes(ctx.parentURL)){
  if(id==='next/server')return next('next/server.js',ctx)
  if(id==='@/lib/administration/access')return {shortCircuit:true,url:'data:text/javascript,'+
   encodeURIComponent('export const administrationAccess=()=>globalThis[Symbol.for("upt.csv.receipts.fixture")].access;export const sameOrigin=req=>req.headers.get("origin")===new URL(req.url).origin') }
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 }
 return next(id,ctx)
}})
const [invoice,ticket]=await Promise.all([import(source.invoice),import(source.ticket)]).finally(()=>hook.deregister())

const id=n=>'a4000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [documentId,requestId,eventId,importId]=[1,2,3,4].map(id)
const origin='https://office.fixture.invalid'
const csv={
 invoice:invoiceCsvHeader+'\nMock hire,0.125,19.9925,21.00\n',
 ticket:'external_id,event_id,quantity,gross_amount,currency,sold_at\nA,'+eventId+',2,15.25,EUR,2026-03-17T20:00:00+01:00\n',
}
const rows={
 invoice:[{description:'Mock hire',quantity:'0.125',unitPrice:'19.9925',vatRate:'21.00'}],
 ticket:[{externalId:'A',eventId,quantity:2,grossCents:1525,currency:'EUR',soldAt:'2026-03-17T19:00:00.000Z'}],
}
function request(kind,content=csv[kind],options={},filename=kind+'.csv'){
 const data=new FormData()
 const fields=kind==='invoice'?{documentId,requestId}:{eventId,source:'manual_csv'}
 for(const [k,v] of Object.entries({...fields,...options}))data.set(k,v)
 data.set('file',new File([content],filename,{type:'text/csv'}))
 return new Request(origin+paths[kind],{method:'POST',headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'},body:data})
}
function fixture(t,opts){
 const writes=[]
 const db={async rpc(name,args){writes.push([name,args]);return {data:opts.receipt,error:opts.error??null}}}
 globalThis[slot]={access:{ok:true,db}}
 t.after(()=>delete globalThis[slot])
 return {db,writes}
}
const expect=(f,kind)=>{
 const p_sha256=createHash('sha256').update(csv[kind]).digest('hex')
 const p_rows=rows[kind]
 return kind==='invoice'
  ?assert.deepEqual(f.writes,[['upt_admin_import_invoice_lines_csv',{p_request:requestId,p_document:documentId,p_sha256,p_source_name:'invoice.csv',p_rows}]])
  :assert.deepEqual(f.writes,[['upt_import_ticket_sales',{p_event:eventId,p_source:'manual_csv',p_sha256,p_rows}]])
}
for(const [runtime,run] of [
 ['Next',(_f,k,r)=>(k==='invoice'?invoice:ticket).POST(r)],
 ['Main Worker',(f,k,r)=>(k==='invoice'?nativeInvoiceLinesImport:nativeTicketSalesImport)(f.db,r)],
])for(const kind of ['invoice','ticket']){
 const identity=kind==='invoice'?{documentId}:{id:importId}
 test(runtime+' '+kind+' confirms complete normal or replayed receipts without a second write',async t=>{
  for(const [inserted,skipped] of [[1,0],[0,1]]){
   const data={...identity,inserted,skipped,...(kind==='ticket'?{replayed:inserted===0}:{})}
   const f=fixture(t,{receipt:data})
   const response=await run(f,kind,request(kind))
   assert.equal(response.status,200)
   assert.equal(response.headers.get('cache-control'),'private, no-store')
   assert.deepEqual(await response.json(),kind==='invoice'?
    {documentId,inserted,skipped,preview:{netCents:250,taxCents:52}}:{result:data})
   expect(f,kind)
  }
 })
 test(runtime+' '+kind+' never returns success for an unconfirmed receipt',async t=>{
  for(const receipt of [null,{inserted:1,skipped:0},{...identity,inserted:-1,skipped:2},
   {...identity,inserted:2,skipped:-1},{...identity,inserted:0,skipped:0},
   {...identity,inserted:0.5,skipped:0.5},[{...identity,inserted:1,skipped:0}]]){
   const f=fixture(t,{receipt})
   const response=await run(f,kind,request(kind))
   assert.equal(response.status,503)
   assert.deepEqual(await response.json(),{error:'invalid_import_result'})
   expect(f,kind)
  }
 })
 test(runtime+' '+kind+' distinguishes a definitive conflict from invalid rows and does not retry',async t=>{
  const conflict=fixture(t,{error:{code:'23505'}})
  const response=await run(conflict,kind,request(kind))
  assert.equal(response.status,409)
  assert.deepEqual(await response.json(),{error:kind==='invoice'?'conflicting_import':'conflicting_sale'})
  expect(conflict,kind)
  const invalid=fixture(t,{})
  const refusal=await run(invalid,kind,request(kind,'invalid CSV'))
  assert.equal(refusal.status,422)
  assert.equal((await refusal.json()).error,kind==='invoice'?'invalid_invoice_lines':'invalid_rows')
  assert.deepEqual(invalid.writes,[])
 })
}

const mappingId=id(5),otherEvent=id(6),externalEventId='fixture-provider-event'
const mapping={id:mappingId,provider:'eventix',external_event_id:externalEventId,event_id:eventId,enabled:true}
const mappedCsv='external_id,external_event_id,quantity,gross_amount,currency,sold_at\nA,'+externalEventId+',2,15.25,EUR,2026-03-17T20:00:00+01:00\n'
function mappingFixture(t,outcome){
 const f=fixture(t,{receipt:{id:importId,inserted:1,skipped:0,replayed:false}})
 const filters=[]
 f.db.from=table=>{
  assert.equal(table,'admin_provider_event_mappings')
  const query={
   select(fields){filters.push(['select',fields]);return query},
   eq(key,value){filters.push([key,value]);return query},
   retry(value){assert.equal(value,false);return query},
   abortSignal(signal){assert.ok(signal instanceof AbortSignal);return query},
   async maybeSingle(){if(outcome instanceof Error)throw outcome;return outcome},
  }
  return query
 }
 return {...f,filters}
}
for(const [runtime,run] of [
 ['Next',(_f,r)=>ticket.POST(r)],['Main Worker',(f,r)=>nativeTicketSalesImport(f.db,r)],
])test(runtime+' provider ticket import requires the exact enabled event mapping before any booking',async t=>{
 const make=(options={})=>request('ticket',mappedCsv,{source:'eventix',externalEventId,mappingId,...options})
 for(const value of [
  {...mapping,event_id:otherEvent},{...mapping,id:otherEvent},{...mapping,provider:'sumup'},
  {...mapping,external_event_id:'other-provider-event'},{...mapping,enabled:false},
  {id:mappingId},[mapping],null,
 ]){
  const f=mappingFixture(t,{data:value,error:null})
  const res=await run(f,make())
  assert.equal(res.status,409)
  assert.deepEqual(await res.json(),{error:'mapping_inactive_or_mismatch'})
  assert.deepEqual(f.writes,[])
 }
 for(const error of [{data:mapping,error:{code:'PGRST000'}},Error('provider lookup interrupted')]){
  const f=mappingFixture(t,error)
  const res=await run(f,make())
  assert.equal(res.status,503)
  assert.deepEqual(await res.json(),{error:'mapping_unavailable'})
  assert.deepEqual(f.writes,[])
 }
 const invalid=mappingFixture(t,{data:mapping,error:null})
 assert.equal((await run(invalid,make({externalEventId:''}))).status,422)
 assert.deepEqual(invalid.filters,[])
 assert.deepEqual(invalid.writes,[])
 const f=mappingFixture(t,{data:mapping,error:null})
 const res=await run(f,make())
 assert.equal(res.status,200)
 assert.deepEqual(f.filters,[
  ['select','id,provider,external_event_id,event_id,enabled'],['id',mappingId],
  ['provider','eventix'],['external_event_id',externalEventId],['event_id',eventId],['enabled',true],
 ])
 assert.deepEqual(f.writes,[['upt_import_ticket_sales',{p_event:eventId,p_source:'eventix',
  p_sha256:createHash('sha256').update(mappedCsv).digest('hex'),p_rows:rows.ticket}]])
})

test('Next ticket endpoint cancels a held multipart stream before any database dispatch',async t=>{
 const f=fixture(t,{})
 const controller=new AbortController()
 let start,cancelled=false
 const started=new Promise(resolve=>{start=resolve})
 const upload=new ReadableStream({pull(){start();return new Promise(()=>{})},cancel(){cancelled=true}},{highWaterMark:0})
 const source=new Request(origin+paths.ticket,{method:'POST',headers:{Origin:origin,'Content-Type':'multipart/form-data; boundary=tickets'},
  body:upload,duplex:'half',signal:controller.signal})
 const pending=ticket.POST(source)
 await started
 controller.abort()
 const response=await pending
 assert.equal(response.status,503)
 assert.deepEqual(await response.json(),{error:'import_interrupted'})
 assert.equal(cancelled,true)
 assert.deepEqual(f.writes,[])
})

test('Next ticket endpoint rejects oversized and malformed forms before any database dispatch',async t=>{
 const f=fixture(t,{})
 const make=(headers,body)=>new Request(origin+paths.ticket,{method:'POST',headers:{Origin:origin,...headers},body})
 const invalid=await ticket.POST(make({'Content-Type':'text/plain'},'not a form'))
 assert.equal(invalid.status,400)
 const tooLarge=await ticket.POST(make({'Content-Type':'multipart/form-data; boundary=tickets','Content-Length':'2100001'},'ignored'))
 assert.equal(tooLarge.status,413)
 assert.deepEqual(await tooLarge.json(),{error:'file_too_large'})
 assert.deepEqual(f.writes,[])
})

test('Next ticket endpoint does not confirm an incomplete database response and never retries the import',async t=>{
 const f=fixture(t,{})
 let retries,signal
 f.db.rpc=(name,args)=>{
  f.writes.push([name,args])
  const result={data:{id:importId,inserted:1,skipped:0}}
  const q={retry(value){retries=value;return q},abortSignal(value){signal=value;return q},
   then(resolve,reject){return Promise.resolve(result).then(resolve,reject)}}
  return q
 }
 const response=await ticket.POST(request('ticket'))
 assert.equal(response.status,503)
 assert.deepEqual(await response.json(),{error:'invalid_import_result'})
 expect(f,'ticket')
 assert.equal(retries,false)
 assert.ok(signal instanceof AbortSignal)
})

for(const [runtime,run] of [
 ['Next',(_f,r)=>invoice.POST(r)],
 ['Main Worker',(f,r)=>nativeInvoiceLinesImport(f.db,r)],
]){
 test(runtime+' invoice import aborts a pending upload without posting any lines',async t=>{
  const f=fixture(t,{}),stop=new AbortController()
  let started,cancelled=false
  const pulling=new Promise(resolve=>{started=resolve})
  const body=new ReadableStream({pull(){started();return new Promise(()=>{})},cancel(){cancelled=true}},{highWaterMark:0})
  const input=new Request(origin+paths.invoice,{method:'POST',
   headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','Content-Type':'multipart/form-data; boundary=invoice-fixture'},
   body,duplex:'half',signal:stop.signal})
  const pending=run(f,input)
  await pulling
  stop.abort()
  const response=await pending
  assert.equal(response.status,503)
  assert.deepEqual(await response.json(),{error:'import_interrupted'})
  assert.equal(cancelled,true)
  assert.deepEqual(f.writes,[])
 })
 test(runtime+' invoice import confirms one result at most after a lost write response',async t=>{
  const f=fixture(t,{}),stop=new AbortController()
  let dispatch,finish,signal,retries=0
  const writing=new Promise(resolve=>{dispatch=resolve})
  f.db.rpc=(name,args)=>{
   f.writes.push([name,args])
   const action=new Promise(resolve=>{finish=resolve})
   return Object.assign(action,{retry(flag){assert.equal(flag,false);retries++;return this},abortSignal(next){signal=next;dispatch();return this}})
  }
  const input=new Request(request('invoice'),{signal:stop.signal})
  const pending=run(f,input)
  await writing
  stop.abort()
  const response=await pending
  assert.equal(signal.aborted,true)
  assert.equal(response.status,503)
  assert.deepEqual(await response.json(),{error:'invalid_import_result'})
  finish({data:{documentId,inserted:1,skipped:0},error:null})
  await Promise.resolve()
  expect(f,'invoice')
  assert.equal(retries,1)
 })
 test(runtime+' invoice import distinguishes a known database rejection from an unverified result',async t=>{
  for(const [code,status,error] of [
   ['42501',403,'access_denied'],['22023',422,'import_rejected'],
   ['PGRST000',503,'invalid_import_result'],
  ]){
   const f=fixture(t,{error:{code}})
   const response=await run(f,request('invoice'))
   assert.equal(response.status,status)
   assert.deepEqual(await response.json(),{error})
   expect(f,'invoice')
  }
 })
}

for(const [runtime,run] of [
 ['Next',(_f,k,r)=>(k==='invoice'?invoice:ticket).POST(r)],
 ['Main Worker',(f,k,r)=>(k==='invoice'?nativeInvoiceLinesImport:nativeTicketSalesImport)(f.db,r)],
]){
 test(runtime+' rejects unfinished or wrong-format ticket uploads before creating sales',async t=>{
  const f=fixture(t,{})
  for(const [input,status,error] of [
   [request('ticket','',{},'export.csv'),422,'invalid_file'],
   [request('ticket',csv.ticket,{},'export.xlsx'),422,'invalid_file'],
   [request('ticket','0'.repeat(2_000_001)),413,'file_too_large'],
   [request('ticket',csv.ticket,{eventId:''}),422,'invalid_target'],
   [request('ticket',csv.ticket,{source:''}),422,'invalid_target'],
  ]){
   const response=await run(f,'ticket',input)
   assert.equal(response.status,status)
   assert.deepEqual(await response.json(),{error})
  }
  assert.deepEqual(f.writes,[])
 })
 test(runtime+' ticket import handles rejected and disconnected submissions without automatic replay',async t=>{
  for(const [mode,status] of [['reject',422],['disconnect',503]]){
   const f=fixture(t,{})
   f.db.rpc=async(name,args)=>{
    f.writes.push([name,args])
    if(mode==='disconnect')throw Error('Synthetic connection dropped')
    return {data:null,error:{code:'22023'}}
   }
   const response=await run(f,'ticket',request('ticket'))
   assert.equal(response.status,status)
   assert.deepEqual(await response.json(),{error:mode==='reject'?'import_rejected':'invalid_import_result'})
   expect(f,'ticket')
  }
 })
 test(runtime+' invoice import keeps a non-UTF-8 spreadsheet export out of the invoice ledger',async t=>{
  const f=fixture(t,{})
  // U+00E9 is encoded as the single byte E9 by Windows-1252 exports.
  const legacy=Uint8Array.from((invoiceCsvHeader+'\nCafé,1,1.00,21.00\n'),char=>char.charCodeAt(0))
  const refused=await run(f,'invoice',request('invoice',legacy))
  assert.equal(refused.status,422)
  assert.deepEqual(await refused.json(),{error:'invalid_file_encoding'})
  const wrongDocument=await run(f,'invoice',request('invoice',csv.invoice,{documentId:''}))
  assert.equal(wrongDocument.status,422)
  assert.deepEqual(await wrongDocument.json(),{error:'invalid_import_request'})
  assert.deepEqual(f.writes,[])
 })
}

for(const [runtime,run] of [
 ['Next',(_f,r)=>ticket.POST(r)],['Main Worker',(f,r)=>nativeTicketSalesImport(f.db,r)],
])test(runtime+' refuses an undecodable local ticket export before changing any external sale ID',async t=>{
 const f=fixture(t,{receipt:{id:importId,inserted:1,skipped:0,replayed:false}})
 const windows1252=Uint8Array.from(csv.ticket.replace('\nA,','\nCafé,'),char=>char.charCodeAt(0))
 const result=await run(f,request('ticket',windows1252))
 assert.deepEqual(f.writes,[])
 assert.equal(result.status,422)
 assert.deepEqual(await result.json(),{error:'invalid_file_encoding'})
})

for(const [runtime,run] of [
 ['Next',(_f,r)=>ticket.POST(r)],['Main Worker',(f,r)=>nativeTicketSalesImport(f.db,r)],
])test(runtime+' preserves UTF-8 accented ticket identities and the same replay hash after a BOM',async t=>{
 const content=csv.ticket.replace('\nA,','\nCafé,')
 const expected=createHash('sha256').update(content).digest('hex')
 for(const input of [content,'\uFEFF'+content]){
  const receipt={id:importId,inserted:1,skipped:0,replayed:false}
  const f=fixture(t,{receipt})
  const response=await run(f,request('ticket',input))
  assert.equal(response.status,200)
  assert.deepEqual(await response.json(),{result:receipt})
  assert.deepEqual(f.writes,[['upt_import_ticket_sales',{p_event:eventId,p_source:'manual_csv',
   p_sha256:expected,p_rows:[{...rows.ticket[0],externalId:'Café'}]}]])
 }
})

test('Original and Worker ticket imports classify interrupted RPC confirmations separately from confirmed rejections',async t=>{
 for(const [code,status,error] of [
  ['P0001',422,'import_rejected'],['22023',422,'import_rejected'],['23503',422,'import_rejected'],
  ['23514',422,'import_rejected'],['42501',403,'import_rejected'],['23505',409,'conflicting_sale'],
  ['57014',503,'invalid_import_result'],['08006',503,'invalid_import_result'],
  ['PGRST000',503,'invalid_import_result'],['',503,'invalid_import_result'],
 ]){
  for(const run of [(_db,r)=>ticket.POST(r),nativeTicketSalesImport]){
   const f=fixture(t,{error:{code}})
   const response=await run(f.db,request('ticket'))
   assert.equal(response.status,status,code)
   assert.deepEqual(await response.json(),{error})
   expect(f,'ticket')
  }
 }
})
