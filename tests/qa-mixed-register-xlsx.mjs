import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import ExcelJS from 'exceljs'
import {nativeSalesXlsx} from '../modern/src/api/native-original-xlsx-exports.ts'

/** One signed read over the actual candidate PostgreSQL register report and
 * the legacy table in the same disposable event. Never use a deployed DB. */
export async function checkMixedRegisterXlsx({db,event,manager,ownMerch,legacyItem,uuid,localActor}){
 const q=db.query.bind(db)
 const signature='select public.upt_own_register_admin_report($1) value'
 const count=async(table,evt)=>Number((await q('select count(*) value from '+table+' where event_id=$1',[evt])).rows[0].value)
 const countCases=async()=>Number((await q(`select count(*) value from upt_private.own_register_correction_evidence c
  join upt_private.own_register_receipts o on o.id=c.receipt_id where o.event_id=$1`,[event])).rows[0].value)
 const workbook=new ExcelJS.Workbook()
 await localActor(manager)
 await db.exec('begin')
 try{
  // Install only the existing signed directory function in this reduced, disposable schema.
  const source=readFileSync(new URL('../supabase/migrations/20261110110000_separate_owner_from_leadership_and_directories.sql',import.meta.url),'utf8')
  const directory=source.match(/CREATE OR REPLACE FUNCTION public\.upt_admin_personnel_details_v2\(\)[\s\S]+?\$function\$;/)?.[0]
  assert.ok(directory)
  await db.exec(`create table auth.users(id uuid primary key,email text);
   alter table public.profiles add full_name text, add home_address text, add phone_number text, add date_of_birth date,
     add national_register_number text, add iban text, add profile_photo_url text, add updated_at timestamptz,
     add blocked_at timestamptz, add blocked_reason text;
   create function public.upt_is_admin(uid uuid) returns boolean language sql stable as $f$
     select uid=auth.uid() and public.upt_is_admin()$f$;`)
  await db.exec(directory)
  await q('update public.profiles set full_name=$1,iban=$2,home_address=$3 where id=$4',
   ['Verkoper in deze proef','PRIVATE-IBAN','PRIVATE-ADDRESS',manager])
  // The historical branch already exists in the real schemas; the limited
  // standalone fixture needs only the export-facing columns and arithmetic.
  await db.exec(`create temp table fixture_legacy_sales(id uuid,event_id uuid,workplace_id uuid,inventory_item_id uuid,
   seller_id uuid,product_name text,transaction_type text,sale_category text,quantity int,unit_price_cents int,
   total_cents bigint generated always as (quantity::bigint*unit_price_cents) stored,
   payment_method text,notes text,created_at timestamptz default now());`)
  // Even an identical transaction ID in the old ledger must not reduce
  // the original own-register receipt or clear its pending review.
  const [matchingReceipt]=(await q(`select r.id,r.cash_cents from upt_private.own_register_receipts r
   join upt_private.own_register_correction_evidence c on c.receipt_id=r.id
   where r.event_id=$1 and r.workplace_id=$2`,[event,ownMerch])).rows
  assert.ok(matchingReceipt?.id)
  assert.equal(Number(matchingReceipt.cash_cents),1240)
  await q(`insert into fixture_legacy_sales (id,event_id,workplace_id,inventory_item_id,seller_id,product_name,transaction_type,sale_category,quantity,unit_price_cents,payment_method)
   values ($1,$3,$4,$5,$6,'Oude verkoop','sale','merch',1,1800,'cash'),($2,$3,$4,$5,$6,'Oude terugbetaling','refund','merch',1,400,'cash')`,
  [uuid(120),matchingReceipt.id,event,ownMerch,legacyItem,manager])
  // Simulate an actual close after the stored sale and correction request.
  await q('update upt_private.own_register_token_desks set enabled=false where event_id=$1',[event])
  await q('update upt_private.paper_register_bars set enabled=false where event_id=$1',[event])
  await q('update upt_private.own_register_merch_desks set enabled=false where event_id=$1',[event])
  const counts=[
   await count('fixture_legacy_sales',event),await count('upt_private.own_register_receipts',event),
   await count('public.inventory_movements',event),await countCases(),
  ]
  assert.deepEqual(counts,[2,4,4,1])
  let omitAmount=false
  const client={
   rpc(name,args){
    if(name==='upt_admin_personnel_details_v2')return {select(columns){
     assert.equal(columns,'id,full_name');return {async in(column,ids){
      assert.equal(column,'id');assert.deepEqual(ids,[manager])
      return {data:(await q('select id,full_name from public.upt_admin_personnel_details_v2() where id=$1',[manager])).rows,error:null}
     }}
    }}
    return (async()=>{
    const read=async(sql,params)=>({data:(await q(sql,params)).rows[0]?.value,error:null})
    if(name==='upt_is_approved')return read('select public.upt_is_approved() value')
    if(name==='upt_is_admin')return read('select public.upt_is_admin() value')
    assert.equal(name,'upt_own_register_admin_report')
    assert.equal(args.p_event,event)
    return args.p_workplace?read('select public.upt_own_register_admin_report($1,$2) value',[event,args.p_workplace]):read(signature,[event])
   })()},
   from(table){
    const criteria=new Map()
    const columns=[]
    const read=async(from=0,to=999)=>{
     const map={events:['public.events','id',"id, 'Fixture event' as name, start_at,end_at"],
      workplaces:['public.workplaces','event_id','id,event_id,name'],
      sales_transactions:['fixture_legacy_sales','event_id','*'],
      sales_registers:[null,'event_id',null]}
     const [relation,eventColumn,selected]=map[table]
     assert.equal(criteria.get(eventColumn),event)
     assert.ok(columns.every(c=>['id','workplace_id','created_at'].includes(c)))
     const scopedColumn=table==='workplaces'?'id':'workplace_id'
     assert.ok([...criteria.keys()].every(key=>key===eventColumn||key===scopedColumn))
     if(table==='sales_registers')return {data:[],count:0,error:null}
     const params=[event]
     const predicate=eventColumn+'=$1'+(scopedColumn!==eventColumn&&criteria.has(scopedColumn)?
      ' and '+scopedColumn+'=$'+params.push(criteria.get(scopedColumn)):'')
     const rows=await q('select '+selected+' from '+relation+' where '+predicate+
      (columns.length?' order by '+columns.join(','):'')+' limit $'+(params.length+1)+' offset $'+(params.length+2),[...params,to-from+1,from])
     const total=Number((await q('select count(*) value from '+relation+' where '+predicate,params)).rows[0].value)
     // Model the PostgREST JSON boundary rather than exposing the pg driver's Date objects.
     const data=JSON.parse(JSON.stringify(rows.rows))
     if(omitAmount&&table==='sales_transactions'&&data.length)data[0].total_cents=null
     return {data,count:total,error:null}
    }
    const one=async()=>({data:(await read()).data[0]??null,error:null})
    const query={eq(column,value){criteria.set(column,value);return query},order(col){columns.push(col);return query},
     range:read,single:one,maybeSingle:one}
    return {select:()=>query}
   },
  }
  const response=await nativeSalesXlsx(client,new Request('https://uptilldawn-main.uptilldawn.workers.dev/api/uptilldawn/sales-export?event='+event),manager)
  assert.equal(response.status,200)
  await workbook.xlsx.load(Buffer.from(await response.arrayBuffer()))
  const tx=workbook.getWorksheet('Transacties')
  assert.equal(tx.rowCount,3)
  assert.equal(tx.getCell('K2').value,'Verkoper in deze proef')
  assert.equal(tx.getCell('K3').value,'Verkoper in deze proef')
  assert.doesNotMatch(JSON.stringify(tx.getSheetValues()),/PRIVATE-(?:IBAN|ADDRESS)/)
  assert.equal(workbook.getWorksheet('Samenvatting').getCell('B5').value,14)
  const reconciliation=workbook.getWorksheet('Samenvatting')
  assert.equal(reconciliation.getCell('C12').value,14)
  assert.equal(reconciliation.getCell('B12').value,'Niet ingesteld')
  assert.equal(reconciliation.getCell('D12').value,'Niet bevestigd')
  const paper=workbook.getWorksheet('Eigen kassa')
  const desks=workbook.getWorksheet('Eigen kassa per werkplek')
  assert.ok(desks,'cash closeout needs exact booked totals for each physical workplace')
  assert.equal(desks.getCell('C4').value,'Werkplektype')
  const rows=desks.getSheetValues().filter(row=>Array.isArray(row)&&row[3]==='Merch')
  assert.equal(rows.length,1)
  assert.deepEqual(rows[0].slice(2),[ownMerch,'Merch',2,34.73,34.75,0.02,0,0])
  assert.equal(desks.getSheetValues().find(row=>row?.[3]==='Drank')[6],0)
  assert.equal(desks.getSheetValues().find(row=>row?.[3]==='Drank')[9],4)
  // A second Merch drawer's parity must remain independently verifiable even
  // if it shares a station type. Fixture writes are savepoint-local.
  await db.exec('savepoint second_own_drawer')
  const second=uuid(122)
  try{
   await q("insert into public.workplaces(id,event_id,is_active,name) values ($1,$2,false,'Tweede Merch')",[second,event])
   await q(`insert into upt_private.own_register_receipts(event_id,workplace_id,work_session_id,operator_id,
     station,request_id,original_cents,cash_cents,issued_vouchers,redeemed_half_units,operation_lines)
    select event_id,$3,work_session_id,operator_id,station,$4,1238,1240,0,0,operation_lines
    from upt_private.own_register_receipts where event_id=$1 and workplace_id=$2 limit 1`,[event,ownMerch,second,uuid(123)])
   const twoDrawers=await nativeSalesXlsx(client,new Request('https://uptilldawn-main.uptilldawn.workers.dev/api/uptilldawn/sales-export?event='+event),manager)
   assert.equal(twoDrawers.status,200)
   const scopedWorkbook=new ExcelJS.Workbook()
   await scopedWorkbook.xlsx.load(Buffer.from(await twoDrawers.arrayBuffer()))
   const scopedRows=scopedWorkbook.getWorksheet('Eigen kassa per werkplek').getSheetValues()
    .filter(row=>Array.isArray(row)&&row[3]==='Merch')
   assert.equal(scopedRows.length,2)
   assert.deepEqual(scopedRows.find(row=>row[2]===second).slice(1),['Tweede Merch',second,'Merch',1,12.38,12.4,0.02,0,0])
   assert.equal(scopedRows.find(row=>row[2]===ownMerch)[6],34.75)
   assert.equal(scopedWorkbook.getWorksheet('Samenvatting').getCell('B5').value,14)
   const onlyThis=await nativeSalesXlsx(client,new Request('https://uptilldawn-main.uptilldawn.workers.dev/api/uptilldawn/sales-export?event='+event+'&workplace='+second),manager)
   assert.equal(onlyThis.status,200)
   const scopedDesk=new ExcelJS.Workbook()
   await scopedDesk.xlsx.load(Buffer.from(await onlyThis.arrayBuffer()))
   assert.equal(scopedDesk.getWorksheet('Transacties').rowCount,1,'no sale from the first merch desk')
   assert.equal(scopedDesk.getWorksheet('Samenvatting').getCell('B5').value,0)
   assert.equal(scopedDesk.getWorksheet('Eigen kassa').getCell('D8').value,12.4)
   assert.equal(scopedDesk.getWorksheet('Eigen kassa per werkplek').getCell('B5').value,second)
   assert.equal(scopedDesk.getWorksheet('Kassacorrecties').getCell('A2').value,'Geen open kassacorrecties.')
   for(const sheet of scopedDesk.worksheets)assert.ok(!JSON.stringify(sheet.getSheetValues()).includes(ownMerch))
   console.log('Workplace XLSX: real signed SQL excludes the neighbouring closed drawer, its legacy sale and refund, and pending correction.')
  }finally{await db.exec('rollback to savepoint second_own_drawer; release savepoint second_own_drawer')}
  assert.equal(paper.getCell('B8').value,4)
  assert.equal(paper.getCell('C8').value,44.73)
  assert.equal(paper.getCell('D8').value,44.75)
  assert.equal(paper.getCell('D6').value,0)
  assert.equal(paper.getCell('G6').value,4)
  assert.equal(paper.getCell('B10').value,1)
  assert.equal(paper.getCell('A12').value,'Open kassacorrecties')
  assert.equal(paper.getCell('B12').value,1)
  const [detail]=(await q(signature,[event])).rows[0].value.recentCorrections
  assert.equal(detail.receiptId,matchingReceipt.id)
  const exact=(await q('select public.upt_own_register_admin_receipt($1,$2,$3) value',
   [event,ownMerch,matchingReceipt.id])).rows[0].value
  assert.equal(exact.cashCents,1240)
  assert.equal(exact.reviewClosedAt,null)
  assert.equal(exact.correctionReason,'wrong_items')
  const corrections=workbook.getWorksheet('Kassacorrecties')
  assert.equal(corrections.getCell('B2').value,1)
  assert.equal(corrections.getCell('D2').value,1)
  assert.equal(corrections.getCell('B5').value,new Date(detail.requestedAt).toISOString())
  assert.deepEqual(corrections.getRow(5).values.slice(3),['Merch',ownMerch,'Verkeerde producten',detail.receiptId])
  assert.doesNotMatch(JSON.stringify(corrections.getSheetValues()),new RegExp(manager))
  assert.doesNotMatch(JSON.stringify(corrections.getSheetValues()),new RegExp(detail.caseId))
  await q('update upt_private.paper_register_events set paper_issued=6,paper_collected=1 where event_id=$1',[event])
  const flagged=await nativeSalesXlsx(client,new Request('https://uptilldawn-main.uptilldawn.workers.dev/api/uptilldawn/sales-export?event='+event),manager)
  assert.equal(flagged.status,200)
  const reviewed=new ExcelJS.Workbook()
  await reviewed.xlsx.load(Buffer.from(await flagged.arrayBuffer()))
  const flaggedPaper=reviewed.getWorksheet('Eigen kassa')
  assert.equal(flaggedPaper.getCell('B10').value,'Niet bevestigd')
  assert.equal(flaggedPaper.getCell('B12').value,6)
  assert.equal(flaggedPaper.getCell('B13').value,1)
  assert.equal(flaggedPaper.getCell('D8').value,44.75)
  assert.equal(reviewed.getWorksheet('Samenvatting').getCell('B5').value,14)
  await q('update upt_private.paper_register_events set paper_issued=5,paper_collected=0 where event_id=$1',[event])
  console.log('Mixed XLSX paper balance: mismatch suppresses unconfirmed vouchers but preserves independent posted totals.')
  omitAmount=true
  const refused=await nativeSalesXlsx(client,new Request('https://uptilldawn-main.uptilldawn.workers.dev/api/uptilldawn/sales-export?event='+event),manager)
  assert.equal(refused.status,503)
  assert.equal(refused.headers.get('content-disposition'),null)
  assert.deepEqual([
   await count('fixture_legacy_sales',event),await count('upt_private.own_register_receipts',event),
   await count('public.inventory_movements',event),await countCases(),
  ],counts,'reading Excel cannot duplicate stock, receipts or correction evidence')
  console.log('Mixed XLSX from actual PostgreSQL: €14 legacy net after refund; €44.73 original and €44.75 posted on own-register sheet; Drank four vouchers / €0; closed till; correction pending and unchanged.')
 }finally{await db.exec('rollback')}
}

