import assert from 'node:assert/strict'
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
  // The historical branch already exists in the real schemas; the limited
  // standalone fixture needs only the export-facing columns and arithmetic.
  await db.exec(`create temp table fixture_legacy_sales(id uuid,event_id uuid,workplace_id uuid,inventory_item_id uuid,
   seller_id uuid,product_name text,transaction_type text,sale_category text,quantity int,unit_price_cents int,
   total_cents bigint generated always as (quantity::bigint*unit_price_cents) stored,
   payment_method text,notes text,created_at timestamptz default now());`)
  await q(`insert into fixture_legacy_sales (id,event_id,workplace_id,inventory_item_id,seller_id,product_name,transaction_type,sale_category,quantity,unit_price_cents,payment_method)
   values ($1,$3,$4,$5,$6,'Oude verkoop','sale','merch',1,1800,'cash'),($2,$3,$4,$5,$6,'Oude terugbetaling','refund','merch',1,400,'cash')`,
  [uuid(120),uuid(121),event,ownMerch,legacyItem,manager])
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
   rpc:async(name,args)=>{
    const read=async(sql,params)=>({data:(await q(sql,params)).rows[0]?.value,error:null})
    if(name==='upt_is_approved')return read('select public.upt_is_approved() value')
    if(name==='upt_is_admin')return read('select public.upt_is_admin() value')
    if(name==='upt_admin_personnel_details_v2')return {data:[],error:null}
    assert.equal(name,'upt_own_register_admin_report')
    assert.deepEqual(args,{p_event:event})
    return read(signature,[event])
   },
   from(table){
    let target
    const columns=[]
    const read=async(from=0,to=999)=>{
     assert.equal(target,event)
     if(table==='sales_registers')return {data:[],count:0,error:null}
     const map={events:['public.events','id',"id, 'Fixture event' as name, start_at,end_at"],
      workplaces:['public.workplaces','event_id','id,name'],
      sales_transactions:['fixture_legacy_sales','event_id','*']}
     const [relation,eventColumn,selected]=map[table]
     const valid=new Set(['id','workplace_id','created_at'])
     assert.ok(columns.every(c=>valid.has(c)))
     const rows=await q('select '+selected+' from '+relation+' where '+eventColumn+'=$1'+
      (columns.length?' order by '+columns.join(','):'')+' limit $2 offset $3',[event,to-from+1,from])
     const total=Number((await q('select count(*) value from '+relation+' where '+eventColumn+'=$1',[event])).rows[0].value)
     // Model the PostgREST JSON boundary rather than exposing the pg driver's Date objects.
     const data=JSON.parse(JSON.stringify(rows.rows))
     if(omitAmount&&table==='sales_transactions'&&data.length)data[0].total_cents=null
     return {data,count:total,error:null}
    }
    const query={eq(_column,value){target=value;return query},order(col){columns.push(col);return query},
     range:read,single:async()=>({data:(await read()).data[0],error:null})}
    return {select:()=>query}
   },
  }
  const response=await nativeSalesXlsx(client,new Request('https://uptilldawn-main.uptilldawn.workers.dev/api/uptilldawn/sales-export?event='+event),manager)
  assert.equal(response.status,200)
  await workbook.xlsx.load(Buffer.from(await response.arrayBuffer()))
  assert.equal(workbook.getWorksheet('Transacties').rowCount,3)
  assert.equal(workbook.getWorksheet('Samenvatting').getCell('B5').value,14)
  const reconciliation=workbook.getWorksheet('Samenvatting')
  assert.equal(reconciliation.getCell('C12').value,14)
  assert.equal(reconciliation.getCell('B12').value,'Niet ingesteld')
  assert.equal(reconciliation.getCell('D12').value,'Niet bevestigd')
  const paper=workbook.getWorksheet('Eigen kassa')
  assert.equal(paper.getCell('B8').value,4)
  assert.equal(paper.getCell('C8').value,44.73)
  assert.equal(paper.getCell('D8').value,44.75)
  assert.equal(paper.getCell('D6').value,0)
  assert.equal(paper.getCell('G6').value,4)
  assert.equal(paper.getCell('B10').value,1)
  assert.equal(paper.getCell('A12').value,'Open kassacorrecties')
  assert.equal(paper.getCell('B12').value,1)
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
