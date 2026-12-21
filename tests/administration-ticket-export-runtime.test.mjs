import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {financeCsv} from '../lib/administration/finance-report.ts'
import {readSignedReport} from '../lib/administration/signed-report-read.ts'

const sources=['event-summary','export'].map(name=>new URL('../app/api/administration/ticketing/'+name+'/route.ts',import.meta.url).href)
const hook=registerHooks({resolve(id,context,next){
 if(sources.includes(context.parentURL)){
  if(id==='next/server')return next('next/server.js',context)
  if(id==='@/lib/administration/access')return {url:'data:text/javascript,'+
   encodeURIComponent('export const administrationAccess=async()=>globalThis.ticketExportFixture'),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 }
 return next(id,context)
}})
const [{GET:summary},{GET:details}]=await Promise.all(sources.map(source=>import(source))).finally(()=>hook.deregister())
const event='123e4567-e89b-42d3-a456-426614174001',other='123e4567-e89b-42d3-a456-426614174002'
const rows=[
 {event_id:other,source:'Weeztix',sale_rows:'10',quantity:'11',gross_cents:'2405'},
 {event_id:event,source:'Weeztix',sale_rows:'1',quantity:'2',gross_cents:'9007199254740991'},
 {event_id:event,source:'Kas',sale_rows:'2',quantity:'4',gross_cents:'7'}
]
async function invoke(fn,{data=rows,error=null,eventId,denied,broken=false,reply}={}){
 const calls=[]
 globalThis.ticketExportFixture=denied?{ok:false,status:denied}:{ok:true,db:{rpc(name){
  calls.push(name)
  assert.equal(name,'upt_ticket_sales_summary')
  if(broken)return Promise.reject(Error('private fixture error'))
  return Promise.resolve(reply?reply():{data,error})
 }}}
 try{
  const request=new Request('https://fixture.invalid/ticketing'+(eventId!==undefined?'?event='+encodeURIComponent(eventId):''))
  return {r:await fn(request),calls}
 }finally{delete globalThis.ticketExportFixture}
}

test('Original ticket exports withhold data on denied access, unavailable reads or invalid totals',async()=>{
 for(const route of [summary,details]){
  for(const [fixture,status,error,expectedReads] of [
   [{denied:403},403,'forbidden',0],
   [{denied:503},503,'forbidden',0],
   [{broken:true},503,'report_unavailable',1],
   [{data:null},503,'report_unavailable',1],
   [{error:{code:'offline'}},503,'report_unavailable',1],
   [{reply:()=>({data:rows})},503,'report_unavailable',1],
   [{reply:()=>({data:[]})},503,'report_unavailable',1],
   [{error:false},503,'report_unavailable',1],
   [{reply:()=>null},503,'report_unavailable',1],
   [{data:[{...rows[0],gross_cents:'-1'}]},503,'invalid_report_data',1]
  ]){
   const {r,calls}=await invoke(route,fixture)
   assert.equal(r.status,status)
   assert.deepEqual(await r.json(),{error})
   assert.equal(r.headers.get('cache-control'),'no-store')
   assert.equal(r.headers.has('content-disposition'),false)
   assert.equal(calls.length,expectedReads)
  }
 }
})
test('Original ticket summary preserves exact per-event sums above the safe Number range',async()=>{
 const {r,calls}=await invoke(summary)
 assert.equal(r.status,200)
 assert.equal(r.headers.get('content-disposition'),'attachment; filename="ticket-event-summary.csv"')
 assert.equal(r.headers.get('cache-control'),'private, no-store')
 assert.equal(r.headers.get('x-content-type-options'),'nosniff')
 assert.deepEqual(calls,['upt_ticket_sales_summary'])
 assert.equal(Buffer.from(await r.arrayBuffer()).toString(),financeCsv([
  ['event_id','source_count','sale_rows','quantity','gross_cents'],
  [event,2,3,6,'9007199254740998'],[other,1,10,11,2405]
 ]))
})
test('Original detailed ticket export only shares selected event rows and confirms genuinely empty ones',async()=>{
 for(const [eventId,selected] of [[event.toUpperCase(),rows.slice(1)],[undefined,rows],['123e4567-e89b-42d3-a456-426614174003',[]]]){
  const {r}=await invoke(details,{eventId})
  assert.equal(r.status,200)
  assert.equal(r.headers.get('content-disposition'),'attachment; filename="ticket-sales.csv"')
  assert.equal(Buffer.from(await r.arrayBuffer()).toString(),financeCsv([
   ['event_id','source','sale_rows','quantity','gross_cents'],
   ...selected.map(row=>[row.event_id,row.source,row.sale_rows,row.quantity,row.gross_cents])
  ]))
 }
 const {r}=await invoke(details,{eventId:'incomplete-selection'})
 assert.equal(r.status,400)
 assert.deepEqual(await r.json(),{error:'invalid_event'})
})
test('a ticket report deadline cancels the real query interface without a repeat read',async()=>{
 let cancel,started=0
 const result=await readSignedReport(()=>{
  started++
  const query=new Promise(()=>{})
  query.abortSignal=signal=>{cancel=signal;return query}
  return query
 },20)
 assert.equal(started,1)
 assert.equal(cancel.aborted,true)
 assert.deepEqual(result,{data:null,error:true})
})
