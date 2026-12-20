import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {invoiceCsvHeader,validateInvoiceLinesCsv} from '../../lib/administration/invoice-line-csv.ts'
import {nativeInvoiceLinesImport,nativeTicketSalesImport} from '../src/api/native-final-imports.ts'
import {MAIN_ORIGIN} from '../src/api/runtime-scope.ts'

const documentId='c3333333-1111-4111-8111-111111111111'
const requestId='c3333333-2222-4222-8222-222222222222'
const csv=invoiceCsvHeader+'\nFixture workshop hire,0.125,19.9925,21.00\n'
const request=(content=csv,name='lines.csv')=>{
 const body=new FormData()
 body.set('documentId',documentId)
 body.set('requestId',requestId)
 body.set('file',new File([content],name,{type:'text/csv'}))
 return new Request(MAIN_ORIGIN+'/api/administration/finance/invoice-lines/import',{
  method:'POST',headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin'},body,
 })
}
test('native invoice-line import passes the original request key and exact cents through a synthetic database',async()=>{
 const writes=[]
 const db={rpc:async(name,args)=>{
  writes.push([name,args])
  return {data:{documentId,inserted:writes.length===1?1:0,skipped:writes.length===1?0:1},error:null}
 }}
 for(const [inserted,skipped] of [[1,0],[0,1]]){
  const res=await nativeInvoiceLinesImport(db,request())
  assert.equal(res.status,200)
  assert.equal(res.headers.get('cache-control'),'private, no-store')
  assert.deepEqual(await res.json(),{inserted,skipped,documentId,preview:{netCents:250,taxCents:52}})
 }
 assert.equal(writes.length,2)
 assert.deepEqual(writes[0],['upt_admin_import_invoice_lines_csv',{
  p_request:requestId,p_document:documentId,p_sha256:createHash('sha256').update(csv).digest('hex'),
  p_source_name:'lines.csv',p_rows:[{description:'Fixture workshop hire',quantity:'0.125',unitPrice:'19.9925',vatRate:'21.00'}]
 }])
 assert.deepEqual(writes[1],writes[0])
})
test('native invoice-line import rejects invalid encoding, bad lines, or an oversized upload before writing',async()=>{
 const db={rpc:()=>assert.fail('never write invalid input')}
 const invalidForm=new Request(MAIN_ORIGIN+'/api/administration/finance/invoice-lines/import',{
  method:'POST',headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','Content-Type':'multipart/form-data; boundary=fake'},
  body:'malformed',
 })
 for(const [r,status,error] of [
  [request(new Uint8Array([0xc3,0x28])),422,'invalid_file_encoding'],
  [request(invoiceCsvHeader+'\nInvalid quantity,0,10,21\n'),422,'invalid_invoice_lines'],
  [request('x'.repeat(116000)),413,'invalid_or_too_large_upload'],
  [invalidForm,413,'invalid_or_too_large_upload'],
 ]){
  const res=await nativeInvoiceLinesImport(db,r)
  assert.equal(res.status,status)
  assert.equal((await res.json()).error,error)
 }
})
test('native invoice-line import distinguishes replay conflict, permission and unconfirmed responses',async()=>{
 for(const [reply,status,error] of [
  [{error:{code:'23505'}},409,'conflicting_import'],
  [{error:{code:'42501'}},403,'access_denied'],
  [{error:{code:'22023'}},422,'import_rejected'],
  [{data:{documentId,inserted:0,skipped:0}},503,'invalid_import_result'],
  [{data:{documentId:requestId,inserted:1,skipped:0}},503,'invalid_import_result'],
  [{data:{documentId,inserted:0.25,skipped:0.75}},503,'invalid_import_result'],
 ]){
  const res=await nativeInvoiceLinesImport({rpc:async()=>reply},request())
  assert.equal(res.status,status)
  assert.deepEqual(await res.json(),{error})
 }
})

