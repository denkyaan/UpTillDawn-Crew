import assert from 'node:assert/strict'
import {test} from 'node:test'
import {registerHooks} from 'node:module'
import {existsSync} from 'node:fs'
import ExcelJS from 'exceljs'
import {nativeSalesXlsx} from '../modern/src/api/native-original-xlsx-exports.ts'

const event='7f00aa00-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const post='7f00aa00-aaaa-4aaa-8aaa-000000000001'
const sibling='7f00aa00-aaaa-4aaa-8aaa-000000000002'
const other='7f00aa00-aaaa-4aaa-8aaa-000000000003'
const instant='2030-01-04T20:01:00Z'
const actor='7f00aa00-aaaa-4aaa-8aaa-000000000099'
const base='https://crew.uptilldawn.workers.dev/api/uptilldawn/sales-export?event='+event
const mkRequest=(suffix='&workplace='+post)=>new Request(base+suffix)
const n=(x=0,o=0,b=0)=>({receiptCount:x,originalCashSalesCents:o,bookedCashCents:b,issuedHalfUnits:0,redeemedHalfUnits:0})
const pending={total:1,wrong_items:1,wrong_tender:0,duplicate_suspected:0,other_discrepancy:0}
const caseRow={caseId:'7f00aa00-aaaa-4aaa-8aaa-000000000051',receiptId:'7f00aa00-aaaa-4aaa-8aaa-000000000052',
 eventId:event,workplaceId:post,station:'merch',requestedAt:instant,reason:'wrong_items'}
const totals=n(1,1238,1240)
const scopedReport={status:'confirmed',report:{source:'own-register-receipts',scope:'workplace',eventId:event,
 workplaceId:post,workSessionId:null,outstandingHalfUnits:null,...totals,stations:{merch:totals,tokens:n(),bar:n()}},
 correctionSummary:pending,recentCorrections:[caseRow]}
const places=[{id:post,event_id:event,name:'Only this desk'},{id:sibling,event_id:event,name:'Other desk private note'},
 {id:other,event_id:other,name:'Unrelated event desk'}]
const tx=(id,workplace,kind,amount)=>({id,event_id:event,workplace_id:workplace,transaction_type:kind,
 created_at:instant,product_name:workplace===post?'This desk sale':'Other desk private sale',
 quantity:1,unit_price_cents:amount,total_cents:amount,sale_category:'merch',payment_method:'cash',notes:null,seller_id:null})
