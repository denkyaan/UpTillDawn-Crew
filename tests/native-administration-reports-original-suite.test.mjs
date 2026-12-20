import test from 'node:test'
import assert from 'node:assert/strict'
import {administrationCsvResponse} from '../modern/src/api/native-administration-exports.ts'

const key=n=>'d8100000-0000-4000-8000-'+String(n).padStart(12,'0')
const [event,other,missing]=[1,2,3].map(key)
const ok=data=>({data,error:null})
const names={finance:'upt_administration_finance_summary',tickets:'upt_ticket_sales_summary','ticket-sales':'upt_ticket_sales_summary',payroll:'upt_administration_payroll_rows'}
const ticket={event_id:event,source:'Hall; "Desk A"',sale_rows:'21',quantity:'32',gross_cents:'9007199254740991'}
const table=[{...ticket,event_id:other,source:'Walk-up',sale_rows:'1',quantity:'2',gross_cents:'101'},ticket,
 {...ticket,source:'Voorverkoop',sale_rows:'2',quantity:'5',gross_cents:'19'}]
const summary={unpaid:'17',partial:'3',settled:'31',overpaid:'0'}

function fixture(kind,{grant=ok(true),report=ok(kind==='finance'?summary:table)}={}){
 const calls=[]
 const backend={rpc(name,args){
  calls.push([name,args])
  const isGrant=name==='upt_can_manage_administration'
  assert.ok(isGrant||name===names[kind])
  return {
   retry(value){assert.equal(value,false);return this},
   async abortSignal(signal){
    assert.equal(signal.aborted,false)
    const result=isGrant?grant:report
    return typeof result==='function'?result(signal):result
   },
  }
 }}
 return {calls,backend}
}
async function request(kind,params={},eventFilter=null,signal){
 const f=fixture(kind,params)
 const result=await administrationCsvResponse(f.backend,kind,eventFilter,signal)
 return {f,result}
}
async function refused(result,status,message){
 assert.equal(result.status,status)
 assert.equal(result.headers.get('content-disposition'),null)
 assert.equal(result.headers.get('cache-control'),'no-store')
 assert.deepEqual(await result.json(),{error:message})
}
async function download(result,name){
 assert.equal(result.status,200)
 assert.match(result.headers.get('content-type'),/^text\/csv/)
 assert.equal(result.headers.get('content-disposition'),`attachment; filename="${name}"`)
 assert.equal(result.headers.get('cache-control'),'private, no-store')
 return result.text()
}

test('Original native Administration CSV keeps financial status order, exact ticket cents and the selected event scope',async()=>{
 const finance=await request('finance')
 assert.equal(await download(finance.result,'invoice-reconciliation-summary.csv'),
  '"status";"invoice_count"\r\n"unpaid";"17"\r\n"partial";"3"\r\n"settled";"31"\r\n"overpaid";"0"\r\n')
 const grouped=await request('tickets')
 assert.equal(await download(grouped.result,'ticket-event-summary.csv'),
  '"event_id";"source_count";"sale_rows";"quantity";"gross_cents"\r\n'+
  `"${event}";"2";"23";"37";"9007199254741010"\r\n"${other}";"1";"1";"2";"101"\r\n`)
 for(const [filter,wanted] of [[event,2],[event.toUpperCase(),2],[other,1],[missing,0],[null,3]]){
  const {result,f}=await request('ticket-sales',{},filter)
  const csv=await download(result,'ticket-sales.csv')
  const rows=csv.trimEnd().split('\r\n')
  assert.equal(rows.length,wanted+1)
  assert.equal(rows[0],'"event_id";"source";"sale_rows";"quantity";"gross_cents"')
  if(filter)assert.ok(rows.slice(1).every(row=>row.startsWith(`"${filter.toLowerCase()}";`)),filter)
  if([event,event.toUpperCase(),null].includes(filter))assert.ok(csv.includes('"Hall; ""Desk A""";"21";"32";"9007199254740991"'))
  assert.deepEqual(f.calls,[['upt_can_manage_administration',undefined],[names['ticket-sales'],undefined]])
 }
})

test('Original native Administration leaves an unavailable, incomplete or repeated finance/ticket snapshot undownloadable',async()=>{
 for(const [kind,report,status,message,filter] of [
  ['finance',ok({...summary,unpaid:undefined}),503,'invalid_report_data'],
  ['finance',ok({...summary,settled:-1}),503,'invalid_report_data'],
  ['finance',ok({...summary,overpaid:'9007199254740992'}),503,'invalid_report_data'],
  ['finance',{data:summary,error:{code:'PGRST000'}},503,'report_unavailable'],
  ['ticket-sales',ok({rows:table}),503,'report_unavailable'],
  ['ticket-sales',ok([...table,ticket]),503,'invalid_report_data'],
  ['tickets',ok([{...ticket,quantity:'2.5'}]),503,'invalid_report_data'],
  ['tickets',ok([{...ticket,gross_cents:'9007199254740992'}]),503,'invalid_report_data'],
  ['tickets',ok([{...ticket,sale_rows:4}]),503,'invalid_report_data'],
  ['tickets',ok([{...ticket,source:''}]),503,'invalid_report_data'],
  ['ticket-sales',ok(table),400,'invalid_event','event not yet selected'],
  ['ticket-sales',{data:null,error:{code:'PGRST001'}},503,'report_unavailable','event not yet selected'],
  ['payroll',ok(null),413,'export_too_large',event],
  ['payroll',ok([]),422,'no_approved_timesheets',event],
 ]){
  const {result,f}=await request(kind,{report},filter)
  await refused(result,status,message)
  assert.deepEqual(f.calls,[['upt_can_manage_administration',undefined],[names[kind],kind==='payroll'?{p_event:event}:undefined]])
 }
})

test('Original native report never starts on unconfirmed Administration access and closes a late read without sending a download',async()=>{
 for(const kind of ['finance','tickets','ticket-sales','payroll']){
  for(const [grant,status] of [[ok(false),403],[{data:true,error:{code:'PGRST000'}},503]]){
   const {result,f}=await request(kind,{grant},event)
   await refused(result,status,kind==='payroll'?'access_denied':'forbidden')
   assert.deepEqual(f.calls,[['upt_can_manage_administration',undefined]])
  }
 }
 for(const kind of ['finance','tickets']){
  const view=new AbortController(),started=Promise.withResolvers(),pending=Promise.withResolvers()
  const f=fixture(kind,{report:signal=>{started.resolve(signal);return pending.promise}})
  const response=administrationCsvResponse(f.backend,kind,null,view.signal)
  const active=await started.promise
  view.abort()
  try{
   await refused(await response,503,'report_unavailable')
   assert.equal(active.aborted,true)
  }finally{pending.resolve(ok(kind==='finance'?summary:table))}
  await new Promise(setImmediate)
  assert.deepEqual(f.calls,[['upt_can_manage_administration',undefined],[names[kind],undefined]])
 }
})