test('ticket sales import applies the current mapped event and records normalized cents without contacting a provider',async()=>{
 const writes=[],matches=[],externalEventId='fixture-ticket-event'
 const mapped='external_id,external_event_id,quantity,gross_amount,currency,sold_at\nfixture-sale,'+externalEventId+',2,15.25,EUR,2026-03-17T20:00:00+01:00\n'
 const make=()=>{const body=new FormData()
  for(const [k,v] of Object.entries({eventId:documentId,source:'eventix',mappingId:requestId,externalEventId}))body.set(k,v)
  body.set('file',new File([mapped],'ticket-flow.csv',{type:'text/csv'}))
  return new Request(MAIN_ORIGIN+'/api/administration/ticketing/import',{method:'POST',headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin'},body})
 }
 const currentMapping={id:requestId,event_id:documentId,external_event_id:externalEventId,provider:'eventix',enabled:true}
 let map={data:currentMapping,error:null}
 let result={data:{id:requestId,inserted:1,skipped:0,replayed:false},error:null}
 const db={from(table){
  assert.equal(table,'admin_provider_event_mappings')
  const q={select:()=>q,eq:(key,v)=>{matches.push([key,v]);return q},retry:()=>q,abortSignal:()=>q,maybeSingle:async()=>map}
  return q
 },rpc:async(name,args)=>{writes.push([name,args]);return result}}
 const ok=await nativeTicketSalesImport(db,make())
 assert.equal(ok.status,200)
 assert.deepEqual(await ok.json(),{result:{id:requestId,inserted:1,skipped:0,replayed:false}})
 assert.deepEqual(matches,[['id',requestId],['provider','eventix'],['external_event_id',externalEventId],['event_id',documentId],['enabled',true]])
 assert.deepEqual(writes,[['upt_import_ticket_sales',{
  p_event:documentId,p_source:'eventix',p_sha256:createHash('sha256').update(mapped).digest('hex'),
  p_rows:[{externalId:'fixture-sale',eventId:documentId,quantity:2,grossCents:1525,currency:'EUR',soldAt:'2026-03-17T19:00:00.000Z'}]
 }]])
 for(const [reply,status,error] of [
  [{data:null,error:null},409,'mapping_inactive_or_mismatch'],
  [{data:null,error:{message:'unavailable'}},503,'mapping_unavailable'],
 ]){
  map=reply
  const refused=await nativeTicketSalesImport(db,make())
  assert.equal(refused.status,status)
  assert.deepEqual(await refused.json(),{error})
  assert.equal(writes.length,1)
 }
 map={data:currentMapping,error:null}
 result={error:{code:'23505'}}
 const conflict=await nativeTicketSalesImport(db,make())
 assert.equal(conflict.status,409)
 assert.deepEqual(await conflict.json(),{error:'conflicting_sale'})
})

test('ticket import cancels a stalled upload without beginning a write',async()=>{
 const controller=new AbortController()
 let pulling, cancelled=false
 const started=new Promise(resolve=>{pulling=resolve})
 const stream=new ReadableStream({pull(){pulling();return new Promise(()=>{})},cancel(){cancelled=true}},{highWaterMark:0})
 const req=new Request(MAIN_ORIGIN+'/api/administration/ticketing/import',{method:'POST',
  headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin','Content-Type':'multipart/form-data; boundary=tickets'},
  body:stream,duplex:'half',signal:controller.signal})
 const pending=nativeTicketSalesImport({rpc:()=>assert.fail('an incomplete upload must not dispatch')},req)
 await started
 controller.abort()
 const failed=await pending
 assert.equal(failed.status,503)
 assert.deepEqual(await failed.json(),{error:'import_interrupted'})
 assert.equal(cancelled,true)
})

test('ticket import sends one cancellable write and rejects a row count without an explicit success receipt',async()=>{
 const csv='external_id,event_id,quantity,gross_amount,currency,sold_at\nfixture-sale,'+documentId+',1,10.00,EUR,2026-03-17T19:00:00Z\n'
 const make=(signal)=>{const body=new FormData()
  body.set('eventId',documentId);body.set('source','manual')
  body.set('file',new File([csv],'ticket-flow.csv',{type:'text/csv'}))
  return new Request(MAIN_ORIGIN+'/api/administration/ticketing/import',{method:'POST',headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin'},body,signal})
 }
 let calls=0, signalAtDispatch, retryValue
 const receipt={id:requestId,inserted:1,skipped:0}
 let answer=()=>Promise.resolve({data:receipt})
 const db={rpc(name){
  assert.equal(name,'upt_import_ticket_sales');calls++
  const query={retry(value){retryValue=value;return query},abortSignal(value){signalAtDispatch=value;return query},
   then(resolve,reject){return answer().then(resolve,reject)}}
  return query
 }}
 const missing=await nativeTicketSalesImport(db,make())
 assert.equal(missing.status,503)
 assert.deepEqual(await missing.json(),{error:'invalid_import_result'})
 assert.equal(calls,1)
 assert.equal(retryValue,false)
 assert.ok(signalAtDispatch instanceof AbortSignal)
 const controller=new AbortController()
 let settle, dispatch
 const begun=new Promise(resolve=>{dispatch=resolve})
 answer=()=>{dispatch();return new Promise(resolve=>{settle=resolve})}
 const pending=nativeTicketSalesImport(db,make(controller.signal))
 await begun
 controller.abort()
 assert.equal((await pending).status,503)
 assert.equal(signalAtDispatch.aborted,true)
 settle({data:receipt,error:null})
 assert.equal(calls,2,'a disconnected write must not be replayed')
})

test('native invoice and ticket imports return physical syntax lines and do not write partial batches',async()=>{
 const db={rpc:async()=>assert.fail('never dispatch malformed CSV')}
 const invoice=await nativeInvoiceLinesImport(db,request(csv+'\n"wrong\nquote"x,2,20.00,21'))
 assert.equal(invoice.status,422)
 assert.deepEqual(await invoice.json(),{error:'invalid_invoice_lines',errors:[{line:5,message:'Malformed CSV'}]})
 const form=new FormData()
 form.set('eventId',documentId)
 form.set('source','manual')
 form.set('file',new File(['external_id,event_id,quantity,gross_amount,currency,sold_at\nTICKET-1,'+documentId+
  ',1,12.00,EUR,2026-03-19T15:00:00Z\n\nTIC"KET-2,'+documentId+',1,12.00,EUR,2026-03-19T15:00:00Z'],'tickets.csv',{type:'text/csv'}))
 const ticket=await nativeTicketSalesImport(db,new Request(MAIN_ORIGIN+'/api/administration/ticketing/import',{
  method:'POST',headers:{Origin:MAIN_ORIGIN,'Sec-Fetch-Site':'same-origin'},body:form
 }))
 assert.equal(ticket.status,422)
 assert.deepEqual(await ticket.json(),{error:'invalid_rows',errors:[{line:4,message:'Unexpected quote'}]})
})

test('draft invoice import rejects partial supplier sheets and identifies the original row',async()=>{
 const p=(s)=>invoiceCsvHeader+'\n'+s
 const invoiceLine='Fixture equipment,1,1.00,21\n'
 const oversizedLine='Fixture bulk rental,10001,9999999,21\n'
 const excessiveGross='Fixture bulk rental,10000,9999999,21\n'
 const f={rpc:()=>assert.fail('never record a partial supplier sheet')}
 for(const [text,expected] of [
  [p(''),[{line:1,message:'Batch must contain 1 to 100 lines'}]],
  [p(invoiceLine.repeat(101)),[{line:1,message:'Batch must contain 1 to 100 lines'}]],
  [p(invoiceLine+'Fixture missing VAT,1,5.00\n'),[{line:3,message:'Invalid column count'}]],
  [p(invoiceLine+'Fixture incompatible precision,0.0001,5.00,21\n'),[{line:3,message:'Invalid decimal precision'}]],
  [p(invoiceLine+'"Fixture unclosed title,1,5.00,21'),[{line:3,message:'Malformed CSV'}]],
  [p(oversizedLine),[{line:2,message:'Invoice total exceeds safe bounds'}]],
  [p(excessiveGross),[{line:1,message:'Invoice total exceeds safe bounds'}]],
 ]){
  const res=await nativeInvoiceLinesImport(f,request(text))
  assert.equal(res.status,422)
  assert.deepEqual(await res.json(),{error:'invalid_invoice_lines',errors:expected})
 }
 const excessiveBytes=p('é'.repeat(50_010))
 assert.deepEqual(validateInvoiceLinesCsv(excessiveBytes),{rows:[],errors:[{line:1,message:'File is too large'}],netCents:0,taxCents:0})
 const tooLarge=await nativeInvoiceLinesImport(f,request(excessiveBytes))
 assert.equal(tooLarge.status,422)
 assert.deepEqual(await tooLarge.json(),{error:'invalid_import_request'})
})

test('corrected supplier draft preserves zero prices and VAT and exact decimal quantities',async()=>{
 const text=' Description , Quantity , UNIT_PRICE , VAT_RATE \r\n"Fixture, rental",1.333,9.9999,21.00\r\nFixture free pickup,1,0,0\r\nFixture staging,0.333,0.0001,0\r\n'
 const writes=[]
 const db={rpc:async(name,args)=>{
  writes.push({name,rows:args.p_rows})
  return {data:{documentId,inserted:3,skipped:0},error:null}
 }}
 const res=await nativeInvoiceLinesImport(db,request(text,'DRAFT.CSV'))
 assert.equal(res.status,200)
 assert.deepEqual(await res.json(),{inserted:3,skipped:0,documentId,preview:{netCents:1333,taxCents:280}})
 assert.deepEqual(writes,[{name:'upt_admin_import_invoice_lines_csv',rows:[
  {description:'Fixture, rental',quantity:'1.333',unitPrice:'9.9999',vatRate:'21.00'},
  {description:'Fixture free pickup',quantity:'1',unitPrice:'0',vatRate:'0'},
  {description:'Fixture staging',quantity:'0.333',unitPrice:'0.0001',vatRate:'0'},
 ]}])
})
