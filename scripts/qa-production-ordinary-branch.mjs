import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {productionRegisterPreflightSql} from './production-register-release-mode.mjs'

const relative=path=>readFile(new URL('../'+path,import.meta.url),'utf8')
const installed=[
 ['migrations/20261210164858_ordinary_staff_cashier.sql','f87ff8d58d23ec1589a961af40a02ba3886e0c06846460618b1e114d9e4ec0e8'],
 ['upgrades/candidates/20261211020000_production_legacy_sales_exclusive_register.sql','947b50d1055e450d6392e904db5bcbef32e1fd807f5ed28ff1a8465af3f084aa'],
 ['upgrades/candidates/20261210203200_ordinary_cash_drawer_windows.sql','9c19d855b03b4988ef2b11923dee678c1a06de4aab21ad317636ab8c41c167d2'],
 ['upgrades/candidates/20261210203600_ordinary_cash_drawer_confirmation.sql','f25e12aa986275ee33ca5dbdce76c309adf7529aa15a2dc2c013fa451bcc9d80'],
 ['upgrades/candidates/20261210205000_ordinary_cash_drawer_listing.sql','2098e2060aac85f41e984c50bfe6b6ad76bfc33df52fdd9736fd21575c969aad'],
 ['upgrades/candidates/20261210212000_ordinary_cash_drawer_activation.sql','fffdbef29b7267847bccfd957cb8939912a657cd551e49ffb269949095e21136'],
 ['upgrades/candidates/20261211023000_production_ordinary_register_hold.sql','4e5ad24a8556d374f7e1a6cb09c98db8c5605d86eaa5cd7e41728a7f13eff554'],
]
const expected=['drawer_change','drawer_count','drawer_list','drawer_plan','drawer_receipt_triggers','drawer_window_exclusion',
 'legacy_refund','legacy_sale','own_configure','own_operator','own_register_drawer_counts','own_register_drawer_windows',
 'own_register_receipts','production_ordinary_register_release','ordinary_stage_hold','receipt_exact_drawer','retained_site_workplace_unique_index'].sort()

// Production-style legacy table and routine preimages for a sealed local
// fixture, never a copy of user rows or a privileged runtime connection.
export async function prepareProductionLegacyFixture(db){
 await db.exec(`
  alter table public.inventory_items add column sale_enabled boolean, add column sale_category text, add column sale_price_cents integer;
  create table public.sales_transactions(id uuid primary key default gen_random_uuid(),event_id uuid,workplace_id uuid,
   inventory_item_id uuid,seller_id uuid,transaction_type text,original_sale_id uuid,product_name text,sale_category text,
   quantity integer,unit_price_cents integer,payment_method text,notes text);
  create function upt_private.sales_can_transact(uuid,uuid,uuid) returns boolean language sql stable as $f$select false$f$;
 `)
 const sql=await relative('supabase/migrations/20260928101805_inventory_sales_cash_register.sql')
 const start=sql.indexOf('create or replace function public.upt_sales_record(')
 const end=sql.indexOf('revoke all on function public.upt_sales_configure_item(',start)
 assert.ok(start>=0&&end>start)
 await db.exec(sql.slice(start,end))
 await db.exec(`
  revoke all on function public.upt_sales_record(uuid,integer,text), public.upt_sales_refund(uuid,integer,text) from public,anon;
  grant execute on function public.upt_sales_record(uuid,integer,text), public.upt_sales_refund(uuid,integer,text) to authenticated,service_role;
 `)
}

