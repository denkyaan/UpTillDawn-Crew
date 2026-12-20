import test from 'node:test'
import assert from 'node:assert/strict'
import {validateTicketSalesCsv} from '../lib/administration/ticket-import.ts'
import {confirmedProviderTransactionImport, validateProviderTransactionCsv} from '../lib/administration/provider-transaction-import.ts'

const event='123e4567-e89b-42d3-a456-426614174000'
const mapping='223e4567-e89b-42d3-a456-426614174000'
const external='event-1'
const ordinary='2026-12-01T10:00:00Z'
const ticketHeader='external_id,event_id,quantity,gross_amount,currency,sold_at\n'
const ticket=(id,date)=>id+','+event+',1,5,EUR,'+date+'\n'
const paymentHeader='transaction_id,external_event_id,category,sale_reference,status,amount,currency,occurred_at\n'
const payment=(id,date)=>id+','+external+',bar,,paid,5,EUR,'+date+'\n'
const invalid=['0000-12-31T23:59:59-01:00','0001-01-01T00:00:00+01:00','9999-12-31T23:30:00-01:00',
 '2026-02-29T10:00:00Z','2026-12-01T24:00:00Z','2026-12-01T12:00:00+14:01']

test('both CSV previews reject unsupported dates atomically and retain valid offset and leap-day handling',()=>{
 for(const date of invalid){
  const tickets=validateTicketSalesCsv(ticketHeader+ticket('one',ordinary)+ticket('two',date),event)
  const payments=validateProviderTransactionCsv(paymentHeader+payment('one',ordinary)+payment('two',date),event,external,500,'eventpay')
  for(const result of [tickets,payments]){
   assert.deepEqual(result.errors,[{line:3,message:'Invalid timestamp'}],date)
   assert.deepEqual(result.rows,[])
  }
  assert.equal(tickets.grossCents,0)
  assert.equal(tickets.quantity,0)
  assert.equal(payments.paidCents,0)
 }
 for(const [date,expected] of [
  ['2024-02-29T01:02:03.4+14:00','2024-02-28T11:02:03.400Z'],
  ['0001-01-01T01:00:00+01:00','0001-01-01T00:00:00.000Z'],
  ['9999-12-31T09:00:00-14:00','9999-12-31T23:00:00.000Z']
 ]){
  assert.equal(validateTicketSalesCsv(ticketHeader+ticket('one',date),event).rows[0].soldAt,expected)
  assert.equal(validateProviderTransactionCsv(paymentHeader+payment('one',date),event,external,500,'eventpay').rows[0].occurredAt,expected)
 }
})

test('signed import rejects the entire invalid CSV before any write, then accepts a corrected file',async()=>{
 const writes=[]
 const lookup={eq(){return lookup},maybeSingle:async()=>({data:{
  id:mapping,event_id:event,external_event_id:external,provider:'eventpay',enabled:true
 },error:null})}
 const db={from:()=>({select:()=>lookup}),rpc:(name,args)=>{
  writes.push({name,args})
  return Promise.resolve({data:{inserted:2,skipped:0},error:null})
 }}
 const request=date=>{
  const data=new FormData()
  data.append('mappingId',mapping)
  data.append('file',new File([paymentHeader+payment('one',ordinary)+payment('two',date)],'eventpay.csv'))
  return new Request('http://127.0.0.1/api/administration/provider-transactions',{method:'POST',body:data})
 }
 const rejected=await confirmedProviderTransactionImport(db,request(invalid[1]))
 assert.deepEqual(rejected,{status:422,body:{error:'invalid_rows',errors:[{line:3,message:'Invalid timestamp'}]}})
 assert.deepEqual(writes,[])
 const corrected=await confirmedProviderTransactionImport(db,request(ordinary))
 assert.equal(corrected.status,200)
 assert.equal(writes.length,1)
 assert.equal(writes[0].args.p_rows[1].occurredAt,'2026-12-01T10:00:00.000Z')
})

test('ticket diagnostics report physical rows when CSV contains blank lines or quoted newlines',()=>{
 const event='festival',at='2026-11-09T19:00:00Z'
 for(const nl of ['\n','\r\n','\r']){
  const input=['external_id,event_id,quantity,gross_amount,currency,sold_at','',
   'T1,'+event+',2,14.00,EUR,'+at,'','"bad'+nl+'ID",'+event+',1,6.00,EUR,'+at,
   'T2,'+event+',0,7.00,EUR,'+at].join(nl)
  const result=validateTicketSalesCsv(input,event)
  assert.deepEqual(result.errors.map(({line})=>line),[5,7])
  assert.deepEqual(result.rows,[])
  assert.equal(result.grossCents,0)
 }
})
