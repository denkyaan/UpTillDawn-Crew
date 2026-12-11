// Run only with a disposable loopback PostgreSQL fixture factory. Never use hosted data.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {setTimeout} from 'node:timers/promises'

if(!process.argv[2])throw Error('Provide disposable loopback PostgreSQL fixture module')
const {openFixturePostgres}=await import(pathToFileURL(process.argv[2]).href)
const db=await openFixturePostgres()
const id=n=>`d6090000-0000-4000-8000-${String(n).padStart(12,'0')}`
const [event,workplace,otherDesk,product,otherProduct,actor,thirdDesk,thirdProduct]=Array.from({length:8},(_,i)=>id(i+1))
const call='select public.upt_sales_record($1,1,\'cash\') as id'
const text=async path=>readFile(new URL('../'+path,import.meta.url),'utf8')
try{
 assert.equal((await db.query('show listen_addresses')).rows[0].listen_addresses,'127.0.0.1')
 await db.exec(`
  create schema auth;create schema upt_private;
  create function auth.uid() returns uuid language sql stable as $f$select '${actor}'::uuid$f$;
  create function public.upt_is_approved() returns boolean language sql stable as $f$select true$f$;
  create function public.upt_is_admin(uuid default auth.uid()) returns boolean language sql stable as $f$select true$f$;
  create table public.events(id uuid primary key,status text,start_at timestamptz);
  create table public.workplaces(id uuid primary key,event_id uuid,is_active boolean);
  insert into public.events values('${event}','published',now()+interval '1 day');
  insert into public.workplaces values('${workplace}','${event}',true),('${otherDesk}','${event}',true),('${thirdDesk}','${event}',true);
  create table upt_private.paper_token_tariffs(event_id uuid primary key);
  insert into upt_private.paper_token_tariffs values('${event}');
  create table upt_private.paper_register_bar_tiles(event_id uuid,workplace_id uuid,archived_at timestamptz);
  create table upt_private.own_register_merch_tiles(event_id uuid,workplace_id uuid,archived_at timestamptz);
  create function upt_private.sales_can_transact(uuid,uuid,uuid) returns boolean language sql stable as $f$select true$f$;
  create table public.inventory_items(id uuid primary key,event_id uuid not null,workplace_id uuid not null,
    name text,is_active boolean,sale_enabled boolean,sale_category text,sale_price_cents integer,
    available_quantity integer,total_quantity integer,updated_at timestamptz);
  create table public.sales_transactions(id uuid primary key default gen_random_uuid(),event_id uuid,workplace_id uuid,
    inventory_item_id uuid,seller_id uuid,transaction_type text,original_sale_id uuid,product_name text,sale_category text,
    quantity integer,unit_price_cents integer,payment_method text,notes text);
  create table public.inventory_movements(item_id uuid,event_id uuid,workplace_id uuid,actor_id uuid,
    movement_type text,quantity integer,notes text);
  create table upt_private.paper_register_events(event_id uuid primary key,mode text not null);
  create table upt_private.own_register_token_desks(event_id uuid,workplace_id uuid,enabled boolean,primary key(event_id,workplace_id));
  create table upt_private.own_register_merch_desks(event_id uuid,workplace_id uuid,enabled boolean,primary key(event_id,workplace_id));
  create table upt_private.paper_register_bars(event_id uuid,workplace_id uuid,enabled boolean,primary key(event_id,workplace_id));
  insert into public.inventory_items values
    ('${product}','${event}','${workplace}','Fictional token',true,true,'token',200,10,10,now()),
    ('${otherProduct}','${event}','${otherDesk}','Fictional merch',true,true,'merch',300,10,10,now()),
    ('${thirdProduct}','${event}','${thirdDesk}','Fictional third product',true,true,'merch',400,10,10,now());
 `)
 const prior=await text('supabase/migrations/20260928101805_inventory_sales_cash_register.sql')
 const start=prior.indexOf('create or replace function public.upt_sales_record(')
 const end=prior.indexOf('revoke all on function public.upt_sales_configure_item(',start)
 assert.ok(start>=0&&end>start)
 await db.exec(prior.slice(start,end))
 const base=await text('supabase/migrations/20261210164858_ordinary_staff_cashier.sql')
 const configStart=base.indexOf('create or replace function public.upt_own_register_configure(')
 const configStop=base.indexOf('create or replace function public.upt_own_register_admin_snapshot(',configStart)
 assert.ok(configStart>=0&&configStop>configStart)
 await db.exec(base.slice(configStart,configStop))
 const preimages=(await db.query(`select md5(pg_get_functiondef('public.upt_sales_record(uuid,integer,text)'::regprocedure)) as sale,md5(pg_get_functiondef('public.upt_sales_refund(uuid,integer,text)'::regprocedure)) as refund,md5(pg_get_functiondef('public.upt_own_register_configure(uuid,uuid,text,text,boolean)'::regprocedure)) as config`)).rows[0]
 assert.deepEqual(preimages,{sale:'8811e883fc3ab9773463e1a8f11f30cf',refund:'1149074a3ebccefbd763579afae84415',config:'04aac9e45403388ded1f6e374c646591'})
 const first=(await db.query(call,[product])).rows[0].id
 const candidate=await text('supabase/upgrades/candidates/20261211020000_production_legacy_sales_exclusive_register.sql')
 await db.exec('begin')
 try{
  await db.exec('alter function public.upt_sales_refund(uuid,integer,text) set statement_timeout to 2000')
  await assert.rejects(db.exec(candidate),/production_register_unreviewed_function_baseline/)
 }finally{await db.exec('rollback')}
 await db.exec(candidate)
 const state=async()=> (await db.query(`select
  (select available_quantity from public.inventory_items where id='${product}') as stock,
  (select count(*)::int from public.sales_transactions where workplace_id='${workplace}' and transaction_type='sale') as sales,
  (select count(*)::int from public.sales_transactions where workplace_id='${workplace}' and transaction_type='refund') as refunds,
  (select count(*)::int from public.inventory_movements where workplace_id='${workplace}') as moves`)).rows[0]
 assert.deepEqual(await state(),{stock:9,sales:1,refunds:0,moves:1})
 const configure=await db.connect(), oldSale=await db.connect(), rowProbe=await db.connect()
 const activate="select public.upt_own_register_configure($1,$2,'own','tokens',true)"
 await assert.rejects(db.query(activate,[event,workplace]),/own_register_legacy_activity_at_desk/)
 const sql=async(c,q,p)=>c.query(q,p)
 const pid= (await sql(oldSale,'select pg_backend_pid() as pid')).rows[0].pid
 const pendingLock=async (locktype,expectedPid)=>{
  for(let n=0;n<50;n++){
   if((await db.query('select 1 from pg_locks where pid=$1 and locktype=$2 and not granted',[expectedPid,locktype])).rowCount===1)return
   await setTimeout(10)
  }
  assert.fail('Expected a visible '+locktype+' lock wait')
 }
 await sql(configure,'begin')
 await sql(configure,activate,[event,otherDesk])
 const waiting=sql(oldSale,call,[otherProduct]).then(()=>null,e=>e)
 try{
  await pendingLock('advisory',pid)
  // The pending sale does not hold a stock row while waiting for configuration.
  await sql(rowProbe,'begin')
  await sql(rowProbe,'select id from public.inventory_items where id=$1 for update nowait',[otherProduct])
  await sql(rowProbe,'rollback')
  await sql(configure,'commit')
 }catch(error){await sql(configure,'rollback');throw error}
 assert.equal((await waiting)?.code,'55000')
 assert.deepEqual(await state(),{stock:9,sales:1,refunds:0,moves:1})
 const other=await db.query(call,[product])
 assert.ok(other.rows[0].id,'unrelated desks keep their legacy cashier')
 await db.query('select public.upt_sales_refund($1,1,null)',[first])
 assert.deepEqual(await state(),{stock:9,sales:2,refunds:1,moves:3})
 assert.deepEqual((await db.query("select available_quantity from public.inventory_items where id=$1",[otherProduct])).rows,[{available_quantity:10}])
 await assert.rejects(db.query('select public.upt_sales_refund($1,1,null)',[id(99)]),/Verkoop niet gevonden/)
 // Opposite order: a valid legacy sale wins, so configuration must not open
 // an own drawer on top of that newly committed legacy history.
 const cfgPid=(await sql(configure,'select pg_backend_pid() as pid')).rows[0].pid
 await sql(oldSale,'begin')
 await sql(oldSale,call,[thirdProduct])
 const competing=sql(configure,activate,[event,thirdDesk]).then(()=>null,e=>e)
 try{await pendingLock('advisory',cfgPid);await sql(oldSale,'commit')}
 catch(error){await sql(oldSale,'rollback');throw error}
 assert.match((await competing)?.message??'',/own_register_legacy_activity_at_desk/)
 assert.equal((await db.query('select count(*)::int as n from upt_private.own_register_token_desks where workplace_id=$1',[thirdDesk])).rows[0].n,0)

 await db.exec('begin isolation level repeatable read')
 try{await assert.rejects(db.query(call,[otherProduct]),{code:'40001'})}finally{await db.exec('rollback')}
 await db.exec('begin isolation level repeatable read')
 try{await assert.rejects(db.query(activate,[event,thirdDesk]),{code:'40001'})}finally{await db.exec('rollback')}
 console.log('PASS concurrent cutover: old sale waits before stock; one ledger only per enabled workplace; unrelated sale and original legacy refund preserved; stale snapshots denied')
}finally{await db.close()}
