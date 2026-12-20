import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {validateProviderEventMappings,resolveProviderEvent} from '../lib/administration/provider-event-mapping.ts'
import {confirmedProviderTransactionImport,validateProviderTransactionCsv} from '../lib/administration/provider-transaction-import.ts'
import {reconcileExternalSales} from '../lib/administration/sales-channel-reconciliation.ts'
import {buildSalesReconciliationReport,salesReconciliationCsv} from '../lib/administration/sales-reconciliation-report.ts'
import {decodeProviderTransactions,eventPayRecordedCoverage} from '../lib/administration/provider-transaction-report.ts'

const eventId='123e4567-e89b-42d3-a456-426614174000'
const external='evt:cashless-2026'
const header='transaction_id,external_event_id,category,sale_reference,status,amount,currency,occurred_at\n'
const row=(id,category,ref,amount,status='paid')=>
 `${id},${external},${category},${ref},${status},${amount},EUR,2026-11-12T09:00:00+01:00\n`
const payment=(id,category,ref,cents,status='paid')=>({
 provider:'eventpay',transactionId:id,eventId,category,amountCents:cents,currency:'EUR',status,saleReference:ref
})
const stored=(id,category,ref,cents)=>({
 id:'223e4567-e89b-42d3-a456-426614174000',event_id:eventId,
 provider:'eventpay',transaction_id:id,category,sale_reference:ref,
 status:'paid',amount_cents:String(cents),currency:'EUR',occurred_at:'2026-11-12T08:00:00.000Z'
})
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')

