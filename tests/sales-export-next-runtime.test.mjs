import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {registerHooks} from 'node:module'
import {existsSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import ExcelJS from 'exceljs'
import {nativeSalesXlsx} from '../modern/src/api/native-original-xlsx-exports.ts'

const digest=rows=>createHash('sha256').update(rows.map(row=>{
 const extra=(row.requestedAt.match(/\.\d{3}(\d{0,3})/)?.[1]??'').padEnd(3,'0')
 return [row.caseId,row.receiptId,row.workplaceId,row.station,row.reason,
  BigInt(Date.parse(row.requestedAt))*1000n+BigInt(extra)].join(':')
}).join(',')).digest('hex')

const event='11111111-1111-4111-8111-111111111111'
const time='2026-12-05T23:30:00Z'
const request=new Request('https://crew.uptilldawn.workers.dev/api/uptilldawn/sales-export?event='+event)
const total=(receiptCount,originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits)=>
 ({receiptCount,originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits})
const desks=['11111111-1111-4111-8111-111111111112','11111111-1111-4111-8111-111111111113','11111111-1111-4111-8111-111111111114']
const bookedWorkplaces=[
 {workplaceId:desks[0],station:'tokens',...total(1,1000,1000,10,0)},
 {workplaceId:desks[1],station:'bar',...total(1,0,0,0,8)},
 {workplaceId:desks[2],station:'merch',...total(2,3473,3475,0,0)},
]
const paperReport={status:'confirmed',report:{source:'own-register-receipts',scope:'event',eventId:event,
 workplaceId:null,workSessionId:null,bookedWorkplaces,...total(4,4473,4475,10,8),outstandingHalfUnits:2,stations:{
  tokens:total(1,1000,1000,10,0),bar:total(1,0,0,0,8),merch:total(2,3473,3475,0,0)
 }}}
const rows=Array.from({length:1001},(_,i)=>({id:String(i),event_id:event,created_at:time,product_name:'Token '+i,workplace_id:'post',sale_category:'token',transaction_type:i===1000?'refund':'sale',quantity:1,unit_price_cents:200,total_cents:200,payment_method:'cash',notes:null,seller_id:null}))

test('Next XLSX includes same-time rows beyond the API cap, including a refund, or declines to export',async()=>{
 const source=pathToFileURL(resolve(process.env.UPT_TEST_SALES_ROUTE??'app/api/uptilldawn/sales-export/route.ts'))
 const libRoot=new URL('../lib/',import.meta.url).href
 const hooks=registerHooks({resolve(id,context,next){
  const parent=context.parentURL??''
  if(parent===source.href||parent.startsWith(libRoot)){
   if(id==='@/lib/supabase/crew-server')return {
    url:'data:text/javascript,export const createClient=async()=>globalThis.__salesExportDb',shortCircuit:true,
   }
   if(id==='next/server')return next('next/server.js',context)
   if(id.startsWith('@/lib/'))return next(new URL(id.slice(6)+'.ts',libRoot).href,context)
   if(id.startsWith('.')&&!/\.[a-z]+$/i.test(id)){
    const candidate=new URL(id+'.ts',parent)
    if(existsSync(candidate))return next(candidate.href,context)
   }
  }
  return next(id,context)
 }})
 const {GET}=await import(source.href).finally(()=>hooks.deregister())
 const calls=[],transactionPages=[]
 const withSignal=target=>Object.assign(target,{
  retry(value){assert.equal(value,false);return this},
  abortSignal(signal){assert.ok(signal instanceof AbortSignal);return this},
 })
 const reconciliationRows=[rows[0],rows[1],rows.at(-1)]
 let activeRows=rows
 let personnelCalls=0,outage=false,approved=true,own=paperReport,patch=null,openingCash=500,reviewPage=null,failedSource=null
 let sellerReply={data:[{id:event,full_name:'Verkoper A'}],error:null}
 globalThis.__salesExportDb={
  auth:{getUser:async()=>({data:{user:{id:event}}})},
  rpc(name,args){
   if(name==='upt_admin_personnel_details_v2'){
    personnelCalls++
    return {select(columns){
     assert.equal(columns,'id,full_name');return {in(column,ids){
      assert.equal(column,'id');assert.deepEqual(ids,[event]);return withSignal(Promise.resolve(sellerReply))
     }}
    }}
   }
   if(name==='upt_own_register_admin_review_page')return {retry(value){assert.equal(value,false);return this},abortSignal(signal){
    assert.ok(signal instanceof AbortSignal)
    assert.deepEqual(args,{p_event:event,p_after_case:reviewPage.afterCase})
    return Promise.resolve({data:reviewPage,error:null})
   }}
   return withSignal((async()=>{
   if(name==='upt_own_register_admin_report'){
    assert.deepEqual(args,{p_event:event})
    return own===null?{data:null,error:{code:'timeout'}}:{data:own,error:null}
   }
   return {error:null,data:approved}
  })())},
  from(table){
   calls.push(table)
   const values=table==='sales_transactions'?activeRows:table==='events'?[{id:event,name:'Event',start_at:time,end_at:time}]:table==='sales_registers'&&openingCash!==null?[{event_id:event,workplace_id:'post',opening_cash_cents:openingCash}]:[]
   const ordering=[]
   const query=withSignal({
    eq(key,value){assert.equal(value,event);assert.equal(key,table==='events'?'id':'event_id');return query},
    order(key){ordering.push(key);return query},
    single:async()=>({data:values[0],error:null}),
    range:async(from,to)=>{
     assert.deepEqual(ordering,table==='sales_transactions'?['created_at','id']:table==='sales_registers'?['workplace_id']:['id'])
     const failure=failedSource
     if(failure&&table==='sales_registers'){failure.started.resolve();await failure.hold.promise}
     if(failure&&table==='sales_transactions'){await failure.started.promise;return {data:null,error:{code:'timeout'},count:null}}
     if(table==='sales_transactions')transactionPages.push([from,to])
     return outage&&table==='sales_transactions'&&from===1000
      ?{data:null,error:{code:'timeout'},count:null}
      :{data:values.slice(from,to+1).map(row=>table==='sales_transactions'&&patch&&row.id==='1000'?{...row,...patch}:row),count:values.length,error:null}
    },
    then(resolve){resolve({data:values.slice(0,1000),error:null})},
   })
   query.abortSignal=signal=>{assert.ok(signal instanceof AbortSignal);if(table==='sales_registers'&&failedSource)failedSource.signal=signal;return query}
   return {select:()=>query}
  },
 }
 try{
  const result=await GET(request)
  assert.equal(result.status,200)
  assert.deepEqual(transactionPages,[[0,499],[500,999],[1000,1499]])
  assert.equal(personnelCalls,0,'an event without sellers must not read the personnel details')
  const workbook=new ExcelJS.Workbook()
  await workbook.xlsx.load(Buffer.from(await result.arrayBuffer()))
  const txSheet=workbook.getWorksheet('Transacties')
  assert.equal(txSheet.rowCount,1002)
  assert.equal(txSheet.getCell('A1').value,'Datum/tijd (Brussel)')
  assert.equal(txSheet.getCell('A2').value.toISOString(),'2026-12-06T00:30:00.000Z')
  assert.equal(txSheet.getCell('M1002').value,'2026-12-05T23:30:00.000Z')
  assert.equal(workbook.getWorksheet('Samenvatting').getCell('A2').value,'Start (Brussel)')
  assert.equal(workbook.getWorksheet('Samenvatting').getCell('B2').value.toISOString(),'2026-12-06T00:30:00.000Z')
  assert.equal(workbook.getWorksheet('Transacties').getCell('D1002').value,'Token 1000')
  assert.equal(workbook.getWorksheet('Samenvatting').getCell('B5').value,1998)
  assert.equal(workbook.getWorksheet('Samenvatting').getCell('D12').value,2003)
  const refundSummary=workbook.getWorksheet('Samenvatting')
  assert.deepEqual([14,15,16].map(row=>refundSummary.getRow(row).values.slice(1)),[
   ['Bruto verkoop vóór terugbetalingen',2000],['Terugbetaald via cash',2],['Terugbetaald via kaart',0],
  ])
  // Subsequent scenarios test reconciliation independently of the page
  // boundary. Keep a sale, the same refund and its exact ID while avoiding
  // serializing/deserializing thousands of unrelated spreadsheet cells each time.
  activeRows=reconciliationRows
  for(const [opening,expected] of [[null,'Niet bevestigd'],[0,2]]){
   openingCash=opening
   const response=await GET(request)
   assert.equal(response.status,200)
   const result=new ExcelJS.Workbook()
   await result.xlsx.load(Buffer.from(await response.arrayBuffer()))
   const closeout=result.getWorksheet('Samenvatting')
   assert.equal(closeout.getCell('B12').value,opening===null?'Niet ingesteld':opening)
   assert.equal(closeout.getCell('C12').value,2)
   assert.equal(closeout.getCell('D12').value,expected)
  }
  openingCash=500
  activeRows=rows
  patch={seller_id:event}
  const scopedResponse=await GET(request)
  assert.equal(scopedResponse.status,200)
  const scopedWorkbook=new ExcelJS.Workbook()
  await scopedWorkbook.xlsx.load(Buffer.from(await scopedResponse.arrayBuffer()))
  assert.equal(scopedWorkbook.getWorksheet('Transacties').getCell('K1002').value,'Verkoper A')
  assert.equal(personnelCalls,1)
  // The download is a full event snapshot, not an approximation reconstructed
  // from only the rows containing a known name or a cash sale.
  activeRows=[rows[1000]]
  patch={seller_id:event,sale_category:'merch',payment_method:'card',product_name:'+ Crew refreshment'}
  sellerReply={data:[{id:event,full_name:null}],error:null}
  const discreet=await GET(request)
  assert.equal(discreet.status,200)
  const discreetWorkbook=new ExcelJS.Workbook()
  await discreetWorkbook.xlsx.load(Buffer.from(await discreet.arrayBuffer()))
  const discreetRows=discreetWorkbook.getWorksheet('Transacties')
  assert.deepEqual(['C2','D2','E2','F2','I2','J2','K2'].map(cell=>discreetRows.getCell(cell).value),
   ['Werkplek',"'+ Crew refreshment",'Merch','Refund',-2,'Kaart','Personeelslid'])
  assert.notEqual(discreetRows.getCell('D2').type,ExcelJS.ValueType.Formula)
  for(const unavailable of [
   {data:null,error:{code:'timeout'}},
   {data:[{id:desks[0],full_name:'Other fixture seller'}],error:null},
   {data:[{id:event,full_name:'Fixture A'},{id:event,full_name:'Fixture B'}],error:null},
  ]){
   sellerReply=unavailable
   const response=await GET(request)
   assert.equal(response.status,503)
   assert.equal(response.headers.get('content-disposition'),null)
  }
  sellerReply={data:[{id:event,full_name:'Verkoper A'}],error:null}
  patch=null
  activeRows=reconciliationRows
  const paper=workbook.getWorksheet('Eigen kassa')
  assert.ok(paper,'a valid mixed export cannot leave out the separate signed register ledger')
  const physicalDesks=workbook.getWorksheet('Eigen kassa per werkplek')
  assert.deepEqual(physicalDesks.getRow(7).values.slice(2),[desks[2],'Merch',2,34.73,34.75,0.02,0,0])
  assert.equal(physicalDesks.getCell('F6').value,0)
  assert.equal(physicalDesks.getCell('I6').value,4)
  for(const incomplete of [undefined,null,[],bookedWorkplaces.slice(0,2),
   [bookedWorkplaces[0],bookedWorkplaces[0],bookedWorkplaces[2]],
   [{...bookedWorkplaces[0],station:'invalid'},...bookedWorkplaces.slice(1)],
   [{...bookedWorkplaces[0],bookedCashCents:999},{...bookedWorkplaces[1],bookedCashCents:1},bookedWorkplaces[2]],
   // Impossible per-drawer amounts can cancel out into a valid event subtotal.
   [...bookedWorkplaces.slice(0,2),
    {workplaceId:desks[2],station:'merch',...total(1,1000,1100,0,0)},
    {workplaceId:event,station:'merch',...total(1,2473,2375,0,0)}]]){
   own={...paperReport,report:{...paperReport.report,bookedWorkplaces:incomplete}}
   const result=await GET(request)
   assert.equal(result.status,200)
   const unresolved=new ExcelJS.Workbook()
   await unresolved.xlsx.load(Buffer.from(await result.arrayBuffer()))
   const sheets=unresolved.getWorksheet('Eigen kassa per werkplek')
   assert.match(sheets.getCell('A3').value,/niet bevestigd/)
   assert.equal(sheets.rowCount,3,'no incomplete drawer amounts may be exported')
   assert.equal(unresolved.getWorksheet('Eigen kassa').getCell('D8').value,44.75)
   assert.equal(unresolved.getWorksheet('Samenvatting').getCell('B5').value,2)
  }
  own=paperReport
  assert.equal(paper.getCell('C8').value,44.73)
  assert.equal(paper.getCell('D8').value,44.75)
  assert.equal(paper.getCell('E8').value,0.02)
  assert.equal(paper.getCell('D6').value,0,'Drank accepts bonnen but no cash')
  assert.equal(paper.getCell('G6').value,4)
  assert.equal(paper.getCell('B10').value,1)
  assert.equal(paper.getCell('B12').value,'Niet bevestigd')
  own={...paperReport,correctionSummary:{total:1,wrong_items:1,wrong_tender:0,duplicate_suspected:0,other_discrepancy:0}}
  const pendingResponse=await GET(request)
  assert.equal(pendingResponse.status,200)
  const pendingWorkbook=new ExcelJS.Workbook()
  await pendingWorkbook.xlsx.load(Buffer.from(await pendingResponse.arrayBuffer()))
  const pending=pendingWorkbook.getWorksheet('Eigen kassa')
  assert.equal(pending.getCell('B12').value,1)
  assert.equal(pending.getCell('B14').value,1)
  assert.equal(pending.getCell('D8').value,44.75)
  assert.equal(pendingWorkbook.getWorksheet('Kassacorrecties').getCell('A2').value,'Details niet bevestigd.')
  const correction={eventId:event,caseId:event,receiptId:'21111111-1111-4111-8111-111111111111',
   workplaceId:'31111111-1111-4111-8111-111111111111',station:'merch',reason:'wrong_items',requestedAt:time}
  own={...own,recentCorrections:[correction]}
  const downloadCorrections=async()=>{
   const response=await GET(request)
   assert.equal(response.status,200)
   const result=new ExcelJS.Workbook()
   await result.xlsx.load(Buffer.from(await response.arrayBuffer()))
   return result.getWorksheet('Kassacorrecties')
  }
  const details=await downloadCorrections()
  assert.equal(details.getCell('B2').value,1)
  assert.equal(details.getCell('D2').value,1)
  assert.equal(details.getCell('A5').value,'2026-12-06 00:30:00')
  assert.equal(details.getCell('B5').value,'2026-12-05T23:30:00.000Z')
  assert.deepEqual(details.getRow(5).values.slice(3),['Merch',correction.workplaceId,'Verkeerde producten',correction.receiptId])
  own={...own,recentCorrections:[{...correction,eventId:'other-event'}]}
  const foreign=await downloadCorrections()
  assert.equal(foreign.getCell('A2').value,'Details niet bevestigd.')
  assert.doesNotMatch(JSON.stringify(foreign.getSheetValues()),new RegExp(correction.receiptId))
  const numbered=(prefix,n)=>prefix+'1111111-1111-4111-8111-'+String(n).padStart(12,'0')
  const history=Array.from({length:11},(_,i)=>({...correction,caseId:numbered('3',11-i),receiptId:numbered('2',11-i)}))
  own={...paperReport,report:{...paperReport.report,receiptCount:13,stations:{...paperReport.report.stations,
   merch:{...paperReport.report.stations.merch,receiptCount:11}}},
   correctionSummary:{total:11,wrong_items:11,wrong_tender:0,duplicate_suspected:0,other_discrepancy:0},recentCorrections:history.slice(0,10),correctionCaseSetSha256:digest(history)}
  reviewPage={eventId:event,workplaceId:null,afterCase:history[9].caseId,cases:history.slice(10),hasOlder:false}
  const complete=await downloadCorrections()
  assert.equal(complete.getCell('B2').value,11)
  assert.equal(complete.getCell('F15').value,history[10].receiptId)
  // New/closed cases with the same reason total cannot masquerade as
  // the original snapshot in either workbook.
  reviewPage={...reviewPage,cases:[{...history[10],caseId:numbered('3',0),receiptId:numbered('2',99)}]}
  for(const download of [GET,req=>nativeSalesXlsx(globalThis.__salesExportDb,req,event)]){
   const response=await download(request)
   assert.equal(response.status,200)
   const result=new ExcelJS.Workbook()
   await result.xlsx.load(Buffer.from(await response.arrayBuffer()))
   assert.equal(result.getWorksheet('Kassacorrecties').getCell('A2').value,'Details niet bevestigd.')
   assert.equal(result.getWorksheet('Kassacorrecties').rowCount,2)
   assert.equal(result.getWorksheet('Eigen kassa').getCell('D8').value,44.75)
  }


  // Cross-scope aggregation still matches. Neither runtime may download
  // a workbook whose receipt deltas cannot result from cash rounding.
  for(const invalid of [
   {merch:total(2,3473,3565,0,0)},
   {merch:total(0,3473,3475,0,0)},
   {bar:total(2,0,0,0,1)},
   {tokens:total(6,1000,1000,10,0)},
  ]){
   const stations={...paperReport.report.stations,...invalid}
   const aggregates=Object.fromEntries(Object.keys(stations.tokens).map(k=>[k,Object.values(stations).reduce((sum,x)=>sum+x[k],0)]))
   own={...paperReport,report:{...paperReport.report,...aggregates,
    outstandingHalfUnits:aggregates.issuedHalfUnits-aggregates.redeemedHalfUnits,stations}}
   for(const route of [req=>GET(req),req=>nativeSalesXlsx(globalThis.__salesExportDb,req,event)]){
    const impossible=await route(request)
    assert.equal(impossible.status,503,'no sum from impossible signed register data')
    assert.equal(impossible.headers.get('content-disposition'),null)
   }
  }

  for(const unavailable of [null,{...paperReport,report:{...paperReport.report,eventId:'other-event'}}]){
   own=unavailable
   const missing=await GET(request)
   assert.equal(missing.status,503)
   assert.equal(missing.headers.get('content-disposition'),null)
  }
  own=paperReport
  for(const malformed of [{total_cents:null},{total_cents:'200.0'},{total_cents:-200},{total_cents:201},
   {transaction_type:'unknown'},{sale_category:'unknown'},{payment_method:'unknown'},{quantity:0},{event_id:'other-event'}]){
   activeRows=malformed.total_cents===null?rows:reconciliationRows
   patch=malformed
   const missing=await GET(request)
   assert.equal(missing.status,503,JSON.stringify(malformed))
   assert.equal(missing.headers.get('content-disposition'),null)
  }
  patch=null
  for(const suffix of ['&event='+event,'&workplace=unverified']){
   const mismatched=await GET(new Request(request.url+suffix))
   assert.equal(mismatched.status,400,'an event-wide workbook must not silently broaden a filtered request')
  }
  activeRows=rows
  transactionPages.length=0
  outage=true
  const unavailable=await GET(request)
  assert.deepEqual(transactionPages,[[0,499],[500,999],[1000,1499]])
  assert.equal(unavailable.status,503)
  assert.equal(unavailable.headers.get('cache-control'),'private, no-store')
  assert.equal(unavailable.headers.get('content-disposition'),null)
  approved=false
  calls.length=0
  assert.equal((await GET(request)).status,403)
  assert.deepEqual(calls,[])
  approved=true;outage=false;own=paperReport;openingCash=500
  for(const [label,download] of [['Next',()=>GET(request)],['Main',()=>nativeSalesXlsx(globalThis.__salesExportDb,request,event)]]){
   failedSource={started:Promise.withResolvers(),hold:Promise.withResolvers()}
   calls.length=0
   try{
    const response=await download()
    assert.equal(response.status,503,label)
    assert.equal(response.headers.get('content-disposition'),null,label)
    assert.equal(failedSource.signal?.aborted,true,label+' '+calls.join(','))
   }finally{failedSource.hold.resolve();failedSource=null}
  }
 }finally{delete globalThis.__salesExportDb}
})