const transactions=[tx('one',post,'sale',1400),tx('two',post,'refund',200),tx('three',sibling,'sale',500)]
const registers=[{event_id:event,workplace_id:post,opening_cash_cents:500},{event_id:event,workplace_id:sibling,opening_cash_cents:800}]
const state=(mode='normal',period={start_at:instant,end_at:instant})=>{
 const observations=[]
 const bulk=mode==='portfolio-too-large'?{
  sales_transactions:Array.from({length:13_000},(_,i)=>({...transactions[0],id:'receipt-'+i})),
  sales_registers:Array.from({length:13_000},(_,i)=>({...registers[0],workplace_id:'desk-'+i})),
  workplaces:Array.from({length:10_001},(_,i)=>({id:'desk-'+i,event_id:event,name:'Hall '+i})),
 }:null
 let release,started
 const stalled=new Promise(resolve=>{started=resolve})
 const hold=signal=>new Promise(resolve=>{release=resolve;started(signal)})
 const db={auth:{getUser:async()=>({data:{user:mode==='anonymous'?null:{id:actor}},error:mode==='session_failed'?{message:'fixture session unavailable'}:null})},
  rpc(name,input){
   if(name==='upt_admin_personnel_details_v2'){
    const q={select(columns){assert.equal(columns,'id,full_name');return q},
     in(column,ids){assert.equal(column,'id');observations.push(['sellers',ids]);return q},
     retry(value){assert.equal(value,false);return q},
     abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
     then(resolve,reject){
      return Promise.resolve(mode==='seller_unavailable'
       ?{data:null,error:{message:'Local directory unavailable'}}
       :{data:[{id:actor,full_name:' Fixture medewerker '}],error:null}).then(resolve,reject)
     }}
    return q
   }
   if(name==='upt_own_register_admin_review_page'){
    observations.push([name,input])
    assert.equal(mode,'corrections-unavailable')
    const q={retry(value){assert.equal(value,false);return q},
     abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
     then(resolve,reject){return Promise.resolve({data:null,error:{message:'Fixture correction page unavailable'}}).then(resolve,reject)}}
    return q
   }
   const read=(async()=>{
   if(name==='upt_is_admin'&&mode==='access_error')throw new Error('Fixture interrupted')
   if(name==='upt_is_admin'&&mode==='access_malformed')return {data:{},error:null}
   if(name==='upt_is_approved'||name==='upt_is_admin')return {data:mode!=='denied',error:null}
   observations.push([name,input])
   assert.equal(name,'upt_own_register_admin_report')
   assert.deepEqual(input,['corrections-unavailable','portfolio-too-large'].includes(mode)?{p_event:event}:{p_event:event,p_workplace:post})
   let data=scopedReport
   if(mode==='scope_mismatch')data={...data,report:{...data.report,scope:'event',workplaceId:null,outstandingHalfUnits:0}}
   if(mode==='different_case')data={...data,recentCorrections:[{...caseRow,workplaceId:sibling}]}
   if((mode==='paged_cases'||mode==='corrections-unavailable')||mode.startsWith('event_')){
    const rows=Array.from({length:10},(_,i)=>({...caseRow,
     caseId:'7f00aa00-aaaa-4aaa-8aaa-0000000000'+String(60+i),
     receiptId:'7f00aa00-aaaa-4aaa-8aaa-0000000000'+String(80+i),
     requestedAt:new Date(Date.parse(instant)-1000*i).toISOString(),
    }))
    const many=n(11,1238,1240)
    data={...data,report:{...data.report,...many,stations:{...data.report.stations,merch:many}},
     recentCorrections:rows,correctionSummary:{...pending,total:11,wrong_items:11}}
   }
   if(mode==='corrections-unavailable')data={...data,report:{...data.report,scope:'event',workplaceId:null,outstandingHalfUnits:0},correctionCaseSetSha256:'0'.repeat(64)}
   if(mode==='not_active'||mode==='portfolio-too-large')data={status:'not_active'}
   if(mode==='closeout-report-outage')return {data:null,error:{code:'PGRST000'}}
   return {data,error:null}
   })()
   return Object.assign(read,{
    retry(value){assert.equal(value,false);return this},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return this},
   })
  },
  from(table){
   let rows=bulk?.[table]??(table==='events'?[{id:event,name:'Scoped event',...period}]:
    table==='workplaces'?places:table==='sales_transactions'?transactions:registers)
   const clauses=[]
   let readSignal
   const request={select:()=>request,eq(column,value){clauses.push([column,value]);rows=rows.filter(row=>row[column]===value);return request},
    order:()=>request,retry(value){assert.equal(value,false);return request},abortSignal(next){readSignal=next;return request},async single(){
     const row=rows[0]
     if(table!=='events'||!mode.startsWith('event_'))return {data:row??null,error:null}
     if(mode==='event_no_receipt')return {data:row}
     if(mode==='event_wrong')return {data:{...row,id:other},error:null}
     if(mode==='event_calendar')return {data:{...row,start_at:'2030-02-29T20:01:00Z'},error:null}
     if(mode==='event_reversed')return {data:{...row,end_at:'2030-01-04T20:00:00Z'},error:null}
     assert.fail(mode)
    },
    async maybeSingle(){observations.push(['confirm',...clauses]);if(mode==='stall-place')await hold(readSignal);if(mode==='place_no_receipt')return {data:rows[0]??null};return mode==='place_down'?{data:null,error:{code:'timeout'}}:{data:rows[0]??null,error:null}},
    async range(from,to){
     observations.push([table,...clauses])
     if(mode==='stall-sales'&&table==='sales_transactions'&&from===0)await hold(readSignal)
     let result=rows
     if(mode==='stall-sales'&&table==='sales_transactions')result=Array.from({length:501},(_,index)=>({...transactions[0],id:'fixture-'+index}))
     if((mode==='seller_details'||mode==='seller_unavailable')&&table==='sales_transactions')result=rows.map((row,index)=>({
      ...row,seller_id:index===0?actor:other,payment_method:index===0?'cash':'card',
     }))
     if((mode==='seller_details'||mode==='seller_unavailable')&&table==='sales_registers')result=[]
     if(mode==='bad_sales_scope'&&table==='sales_transactions')result=[transactions[2]]
     if(mode==='bad_cash_scope'&&table==='sales_registers')result=[registers[1]]
     if(table==='sales_transactions'){
      if(mode==='overlong-label')result=rows.map(row=>({...row,product_name:'L'.repeat(32768)}))
      if(mode==='maximum-label')result=rows.map(row=>({...row,product_name:'L'.repeat(32767)}))
      if(mode==='negative-refund')result=[{...rows[1],total_cents:-1}]
      if(mode==='bad-quantity')result=[{...rows[0],quantity:0}]
      if(mode==='non-numeric-line-price')result=[{...rows[0],unit_price_cents:null}]
      if(mode==='non-cash-or-card')result=[{...rows[0],payment_method:'pending'}]
      if(mode==='missing-total-count')return {data:result,error:null,count:null}
     }
     if(table==='sales_registers'){
      if(mode==='negative-opening')result=[{...rows[0],opening_cash_cents:-1}]
      if(mode==='duplicate-opening')result=[rows[0],rows[0]]
     }
     if(mode==='bad_calendar_date'&&table==='sales_transactions')result=rows.map((row,index)=>index===0?{...row,created_at:'2026-02-29T12:00:00+01:00'}:row)
     return {data:result.slice(from,to+1),count:result.length,error:null}
    }}
   return request
  }}
 return {db,observations,stalled,release:()=>release?.()}
}