export async function rehearseProductionOrdinaryBranch({db,get,verdicts,alignedNames}){
 const query=await relative('scripts/production-ordinary-register-gate.sql')
 const gate=()=>get(query)
 const basePreflight=await relative('scripts/production-preflight-readonly.sql')
 const exactActiveSql=productionRegisterPreflightSql(basePreflight,'ordinary')
 const activeRows=async()=> (await get(exactActiveSql)).filter(row=>alignedNames.includes(row.name))
 const before=await gate()
 assert.deepEqual(before.map(r=>r.name),expected)
 assert.ok(before.filter(r=>!r.passed).length>=8,'ordinary activation must fail closed on dormant schema')
 assert.deepEqual((await activeRows()).filter(r=>!r.passed).map(r=>r.name),['administration_register_catalog_is_signed_and_dormant'])
 await db.exec('savepoint ordinary_preview')
 try{
  for(const [name,sha] of installed){
   const sql=await relative('supabase/'+name)
   assert.equal(createHash('sha256').update(sql).digest('hex'),sha)
   await db.exec(sql)
  }
  await db.exec('set local role upt_production_preflight')
  assert.deepEqual(await gate(),expected.map(name=>({name,passed:true})))
  const checks=await verdicts()
  assert.deepEqual(checks.filter(r=>!r.passed).map(r=>r.name),['administration_register_catalog_is_signed_and_dormant'],
   'ordinary mode must still fail the dormant requirement and satisfy every other aligned contract')
  assert.deepEqual((await activeRows()).filter(r=>!r.passed),[],'active path must retain all aligned verdicts')
  await db.exec('reset role')
  await db.exec('savepoint ordinary_private_table_drift')
  try{
   await db.exec('grant select(drawer_window_id) on upt_private.own_register_drawer_counts to service_role')
   assert.deepEqual((await gate()).filter(r=>!r.passed).map(r=>r.name),['own_register_drawer_counts'])
   assert.deepEqual((await activeRows()).filter(r=>!r.passed).map(r=>r.name),['administration_register_catalog_is_signed_and_dormant'])
  }finally{await db.exec('rollback to ordinary_private_table_drift; release ordinary_private_table_drift')}
  await db.exec('savepoint ordinary_legacy_function_drift')
  try{
   await db.exec('alter function public.upt_sales_refund(uuid,integer,text) set statement_timeout to 2000')
   assert.deepEqual((await gate()).filter(r=>!r.passed).map(r=>r.name),['legacy_refund'])
  }finally{await db.exec('rollback to ordinary_legacy_function_drift; release ordinary_legacy_function_drift')}
  const requestId='f0400000-0000-4000-8000-000000000990'
  const [{event,workplace,session,operator}]=await get(`select ws.event_id event,s.workplace_id workplace,ws.id session,ws.user_id operator
    from public.work_sessions ws join public.shifts s on s.id=ws.shift_id order by ws.id limit 1`)
  await get("insert into upt_private.paper_register_events(event_id,mode) values($1,'own')",[event])
  await get("insert into upt_private.own_register_token_desks(event_id,workplace_id,enabled) values($1,$2,false)",[event,workplace])
  const enable=()=>get("update upt_private.own_register_token_desks set enabled=true where event_id=$1 and workplace_id=$2",[event,workplace])
  const newReceipt=id=>get(`insert into upt_private.own_register_receipts(event_id,workplace_id,work_session_id,operator_id,station,request_id,
    original_cents,cash_cents,issued_vouchers,redeemed_half_units,operation_lines)
    values ($1,$2,$3,$4,'tokens',$5,1000,1000,5,0,'[{"quantity":1}]')`,[event,workplace,session,operator,id])
  const blocked=async op=>{
   await db.exec('savepoint hold_test')
   try{await assert.rejects(op,{code:'55000',message:'production_ordinary_register_on_hold'})}
   finally{await db.exec('rollback to hold_test;release hold_test')}
  }
  await blocked(enable)
  await blocked(()=>newReceipt(requestId))
  await get("update upt_private.production_ordinary_register_release set enabled=true,release_sha=$1",['a'.repeat(40)])
  await enable()
  await newReceipt(requestId)
  await get("update upt_private.production_ordinary_register_release set enabled=false")
  await blocked(()=>newReceipt('f0400000-0000-4000-8000-000000000991'))
  assert.deepEqual(await get("select request_id from upt_private.own_register_receipts"),[{request_id:requestId}])
  console.log('Ordinary activation rehearsal: seven pinned changes; all 17 metadata gates passed; hold blocked new bookings without altering the earlier receipt.')

 }finally{await db.exec('rollback to ordinary_preview; release ordinary_preview')}
 assert.deepEqual(await gate(),before)
}