test('EventPay event mapping stays disabled by default and cannot silently resolve unapproved mapping',()=>{
 const mapping={provider:'eventpay',eventId,externalEventId:external,enabled:false}
 assert.deepEqual(validateProviderEventMappings([mapping]).errors,[])
 assert.equal(resolveProviderEvent('eventpay',external,[mapping]),null)
 assert.equal(resolveProviderEvent('eventpay',external,[{...mapping,enabled:true}]),eventId)
 assert.equal(resolveProviderEvent('sumup',external,[{...mapping,enabled:true}]),null)
})
test('normalized EventPay statement accepts Bar, Merch, topup and refund without assigning card balances',()=>{
 const csv=header+row('BAR-1','bar','sale-1','3.50')
   +row('MERCH-1','merch','sale-2','16.75')
   +row('RELOAD-1','topups','reload-1','20.00')
   +row('BAR-REFUND','bar','sale-1','1.50','refunded')
 const parsed=validateProviderTransactionCsv(csv,eventId,external,500,'eventpay')
 assert.deepEqual(parsed.errors,[])
 assert.equal(parsed.rows.length,4)
 assert.equal(parsed.paidCents,4025)
 assert.equal(parsed.refundedCents,150)
 assert.equal(parsed.rows.find(x=>x.category==='topups')?.amountCents,2000)
})
test('wrong-provider categories cannot be imported as a misleading cashless sale or reload',()=>{
 for(const category of ['tickets','tokens']){
  assert.ok(validateProviderTransactionCsv(header+row('EV-1',category,'sale','10.00'),eventId,external,500,'eventpay').errors.length>0)
 }
 for(const category of ['bar','topups']){
  assert.ok(validateProviderTransactionCsv(header+row('EV-1',category,'sale','10.00'),eventId,external,500,'sumup').errors.length>0)
  assert.ok(validateProviderTransactionCsv(header+row('EV-1',category,'sale','10.00'),eventId,external,500,'eventix').errors.length>0)
 }
 assert.ok(validateProviderTransactionCsv(header+row('EV-1','bar','sale','10.00'),eventId,external,500,'unknown').errors.length>0)
})
test('EventPay topup liability is excluded from consumption revenue and no wallet mutation occurs',()=>{
 const rows=[
  payment('BAR-1','bar','order-1',350),
  payment('MERCH-1','merch','order-2',1675),
  payment('RELOAD-1','topups','load-1',2000),
  payment('BAR-REFUND','bar','order-1',150,'refunded'),
  payment('RELOAD-REFUND','topups','load-1',500,'refunded'),
 ]
 const r=buildSalesReconciliationReport(rows)
 assert.equal(r.totals.bar,200)
 assert.equal(r.totals.merch,1675)
 assert.equal(r.totals.topups,1500)
 assert.equal(r.events[0].netCents.topups,1500)
 assert.equal(r.totals.bar+r.totals.merch,1875)
 const csv=salesReconciliationCsv(r)
 assert.match(csv,/prepaid-liability/)
 assert.match(csv,/sale/)
 const bad=reconcileExternalSales([payment('X','tickets','sale-1',123)])
 assert.equal(bad.accepted.length,0)
 assert.equal(bad.conflicts.length,1)
})
test('duplicate, missing reference and unlinked refunds never inflate EventPay totals',()=>{
 const one=payment('BAR-1','bar','order-1',350)
 const r=reconcileExternalSales([
  one,one,payment('UNMATCHED','bar',null,250),
  payment('REF-ONLY','topups','unknown',200,'refunded'),
  payment('RELOAD-1','topups','load-1',2000)
 ])
 assert.equal(r.totals.bar,350)
 assert.equal(r.totals.topups,2000)
 assert.equal(r.duplicates.length,1)
 assert.equal(r.unmatched.length,1)
 assert.equal(r.conflicts.length,1)
})
test('database row decoder is provider-scoped and rejects topups from legacy providers',()=>{
 assert.equal(decodeProviderTransactions([stored('RELOAD-1','topups','load-1',2000)]).length,1)
 assert.throws(()=>decodeProviderTransactions([{
  ...stored('RELOAD-1','topups','load-1',2000),provider:'sumup'
 }]))
})
test('database refuses mixed-provider category records and never enables in-app payment processing',()=>{
 const migration=read('supabase/migrations/20261112062000_eventpay_readonly_statement_reconciliation.sql')
 assert.match(migration,/admin_provider_transactions_cashless_category_guard/)
 assert.match(migration,/provider='eventpay' AND category IN \('bar','merch','topups'\)/)
 assert.match(migration,/v_mapping\.provider='eventpay'/)
 assert.doesNotMatch(migration,/CREATE TABLE.*wallet|UPDATE public\.sales_transactions|SET balance=/i)
 const api=read('app/api/administration/provider-transactions/route.ts')
 const worker=read('modern/src/api/native-provider-mutations.ts')
 const importer=read('lib/administration/provider-transaction-import.ts')
 for(const route of [api,worker]){
  assert.match(route,/await confirmedProviderTransactionImport\(/)
  assert.doesNotMatch(route,/\.rpc\('upt_import_admin_provider_transactions'/)
 }
 assert.match(importer,/readProviderMappingRows\(/)
 assert.match(importer,/mapping\.id\.toLowerCase\(\)!==mappingId\|\|!mapping\.enabled/)
 assert.match(importer,/validateProviderTransactionCsv\([^\n]*mapping\.provider\)/)
 assert.match(importer,/upt_import_admin_provider_transactions/)
 for(const source of [api,worker,importer])assert.doesNotMatch(source,/wallet|topupCharge|paymentIntent/i)
 const settlement=read('modern/src/api/native-bank-settlement-writes.ts')
 assert.match(settlement,/\.in\('provider',\['eventix','sumup'\]\)/)
})

test('EventPay records transaction time and import time independently for each event',()=>{
 const otherEvent='323e4567-e89b-42d3-a456-426614174000'
 const rows=[
  {...stored('T1','topups','one',1000),occurred_at:'2026-11-12T10:00:00+01:00',imported_at:'2026-11-13T21:00:00Z'},
  {...stored('T2','merch','two',2500),occurred_at:'2026-11-12T11:00:00+01:00',imported_at:'2026-11-12T12:00:00.123456+00:00'},
  {...stored('T3','bar','three',500),event_id:otherEvent,occurred_at:'2026-11-11T22:00:00+01:00',imported_at:'2026-11-12T06:00:00Z'},
  {...stored('T4','merch','four',3500),provider:'sumup',occurred_at:'2026-12-01T22:00:00Z',imported_at:'2026-12-02T06:00:00Z'}
 ]
 assert.deepEqual(eventPayRecordedCoverage(rows),[
  {eventId,count:2,lastTransactionAt:'2026-11-12T10:00:00.000Z',lastRecordedAt:'2026-11-13T21:00:00.000Z'},
  {eventId:otherEvent,count:1,lastTransactionAt:'2026-11-11T21:00:00.000Z',lastRecordedAt:'2026-11-12T06:00:00.000Z'}
 ])
 assert.deepEqual(eventPayRecordedCoverage([]),[])
})
test('missing import metadata does not invent a recent terminal or import timestamp',()=>{
 const row=stored('T1','bar','one',200)
 const other={...row,imported_at:'2026-11-13T10:00:00Z'}
 assert.equal(eventPayRecordedCoverage([row,other])[0].lastRecordedAt,null)
 assert.throws(()=>eventPayRecordedCoverage([{...row,occurred_at:'2026-01-02'}]),/Invalid EventPay/)
 for(const path of ['app/api/administration/provider-transactions/route.ts','modern/src/api/native-administration-reports.ts']){
  assert.ok(read(path).includes('eventPayRecordedCoverage:eventPayRecordedCoverage(data)'))
 }
 const workspace=read('components/administration/provider-transaction-workspace.tsx')
 assert.match(workspace,/geen live terminalverbinding/)
 assert.match(workspace,/loading\|\|failure\|\|busy/)
 assert.match(workspace,/lastTransactionAt/)
 assert.match(workspace,/lastRecordedAt/)
})
test('a provider import must have eight distinct column names, not one quoted field with two names',()=>{
 const valid=row('PAY-1','bar','sale-1','3.50')
 const fused=header.replace('transaction_id,external_event_id','"transaction_id,external_event_id"')
 const observed=validateProviderTransactionCsv(fused+valid,eventId,external,500,'eventpay')
 assert.deepEqual(observed,{rows:[],paidCents:0,refundedCents:0,pendingCount:0,errors:[{line:1,message:'Invalid transaction header'}]})
 const quoted=header.trimEnd().split(',').map(col=>'"'+col+'"').join(',')+'\r\n'
 assert.equal(validateProviderTransactionCsv(quoted+valid,eventId,external,500,'eventpay').paidCents,350)
})
test('the maximum supported EventPay batch totals exactly and an extra transaction rejects the whole batch',()=>{
 const maximum=Array.from({length:500},(_,index)=>row('MAX-'+index,'bar','same-sale','999999999.99')).join('')
 const result=validateProviderTransactionCsv(header+maximum,eventId,external,500,'eventpay')
 assert.deepEqual(result.errors,[])
 assert.equal(result.rows.length,500)
 assert.equal(result.paidCents,49_999_999_999_500)
 const rejected=validateProviderTransactionCsv(header+maximum+row('EXTRA','bar','sale','1.00'),eventId,external,500,'eventpay')
 assert.deepEqual(rejected,{rows:[],paidCents:0,refundedCents:0,pendingCount:0,errors:[{line:1,message:'Too many transactions'}]})
 const wide=validateProviderTransactionCsv(header+'too-many'+','.repeat(32)+String.fromCharCode(10),eventId,external,500,'eventpay')
 assert.deepEqual(wide,{rows:[],paidCents:0,refundedCents:0,pendingCount:0,errors:[{line:1,message:'Too many columns'}]})
})
test('the signed import never records a transaction from a malformed header',async()=>{
 const mapping='223e4567-e89b-42d3-a456-426614174000'
 let reads=0,writes=0
 const query={
  eq(){return query},
  async maybeSingle(){reads++;return {data:{id:mapping,event_id:eventId,external_event_id:external,provider:'eventpay',enabled:true},error:null}}
 }
 const db={
  from(){return {select(){return query}}},
  rpc(){writes++;throw new Error('Malformed CSV must not be written')},
 }
 const form=new FormData()
 form.set('mappingId',mapping)
 form.set('file',new File([header.replace('transaction_id,external_event_id','"transaction_id,external_event_id"')
  +row('PAY-1','bar','sale-1','3.50')],'eventpay.csv',{type:'text/csv'}))
 const result=await confirmedProviderTransactionImport(db,new Request('http://127.0.0.1/api/import',{method:'POST',body:form}))
 assert.equal(result.status,422)
 assert.equal(result.body.error,'invalid_rows')
 assert.equal(reads,1)
 assert.equal(writes,0)
})

test('the EventPay import requires explicit lookup and write confirmations without replay',async()=>{
 const mapping='223e4567-e89b-42d3-a456-426614174000'
 const linked={id:mapping,event_id:eventId,external_event_id:external,provider:'eventpay',enabled:true}
 const receipt={inserted:1,skipped:0}
 for(const error of [undefined,false,0,'']){
  for(const stage of ['mapping','import']){
   let reads=0,writes=0
   const response=data=>error===undefined?{data}:{data,error}
   const lookup={
    eq(){return lookup},
    async maybeSingle(){reads++;return stage==='mapping'?response(linked):{data:linked,error:null}},
   }
   const db={from(){return {select:()=>lookup}},async rpc(){writes++;return response(receipt)}}
   const form=new FormData()
   form.set('mappingId',mapping)
   form.set('file',new File([header+row('CONFIRM-1','bar','sale-1','3.50')],'eventpay.csv',{type:'text/csv'}))
   const result=await confirmedProviderTransactionImport(db,new Request('http://127.0.0.1/api/import',{method:'POST',body:form}))
   assert.deepEqual(result,{status:503,body:{error:stage==='mapping'?'mapping_unavailable':'unexpected_import_result'}})
   assert.equal(reads,1)
   assert.equal(writes,stage==='mapping'?0:1)
  }
 }
})

test('EventPay import propagates cancellation to the active operation and ignores late confirmations',async()=>{
 const mapping='223e4567-e89b-42d3-a456-426614174000'
 const linked={id:mapping,event_id:eventId,external_event_id:external,provider:'eventpay',enabled:true}
 for(const stage of ['mapping','write']){
  const cancel=new AbortController(),calls=[]
  let resume,start
  const started=new Promise(resolve=>{start=resolve}), held=new Promise(resolve=>{resume=resolve})
  let lookupSignal,writeSignal
  const lookup={
   eq(){return lookup},
   retry(value){calls.push(['mappingRetry',value]);return lookup},
   abortSignal(signal){lookupSignal=signal;return lookup},
   maybeSingle(){calls.push('mapping');if(stage==='mapping'){start();return held}return Promise.resolve({data:linked,error:null})},
  }
  const operation={
   retry(value){calls.push(['writeRetry',value]);return operation},
   abortSignal(signal){writeSignal=signal;start();return held},
  }
  const db={from(){return {select:()=>lookup}},rpc(){calls.push('write');return operation}}
  const form=new FormData()
  form.set('mappingId',mapping)
  form.set('file',new File([header+row('ABORT-1','bar','sale-1','3.50')],'eventpay.csv',{type:'text/csv'}))
  const result=confirmedProviderTransactionImport(db,new Request('http://127.0.0.1/api/import',{method:'POST',body:form,signal:cancel.signal}))
  await started
  assert.equal(lookupSignal.aborted,false)
  if(stage==='write')assert.equal(writeSignal,lookupSignal)
  cancel.abort()
  assert.deepEqual(await result,{status:503,body:{error:stage==='mapping'?'mapping_unavailable':'unexpected_import_result'}})
  assert.equal(lookupSignal.aborted,true)
  resume({data:stage==='mapping'?linked:{inserted:1,skipped:0},error:null})
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(calls,stage==='mapping'?[['mappingRetry',false],'mapping']:[['mappingRetry',false],'mapping','write',['writeRetry',false]])
 }
})