const source=new URL('../app/api/uptilldawn/sales-export/route.ts',import.meta.url)
const libRoot=new URL('../lib/',import.meta.url).href
const hooks=registerHooks({resolve(id,context,next){
 const parent=context.parentURL??''
 if(parent===source.href||parent.startsWith(libRoot)){
  if(id==='@/lib/supabase/crew-server')return {
   url:'data:text/javascript,export const createClient=async()=>globalThis.__scopedExportFixture',shortCircuit:true,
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
const readers={
 Next:async(db,request)=>{globalThis.__scopedExportFixture=db;try{return await GET(request)}finally{delete globalThis.__scopedExportFixture}},
 Main:(db,request)=>nativeSalesXlsx(db,request,actor),
}

for(const [runtime,read] of Object.entries(readers)){
 test(runtime+' exports only the selected workplace and never includes other desks or event-wide totals',async()=>{
  for(const mode of ['normal','different_case','not_active','paged_cases']){
   const {db,observations}=state(mode)
   const result=await read(db,mkRequest())
   assert.equal(result.status,200)
   assert.match(result.headers.get('content-disposition'),new RegExp(post+'\\.xlsx'))
   assert.equal(result.headers.get('cache-control'),'private, no-store')
   for(const table of ['sales_transactions','sales_registers'])assert.deepEqual(observations.find(row=>row[0]===table),
    [table,['event_id',event],['workplace_id',post]])
   const wb=new ExcelJS.Workbook()
   await wb.xlsx.load(Buffer.from(await result.arrayBuffer()))
   assert.equal(wb.getWorksheet('Transacties').rowCount,3)
   assert.deepEqual([wb.getWorksheet('Transacties').getCell('I2').value,wb.getWorksheet('Transacties').getCell('I3').value],[14,-2])
   assert.equal(wb.getWorksheet('Samenvatting').getCell('B5').value,12)
   assert.equal(wb.getWorksheet('Samenvatting').getCell('D12').value,17)
   assert.equal(wb.getWorksheet('Eigen kassa').getCell('D8').value,mode==='not_active'?null:12.4)
   const values=wb.worksheets.flatMap(sheet=>{const cells=[];sheet.eachRow(row=>cells.push(...row.values));return cells}).join('\n')
   assert.match(values,/Only this desk/)
   assert.ok(!values.includes(sibling)&&!values.includes(other)&&!values.includes('Other desk private'))
   assert.ok(!/Uitstaande bonnen voor dit evenement/.test(values))
   assert.equal(values.includes(caseRow.receiptId),mode==='normal')
   if(mode==='paged_cases'){
    assert.match(values,/Meer dan 10 open meldingen/)
    assert.equal(wb.getWorksheet('Kassacorrecties').rowCount,3)
   }
  }
 })
 test(runtime+' rejects an unverifiable workplace or unexpected source scope without a workbook',async()=>{
  for(const [mode,suffix,expected] of [
   ['denied',undefined,403],['normal','&workplace=',400],['normal','&workplace='+post+'&workplace='+sibling,400],
   ['normal','&workplace='+other,404],['place_down',undefined,503],['place_no_receipt',undefined,503],['scope_mismatch',undefined,503],
   ['bad_sales_scope',undefined,503],['bad_cash_scope',undefined,503],
  ]){
   const {db,observations}=state(mode)
   const result=await read(db,mkRequest(suffix))
   assert.equal(result.status,expected,mode+' '+suffix)
   assert.equal(result.headers.get('content-disposition'),null)
   if(['denied','place_down','place_no_receipt'].includes(mode)||suffix)assert.ok(observations.every(row=>row[0]==='confirm'))
  }
 })
}

for(const [runtime,read] of Object.entries(readers)){
 test(runtime+' verifies the selected event and time interval before enriching correction details',async()=>{
  for(const mode of ['event_no_receipt','event_wrong','event_calendar','event_reversed']){
   const {db,observations}=state(mode)
   const result=await read(db,mkRequest())
   assert.equal(result.status,503,mode)
   assert.equal(result.headers.get('content-disposition'),null,mode)
   assert.ok(observations.some(row=>row[0]==='upt_own_register_admin_report'),mode)
   assert.ok(!observations.some(row=>row[0]==='upt_own_register_admin_review_page'),mode)
  }
 })
 test(runtime+' refuses to export receipts with impossible calendar dates',async()=>{
  const {db}=state('bad_calendar_date')
  const result=await read(db,mkRequest())
  assert.equal(result.status,503)
  assert.equal(result.headers.get('content-disposition'),null)
 })
}

test('Next XLSX does not open a sales export when the session was not confirmed',async()=>{
 const {db,observations}=state('session_failed')
 const response=await readers.Next(db,mkRequest())
 assert.equal(response.status,401)
 assert.equal(response.headers.get('content-disposition'),null)
 assert.deepEqual(observations,[])
})

for(const [runtime,read] of Object.entries(readers))test(runtime+' sales export never downloads after an uncertain access check',async()=>{
 for(const mode of ['access_error','access_malformed']){
  const {db,observations}=state(mode)
  const response=await read(db,mkRequest())
  assert.equal(response.status,503)
  assert.equal(response.headers.get('content-disposition'),null)
  assert.deepEqual(observations,[])
 }
})

for(const [runtime,read] of Object.entries(readers))for(const mode of ['stall-place','stall-sales']){
 test(runtime+' sales workbook stops on '+mode+' without downloading or starting further work',async t=>{
  const {db,observations,stalled,release}=state(mode)
  const controller=new AbortController()
  if(mode==='stall-sales')t.mock.timers.enable({apis:['setTimeout']})
  let settled=false
  const pending=read(db,new Request(mkRequest(),{signal:controller.signal})).then(x=>{settled=true;return x})
  const signal=await stalled
  if(mode==='stall-place')controller.abort()
  else t.mock.timers.tick(27_000)
  await new Promise(setImmediate)
  const early=settled
  release()
  const response=await pending
  await new Promise(setImmediate)
  assert.equal(early,true,'Do not wait for the pending literal')
  assert.equal(signal?.aborted,true)
  assert.equal(response.status,503)
  assert.equal(response.headers.get('content-disposition'),null)
  if(mode==='stall-place')assert.deepEqual(observations.map(row=>row[0]),['confirm'])
  else assert.equal(observations.filter(row=>row[0]==='sales_transactions').length,1)
 })
}

for(const [runtime,read] of Object.entries(readers)){
 test(runtime+' sales workbook distinguishes payment channels, missing seller details and an unset cash opening',async()=>{
  const {db,observations}=state('seller_details')
  const result=await read(db,mkRequest())
  assert.equal(result.status,200)
  const workbook=new ExcelJS.Workbook()
  await workbook.xlsx.load(Buffer.from(await result.arrayBuffer()))
  const rows=workbook.getWorksheet('Transacties'),summary=workbook.getWorksheet('Samenvatting')
  assert.deepEqual(['J2','K2','J3','K3'].map(cell=>rows.getCell(cell).value),[
   'Cash','Fixture medewerker','Kaart','Personeelslid',
  ])
  assert.equal(summary.getCell('B5').value,12)
  assert.deepEqual(['B12','C12','D12'].map(cell=>summary.getCell(cell).value),['Niet ingesteld',14,'Niet bevestigd'])
  assert.deepEqual(observations.filter(x=>x[0]==='sellers'),[['sellers',[actor,other]]])
  const unavailable=state('seller_unavailable')
  const refused=await read(unavailable.db,mkRequest())
  assert.equal(refused.status,503)
  assert.equal(refused.headers.get('content-disposition'),null)
 })
}

test('main event-wide sales export labels incomplete cash correction history without changing booked totals',async()=>{
 const {db,observations}=state('corrections-unavailable')
 const result=await nativeSalesXlsx(db,mkRequest(''),actor)
 assert.equal(result.status,200)
 const workbook=new ExcelJS.Workbook()
 await workbook.xlsx.load(Buffer.from(await result.arrayBuffer()))
 assert.equal(workbook.getWorksheet('Eigen kassa').getCell('D8').value,12.4)
 const correction=workbook.getWorksheet('Kassacorrecties')
 const cells=[]
 correction.eachRow(row=>cells.push(...row.values))
 assert.match(cells.join(' '),/Meer dan 10 open meldingen|Niet bevestigd/i)
 assert.deepEqual(observations.filter(x=>x[0]==='upt_own_register_admin_review_page'),[
  ['upt_own_register_admin_review_page',{p_event:event,p_after_case:'7f00aa00-aaaa-4aaa-8aaa-000000000069'}],
 ])
})

test('Original native sales export refuses a combined oversized portfolio before enrichment and permits a scoped corrected download',async()=>{
 const heavy=state('portfolio-too-large')
 const refused=await nativeSalesXlsx(heavy.db,mkRequest(''),actor)
 assert.equal(refused.status,503)
 assert.equal(refused.headers.get('content-disposition'),null)
 assert.equal(await refused.text(),'Salesexport kon niet volledig worden geladen.')
 assert.ok(heavy.observations.filter(([name])=>name==='sales_transactions').length>1)
 assert.ok(heavy.observations.filter(([name])=>name==='sales_registers').length>1)
 assert.ok(heavy.observations.filter(([name])=>name==='workplaces').length>1)
 assert.equal(heavy.observations.some(([name])=>name==='sellers'||name==='upt_own_register_admin_review_page'),false)
 const scoped=state()
 const ready=await nativeSalesXlsx(scoped.db,mkRequest(),actor)
 assert.equal(ready.status,200)
 assert.match(ready.headers.get('content-disposition'),new RegExp(post))
})

test('Original native sales export distinguishes source failures from a workbook field limit and carries a valid limit exactly',async()=>{
 for(const [mode,status] of [
  ['closeout-report-outage',503],['missing-total-count',503],['negative-refund',503],
  ['bad-quantity',503],['non-numeric-line-price',503],['non-cash-or-card',503],
  ['negative-opening',503],['duplicate-opening',503],['overlong-label',413],['maximum-label',200],
 ]){
  const f=state(mode)
  const result=await nativeSalesXlsx(f.db,mkRequest(),actor)
  assert.equal(result.status,status,mode)
  if(status!==200)assert.equal(result.headers.get('content-disposition'),null,mode)
  else{
   const book=new ExcelJS.Workbook()
   await book.xlsx.load(Buffer.from(await result.arrayBuffer()))
   assert.equal(book.getWorksheet('Transacties').getCell('D2').value.length,32767)
   assert.equal(book.getWorksheet('Samenvatting').getCell('B5').value,12)
  }
 }
})

for(const [runtime,read] of Object.entries(readers)){
 test(runtime+' sales workbook orders real event instants without dropping PostgreSQL microseconds',async()=>{
  for(const [start,end,first,last] of [
   ['2030-01-04T20:01:00Z','2030-01-04T20:01:00.000001Z','2030-01-04T20:01:00.000Z','2030-01-04T20:01:00.000001Z'],
   ['2030-01-04T20:01:00.000001Z','2030-01-04T20:01:00Z',null,null],
   ['2030-01-04T21:01:00.000009+01:00','2030-01-04T20:01:00.000010Z','2030-01-04T20:01:00.000009Z','2030-01-04T20:01:00.000010Z'],
   ['2030-01-04T21:01:00.000010+01:00','2030-01-04T20:01:00.000009Z',null,null],
   ['2030-01-04T21:01:00.000010+01:00','2030-01-04T20:01:00.00001Z','2030-01-04T20:01:00.000010Z','2030-01-04T20:01:00.000010Z'],
   ['2026-10-25T02:59:59.999999+02:00','2026-10-25T02:00:00+01:00','2026-10-25T00:59:59.999999Z','2026-10-25T01:00:00.000Z'],
  ]){
   const f=state('normal',{start_at:start,end_at:end})
   const result=await read(f.db,mkRequest())
   assert.equal(result.status,first===null?503:200,start+' / '+end)
   if(first===null){
    assert.equal(result.headers.get('content-disposition'),null)
    assert.ok(!f.observations.some(([name])=>name==='sellers'||name==='upt_own_register_admin_review_page'))
   }else{
    const wb=new ExcelJS.Workbook()
    await wb.xlsx.load(Buffer.from(await result.arrayBuffer()))
    assert.equal(wb.getWorksheet('Samenvatting').getCell('C2').value,first)
    assert.equal(wb.getWorksheet('Samenvatting').getCell('C3').value,last)
   }
  }
 })
}