// Called within the synthetic 22-case fixture after one case is closed.
// The native workbook reads through the real signed report + pagination SQL.
export async function checkPagedRegisterXlsx({db,event,manager,expected,superseded}){
 const q=db.query.bind(db)
 const pageCalls=[]
 let pageMode
 const dbAdapter={
  rpc(name,args){
   const read=async(sql,params)=>({data:(await q(sql,params)).rows[0]?.value,error:null})
   if(name==='upt_is_approved')return read('select public.upt_is_approved() value')
   if(name==='upt_is_admin')return read('select public.upt_is_admin() value')
   if(name==='upt_own_register_admin_report'){
    assert.deepEqual(args,{p_event:event})
    return read('select public.upt_own_register_admin_report($1) value',[event])
   }
   assert.equal(name,'upt_own_register_admin_review_page')
   assert.equal(args.p_event,event)
   return {abortSignal(signal){
    assert.ok(signal instanceof AbortSignal)
    pageCalls.push(args.p_after_case)
    if(pageMode==='timeout'&&pageCalls.length===2)return {data:null,error:{code:'timeout'}}
    const result=read('select public.upt_own_register_admin_review_page($1,$2) value',[event,args.p_after_case])
    return pageMode==='stale-case'&&pageCalls.length===2?result.then(reply=>{
     assert.equal(reply.data.cases.length,1)
     assert.equal(superseded.reason,reply.data.cases[0].reason)
     assert.notEqual(superseded.caseId,reply.data.cases[0].caseId)
     return {...reply,data:{...reply.data,cases:[superseded]}}
    }):result
   }}
  },
  from(table){
   const query={eq(_column,value){assert.equal(value,event);return query},order(){return query},
    single:async()=>({data:{id:event,name:"Fixture event",start_at:"2026-12-05T20:00:00Z",end_at:"2026-12-06T04:00:00Z"},error:null}),
    range:async()=>({data:[],count:0,error:null})}
   assert.ok(['events','sales_registers','sales_transactions','workplaces'].includes(table))
   return {select:()=>query}
  }
 }
 for(const mode of ['confirmed','timeout','stale-case']){
  pageMode=mode;pageCalls.length=0
  const response=await nativeSalesXlsx(dbAdapter,new Request('https://uptilldawn-main.uptilldawn.workers.dev/api/uptilldawn/sales-export?event='+event),manager)
  assert.equal(response.status,200)
  const workbook=new ExcelJS.Workbook()
  await workbook.xlsx.load(Buffer.from(await response.arrayBuffer()))
  const sheet=workbook.getWorksheet('Kassacorrecties')
  assert.equal(pageCalls.length,2)
  if(mode!=='confirmed'){
   assert.equal(sheet.getCell('A2').value,'Details niet bevestigd.')
   assert.equal(sheet.rowCount,2,'a failed or replaced later page hides all partial rows')
  }else{
   assert.equal(sheet.getCell('B2').value,expected.length)
   assert.deepEqual(sheet.getRows(5,expected.length).map(row=>row.getCell(6).value),expected)
  }
  assert.equal(workbook.getWorksheet('Eigen kassa').getCell('B12').value,expected.length)
 }
 console.log('Paged native XLSX: signed PostgreSQL, all 21 open cases, closed case omitted; second-page outage and same-reason case swap suppress all partial details.')
}
