import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {dirname,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {rehearseCandidateMigrationBatch} from './qa-candidate-migration-rollback.mjs'
import {readOperatorCatalogue} from '../lib/venue/operator-register-catalogue.ts'
import {signedStaffRegisterTransport,STAFF_REGISTER_RPC} from '../lib/venue/signed-staff-register-transport.ts'

const {PGlite,fixtureUsesServerExtensions}=await import(process.argv[2]?pathToFileURL(process.argv[2]).href:'@electric-sql/pglite')
const fullDormantAlignment=process.env.QA_COMPLETE_DORMANT_PRODUCTION_ALIGNMENT==='1'
const integratedDrawer=process.env.UPT_DISPOSABLE_ORDINARY_DRAWER_BROWSER==='1'
const fullOrdinaryCutover=process.env.QA_COMPLETE_ORDINARY_PRODUCTION_CUTOVER==='1'
assert.ok(!fullOrdinaryCutover||fullDormantAlignment,'ordinary proof requires the combined dormant bundle first')
const fixtureExtension=(integratedDrawer||fullOrdinaryCutover)&&fixtureUsesServerExtensions!==true?(await import(process.argv[2]?
 pathToFileURL(join(dirname(process.argv[2]),'contrib/btree_gist.js')).href:'@electric-sql/pglite/contrib/btree_gist')).btree_gist:null
const db=new PGlite(fixtureExtension?{extensions:{btree_gist:fixtureExtension}}:undefined)
const uuid=n=>`f0400000-0000-4000-8000-${String(n).padStart(12,'0')}`
const [staff,manager,another,event,ownTokens,ownBar,ownMerch,origShift,barShift,merchShift,session,otherEvent,otherDesk,preEvent,preDesk]=Array.from({length:15},(_,i)=>uuid(i+1))
const assignedAdmin=uuid(60)
const q=db.query.bind(db)
const single=async(sql,args)=>(await q(sql,args)).rows[0]?.value
const localActor=id=>q("select set_config('qa.uid',$1,false)",[id??''])
const guard=(station='tokens',desk=ownTokens,targetEvent=event,nextSession=session)=>
 single('select upt_private.own_register_lock_operator($1,$2,$3,$4) value',[station,targetEvent,desk,nextSession])
const lookup=(station='tokens',desk=ownTokens,nextSession=session,request=uuid(29))=>
 single('select upt_private.own_register_receipt_for_operator($1,$2,$3,$4,$5) value',[station,event,desk,nextSession,request])
const migration=name=>readFile(new URL('../supabase/migrations/'+name+'.sql',import.meta.url),'utf8')
const extract=(source,pattern)=>{
 const result=pattern.exec(source)?.[0]
 assert.ok(result,'canonical prior SQL missing')
 return result
}
try{
 await db.exec(`
 create role anon; create role authenticated; create role service_role;
 create schema auth; create schema upt_private; create schema supabase_migrations; create schema storage;
 create role upt_production_preflight login;
 create table storage.buckets(id text,public boolean,allowed_mime_types text[]);
 create table storage.objects(id integer);
 create table supabase_migrations.schema_migrations(version text primary key,name text, statements text[]);
 grant usage on schema supabase_migrations, storage to upt_production_preflight;
 grant select(version,name) on supabase_migrations.schema_migrations to upt_production_preflight;
 grant select(id,public,allowed_mime_types) on storage.buckets to upt_production_preflight;
 create function auth.uid() returns uuid language sql stable as $f$select nullif(current_setting('qa.uid',true),'')::uuid$f$;
 create table upt_private.app_owners(user_id uuid primary key);
 create table public.profiles (id uuid primary key,approved boolean,account_blocked boolean,role text default 'staff');
 create function public.upt_can_manage_administration() returns boolean language sql stable as $f$select auth.uid() in ('${manager}','${assignedAdmin}')$f$;
 create function public.upt_is_admin() returns boolean language sql stable as $f$select auth.uid()='${manager}'$f$;
 create table public.events(id uuid primary key,status text,start_at timestamptz,end_at timestamptz);
 create table public.workplaces(id uuid primary key,event_id uuid,is_active boolean,name text);
 create table public.shifts(id uuid primary key,user_id uuid,event_id uuid,workplace_id uuid,status text,response_status text,
  shift_kind text,scheduled_start timestamptz,scheduled_end timestamptz);
 create table public.event_members(event_id uuid,user_id uuid);
 create table public.work_sessions(id uuid primary key,user_id uuid,event_id uuid,shift_id uuid,status text,started_at timestamptz,ended_at timestamptz);
 create table public.workplace_transitions(id uuid primary key default gen_random_uuid(),work_session_id uuid,user_id uuid,
  from_workplace_id uuid,to_workplace_id uuid,transitioned_at timestamptz,confirmed_at timestamptz);
 create table public.upt_audit_logs(actor_id uuid,action text,entity_type text,entity_id uuid,metadata jsonb);
 create table public.inventory_items(id uuid primary key,event_id uuid,workplace_id uuid,is_active boolean,catalog_item_id uuid,name text,available_quantity integer,total_quantity integer,updated_at timestamptz not null default now());
 create table public.inventory_movements(id uuid primary key default gen_random_uuid(),item_id uuid not null,event_id uuid not null,
  workplace_id uuid not null,actor_id uuid not null,movement_type text not null check(movement_type='sold'),
  quantity integer not null check(quantity>0),notes text);
 grant usage on schema auth,upt_private to authenticated,anon,service_role;
 alter default privileges in schema upt_private grant select,insert,update,delete on tables to service_role;
 alter default privileges in schema upt_private grant execute on functions to service_role;
 insert into profiles(id,approved,account_blocked) values ('${staff}',true,false),('${another}',true,false),('${manager}',true,false),('${assignedAdmin}',true,false);
 update public.profiles set role='admin' where id='${manager}';
 insert into events values ('${event}','live',now()-interval '1 hour',now()+interval '1 hour'),
 ('${otherEvent}','live',now()-interval '1 hour',now()+interval '1 hour'),
 ('${preEvent}','draft',now()+interval '1 day',now()+interval '2 days');
 alter table public.events add column name text;
 update public.events set name='UPT-QA-REGISTER-'||id::text where id in ('${event}','${otherEvent}');
 insert into workplaces values ('${ownTokens}','${event}',true,'01'),('${ownBar}','${event}',true,'02'),
 ('${ownMerch}','${event}',true,'03'),('${otherDesk}','${otherEvent}',true,'04'),('${preDesk}','${preEvent}',true,'05');
 insert into shifts values
 ('${origShift}','${staff}','${event}','${ownTokens}','active','accepted','event',now()-interval '1 hour',now()+interval '1 hour'),
 ('${barShift}','${staff}','${event}','${ownBar}','scheduled','accepted','event',now()-interval '1 hour',now()+interval '1 hour'),
 ('${merchShift}','${staff}','${event}','${ownMerch}','confirmed','accepted','event',now()-interval '1 hour',now()+interval '1 hour');
 insert into work_sessions values ('${session}','${staff}','${event}','${origShift}','active',now()-interval '10 minutes',null);
 `)
 await db.exec(extract(await migration('20260924232314_uptilldawn_immutable_app_owner'),
  /create or replace function upt_private\.is_app_owner[\s\S]+?revoke all on function upt_private\.is_app_owner\(uuid\) from public, anon, authenticated;/))
 await db.exec(await migration('20261118095730_deny_blocked_in_central_approval_guard'))
 await db.exec(extract(await migration('20260927091501_canonical_live_workplace_status'),
  /create or replace function upt_private\.current_session_workplace[\s\S]+?from public,anon,authenticated;/))
 await db.exec(extract(await migration('20260922210724_uptilldawn_operational_security'),
  /CREATE OR REPLACE FUNCTION public\.upt_confirm_workplace_transition[\s\S]+?\$function\$\s*;/))
 if(!fullDormantAlignment)for(const name of ['20261204194000_admin_register_catalog','20261204201700_admin_register_global_templates',
  '20261204205200_register_saved_layout_library','20261204205400_register_link_layout_to_event_stock','20261204214500_admin_paper_token_tariffs'])await db.exec(await migration(name))
 const preflight=await readFile(new URL('./production-preflight-readonly.sql',import.meta.url),'utf8')
 await rehearseCandidateMigrationBatch({db,migration,preflight,event,staff,manager,localActor,fullDormantAlignment,fullOrdinaryCutover})
 if(!fullDormantAlignment){
 for(const name of ['20261205185000_dormant_own_register_receipts','20261205192000_private_own_register_settlement',
  '20261205195500_private_own_register_report','20261205232000_admin_own_register_report_read',
  '20261206000600_private_own_register_correction_evidence',
  '20261207232400_admin_own_receipt_evidence',
  '20261207235400_admin_register_review_intake',
  '20261208005200_admin_register_review_pages',
  '20261208012200_admin_register_review_disposition',
  '20261206080600_private_own_register_operator_catalogue','20261206174800_admin_eco_cup_tariff',
  '20261207032100_private_own_register_operator_photo'])await db.exec(await migration(name))
 const measurePreflight=async name=>(await q(preflight)).rows.find(row=>row.name===name)?.passed
 const measure=()=>measurePreflight('own_register_receipt_foundation_is_private')
 assert.equal(await measure(),false,'release requires an actual migration record')
 await q("insert into supabase_migrations.schema_migrations(version,name) values ('20261205185000','dormant_own_register_receipts')")
 assert.equal(await measure(),true)
 await db.exec('grant select on upt_private.own_register_receipts to service_role')
 assert.equal(await measure(),false,'preflight detects accidental service role grants')
 await db.exec('revoke select on upt_private.own_register_receipts from service_role')
 await db.exec('create role fixture_register_writer; grant fixture_register_writer to authenticated; grant insert on upt_private.own_register_receipts to fixture_register_writer')
 assert.equal(await measure(),false,'preflight also detects a write-only inherited grant')
 await db.exec('revoke fixture_register_writer from authenticated; drop owned by fixture_register_writer; drop role fixture_register_writer')

 await db.exec('grant execute on function upt_private.own_register_receipt_for_operator(text,uuid,uuid,uuid,uuid) to authenticated')
 assert.equal(await measure(),false,'preflight detects accidentally exposed recovery helper')
 await db.exec('revoke execute on function upt_private.own_register_receipt_for_operator(text,uuid,uuid,uuid,uuid) from authenticated')
 assert.equal(await measure(),true)
 await db.exec('grant execute on function upt_private.own_register_signed_staff() to authenticated')
 assert.equal(await measure(),false,'preflight also detects a grant to the signed-account gate')
 await db.exec('revoke execute on function upt_private.own_register_signed_staff() from authenticated')
 assert.equal(await measure(),true)
 assert.equal(await single('select count(*)::int value from upt_private.own_register_receipts'),0)
 for(const role of ['authenticated','anon','service_role']){
  await db.exec('set role '+role)
  await assert.rejects(guard(),{code:'42501'})
  await assert.rejects(lookup(),{code:'42501'})
  await assert.rejects(q('select id from upt_private.own_register_receipts'),{code:'42501'})
  await db.exec('reset role')
 }
 await localActor(manager)
 await assert.rejects(q("select public.upt_own_register_configure($1,$2,'own','bar',true)",[preEvent,preDesk]),{message:'own_register_checkout_not_available'})
 await assert.rejects(guard(),{code:'42501'})
 await localActor(staff)
 await assert.rejects(guard(),{code:'42501'})
 await q("insert into upt_private.paper_register_events(event_id,mode) values ($1,'own'),($2,'eventpay')",[event,otherEvent])
 await q('insert into upt_private.paper_token_tariffs values ($1,200,5,true,1000,ARRAY[200,500,1000],1,$2,now())',[event,manager])
 await q('insert into upt_private.own_register_token_desks(event_id,workplace_id) values ($1,$2),($3,$4)',[event,ownTokens,otherEvent,otherDesk])
 await q('insert into upt_private.paper_register_bars values ($1,$2,false)',[event,ownBar])
 await q('insert into upt_private.own_register_merch_desks values ($1,$2,false)',[event,ownMerch])
 await assert.rejects(guard(),{code:'42501'})
 // Enable only synthetic rows by trusted fixture owner, not through an app role.
 await db.exec('update upt_private.own_register_token_desks set enabled=true;update upt_private.paper_register_bars set enabled=true;update upt_private.own_register_merch_desks set enabled=true')
 assert.equal(await guard(),staff)
 // An admin or responsible account must not settle just because an otherwise
 // valid shift remains assigned (for example after a staff role change).
 for(const role of ['admin','responsible_lead']){
  await q('update public.profiles set role=$2 where id=$1',[staff,role])
  await assert.rejects(guard(),{code:'42501'},'ordinary signed staff required even with an active session')
 }
 await q('update public.profiles set role=$2 where id=$1',[staff,'staff'])
 assert.equal(await guard(),staff)
 await q('insert into upt_private.app_owners(user_id) values ($1)',[staff])
 await assert.rejects(guard(),{code:'42501'},'Maker preview cannot be treated as ordinary staff')
 await q('delete from upt_private.app_owners where user_id=$1',[staff])
 await q('update public.profiles set approved=false where id=$1',[staff])
 await assert.rejects(guard(),{code:'42501'})
 await q('update public.profiles set approved=true where id=$1',[staff])
 await assert.rejects(guard('tokens',otherDesk,otherEvent),{code:'42501'})
 await assert.rejects(guard('bar',ownBar),{code:'42501'})
 await q('insert into upt_private.paper_register_bars values ($1,$2,false)',[event,ownTokens])
 await assert.rejects(guard(),{code:'42501'})
 await q('delete from upt_private.paper_register_bars where workplace_id=$1',[ownTokens])
 await q("insert into public.work_sessions values ($1,$2,$3,$4,'active',now(),null)",[uuid(28),staff,event,origShift])
 await assert.rejects(guard(),{code:'42501'})
 await q('delete from public.work_sessions where id=$1',[uuid(28)])

 const seed=(station,desk,request,owed,cash,issued,used)=>single(`insert into upt_private.own_register_receipts
  (event_id,workplace_id,work_session_id,operator_id,station,request_id,original_cents,cash_cents,issued_vouchers,redeemed_half_units,operation_lines)
  values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'[{"quantity":1}]') returning id value`,
  [event,desk,session,staff,station,request,owed,cash,issued,used])
 const request=uuid(29)
 await seed('tokens',ownTokens,request,1000,1000,5,0)
 await assert.rejects(seed('tokens',ownTokens,request,1000,1000,5,0),{code:'23505'})
 await assert.rejects(seed('bar',ownBar,request,100,100,0,9),{code:'23514'})
 const barReceipt=await seed('bar',ownBar,request,0,0,0,9)
 await assert.rejects(seed('merch',ownMerch,request,1238,1238,0,0),{code:'23514'})
 await assert.rejects(seed('merch',ownMerch,request,4,0,0,0),{code:'23514'})
 const merchReceipt=await seed('merch',ownMerch,request,1238,1240,0,0)
 await q('select public.upt_confirm_workplace_transition($1,$2)',[session,ownBar])
 await assert.rejects(guard(),{code:'42501'})
 assert.equal(await guard('bar',ownBar),staff)
 await q("update public.shifts set response_status='declined' where id=$1",[barShift])
 await assert.rejects(guard('bar',ownBar),{code:'42501'})
 await q('update public.workplaces set is_active=false where id=$1',[ownMerch])
 await q('select public.upt_confirm_workplace_transition($1,$2)',[session,ownMerch])
 await assert.rejects(guard('merch',ownMerch),{code:'42501'})
 await q('update public.workplaces set is_active=true where id=$1',[ownMerch])
 assert.equal(await guard('merch',ownMerch),staff)
 const saved=await lookup('merch',ownMerch)
 assert.equal(saved.receiptId,merchReceipt)
 assert.equal(saved.originalCents,1238)
 assert.equal(saved.cashCents,1240)
 assert.equal((await lookup('bar',ownBar)).receiptId,barReceipt)
 assert.equal(await lookup('bar',ownBar,uuid(100)),null)
 await q("update public.work_sessions set ended_at=now(),status='completed' where id=$1",[session])
 await assert.rejects(guard('merch',ownMerch),{code:'42501'})
 assert.deepEqual(await lookup('merch',ownMerch),saved,'read after end of original shift, no new booking')
 await localActor(manager)
 assert.equal(await lookup('merch',ownMerch),null)
 await localActor(another)
 assert.equal(await lookup('merch',ownMerch),null)
 await localActor(staff)
 await q('update public.profiles set account_blocked=true where id=$1',[staff])
 assert.equal(await lookup('merch',ownMerch),null)
 assert.equal(await single("select count(*)::int value from pg_proc where pronamespace='public'::regnamespace and proname in ('upt_own_register_lock_operator','upt_own_register_receipt_for_operator','upt_paper_bar_checkout')"),0)
 assert.equal(await single('select count(*)::int value from public.inventory_items'),0)
 console.log('Private dormant register storage: exact signed workplace transfers, no app grants, cash/bonnetjes constraints, receipts survive shift end, release preflight rejects exposure.')
 // Test all three actual candidate-only writer paths using synthetic rows.
 const lines=x=>JSON.stringify(x)
 const book=(station,desk,request,received,tiles,revision=null,halves=null)=>single(
  'select upt_private.settle_own_register_checkout($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9) value',
  [station,event,desk,session,request,received,lines(tiles),revision,halves])
 const closeUnbooked=(station,desk,request,clear,workSession=session)=>single(
  'select upt_private.close_own_register_unbooked_request($1,$2,$3,$4,$5,$6) value',
  [station,event,desk,workSession,request,clear])
 const unbooked=(station,desk,request,workSession=session)=>single(
  'select upt_private.own_register_unbooked_for_operator($1,$2,$3,$4,$5) value',
  [station,event,desk,workSession,request])
 const verify=assert.rejects
 const writerMeasure=()=>measurePreflight('own_register_settlement_remains_private')
 assert.equal(await writerMeasure(),false)
 await q("insert into supabase_migrations.schema_migrations(version,name) values ('20261205192000','private_own_register_settlement')")
 assert.equal(await writerMeasure(),true)
 await db.exec('grant select on upt_private.own_register_request_outcomes to authenticated')
 assert.equal(await writerMeasure(),false,'the outcome marker must not be directly readable')
 await db.exec('revoke select on upt_private.own_register_request_outcomes from authenticated')
 await db.exec('grant execute on function upt_private.close_own_register_unbooked_request(text,uuid,uuid,uuid,uuid,boolean) to authenticated')
 assert.equal(await writerMeasure(),false,'the private close operation must not be exposed')
 await db.exec('revoke execute on function upt_private.close_own_register_unbooked_request(text,uuid,uuid,uuid,uuid,boolean) from authenticated')
 assert.equal(await writerMeasure(),true)
 for(const role of ['authenticated','anon','service_role']){
  await db.exec('set role '+role)
  await verify(book('tokens',ownTokens,uuid(50),1000,[{amountCents:1000,quantity:1}],1),{code:'42501'})
  await verify(closeUnbooked('tokens',ownTokens,uuid(72),true),{code:'42501'})
  await verify(unbooked('tokens',ownTokens,uuid(72)),{code:'42501'})
  await db.exec('reset role')
 }
 await q("update public.profiles set account_blocked=false where id=$1",[staff])
 await q("update public.work_sessions set ended_at=null,status='active' where id=$1",[session])
 await q("update public.shifts set response_status='accepted' where id=$1",[barShift])
 const exerciseOrdinary=process.env.UPT_DISPOSABLE_STAFF_OPERATIONAL_UI==='1'
 if(exerciseOrdinary){
  await db.exec(await migration('20261210164858_ordinary_staff_cashier'))
  await db.exec('begin')
  try{
   await q("update public.events set name='Ordinary register' where id=$1",[event])
   await db.exec('set local role authenticated')
   const read=(command,requestId=null)=>single(
    "select public.upt_own_register_staff_operational($1,'merch',$2,$3,$4,$5) value",[command,event,ownMerch,session,requestId])
   const found=await single("select public.upt_own_register_staff_operational('discover') value")
   assert.equal(found.station,'merch')
   assert.equal((await read('receipt',request)).receipt.receiptId,merchReceipt)
   assert.ok((await read('shift-summary')).totals)
  }finally{await db.exec('rollback')}
  console.log('Ordinary Staff SQL: signed discovery, shift totals and receipt recovery with only normal tracked migrations.')
 }
 if(integratedDrawer){
  await db.exec('begin')
  try{
   if(!exerciseOrdinary)await db.exec(await migration('20261210164858_ordinary_staff_cashier'))
   await q("update public.events set name='Ordinary drawer fixture',end_at='2098-01-01T00:00:00Z' where id=$1",[event])
   await q("update public.events set name='External mode fixture' where id=$1",[otherEvent])
   for(const name of ['20261210203200_ordinary_cash_drawer_windows','20261210203600_ordinary_cash_drawer_confirmation',
     '20261210205000_ordinary_cash_drawer_listing','20261210212000_ordinary_cash_drawer_activation']){
    await db.exec(await readFile(new URL('../supabase/upgrades/candidates/'+name+'.sql',import.meta.url),'utf8'))
   }
   const {checkOrdinaryDrawerSqlBrowser}=await import('../tests/qa-ordinary-drawer-sql-browser.mjs')
   await checkOrdinaryDrawerSqlBrowser({db,q,single,localActor,uuid,event,otherEvent,otherDesk,ownTokens,staff,another,manager,session})
  }finally{await db.exec('rollback')}
 }
 const legacyBefore=await lookup('merch',ownMerch,session,request)
 await db.exec(await readFile(new URL('../supabase/upgrades/candidates/20261210125000_private_register_receipt_shift_evidence.sql',import.meta.url),'utf8'))
 assert.equal(await measure(),false,'schema is not accepted before recording the migration')
 await q("insert into supabase_migrations.schema_migrations(version,name) values ('20261210125000','private_register_receipt_shift_evidence')")
 assert.equal(await measure(),true)
 assert.equal(await writerMeasure(),true)
 await db.exec('grant execute on function upt_private.own_register_lock_operator_evidence(text,uuid,uuid,uuid) to authenticated')
 assert.equal(await measure(),false,'a grant on the new helper would block a release')
 await db.exec('revoke execute on function upt_private.own_register_lock_operator_evidence(text,uuid,uuid,uuid) from authenticated')
 assert.equal(await measure(),true)
 assert.equal(await single('select count(*)::int value from upt_private.own_register_receipts where scheduled_shift_id is not null'),0,'no historical backfill')
 assert.deepEqual(await lookup('merch',ownMerch,session,request),legacyBefore,'historical receipt still has the same recovery payload')
 const shiftCash=(station,desk,shift,targetEvent=event)=>single(
   'select upt_private.own_register_cash_shift_evidence($1,$2,$3,$4) value',[targetEvent,desk,station,shift])
 await verify(shiftCash('merch',ownMerch,merchShift),{code:'42501'})
 await localActor(manager)
 const legacyCash=await shiftCash('merch',ownMerch,merchShift)
 assert.deepEqual(legacyCash,{status:'unattributed-history',eventId:event,workplaceId:ownMerch,station:'merch',
   scheduledShiftId:merchShift,attributedReceiptCount:0,attributedBookedCashCents:0})
 for(const args of [['bar',ownBar,barShift],['merch',ownMerch,origShift],['merch',otherDesk,merchShift],
    ['tokens',ownTokens,origShift,otherEvent],['merch',ownMerch,null]]){
  await verify(shiftCash(...args),{code:'42501'})
 }
 await localActor(assignedAdmin)
 await verify(shiftCash('merch',ownMerch,merchShift),{code:'42501'})
 await localActor(staff)
 for(const role of ['authenticated','anon','service_role']){
  assert.equal(await single("select has_function_privilege($1,'upt_private.own_register_lock_operator_evidence(text,uuid,uuid,uuid)','execute') value",[role]),false)
  assert.equal(await single("select has_function_privilege($1,'upt_private.own_register_cash_shift_evidence(uuid,uuid,text,uuid)','execute') value",[role]),false)
  assert.equal(await single("select has_function_privilege($1,'upt_private.own_register_confirm_cash_shift_closeout(uuid,uuid,text,uuid,uuid,text,integer,integer,boolean)','execute') value",[role]),false)
  assert.equal(await single("select has_table_privilege($1,'upt_private.own_register_cash_shift_closeouts','select,insert,update,delete') value",[role]),false)
 }
 await q('delete from upt_private.own_register_receipts where event_id=$1',[event])
 // A fixture owner can prepare compatible stock/cash, never through an app account.
 const cola=uuid(41),shirt=uuid(42),hat=uuid(43),colaTile=uuid(44),shirtTile=uuid(45),hatTile=uuid(46),foreignTile=uuid(47)
 await q('insert into public.inventory_items(id,event_id,workplace_id,is_active,name,available_quantity,total_quantity) values ($1,$2,$3,true,$4,3,3),($5,$2,$6,true,$7,2,2),($8,$2,$6,true,$9,1,1)',
  [cola,event,ownBar,'Cola',shirt,ownMerch,'Shirt',hat,'Hat'])
 await q("insert into upt_private.paper_register_bar_tiles(id,event_id,workplace_id,inventory_item_id,menu,label,voucher_price) values ($1,$2,$3,$4,'softs','Cola',2)",[colaTile,event,ownBar,cola])
 await q("insert into upt_private.own_register_merch_tiles(id,event_id,workplace_id,inventory_item_id,menu,label,price_cents) values ($1,$2,$3,$4,'t-shirts','Shirt',1238),($5,$2,$3,$6,'accessories','Hat',997)",[shirtTile,event,ownMerch,shirt,hatTile,hat])
 await q('select public.upt_confirm_workplace_transition($1,$2)',[session,ownTokens])
 const catalogue=async(station,desk,targetEvent=event,nextSession=session)=>{
  const raw=await single('select upt_private.own_register_operator_catalogue($1,$2,$3,$4) value',[station,targetEvent,desk,nextSession])
  const parsed=readOperatorCatalogue({station,eventId:targetEvent,workplaceId:desk,workSessionId:nextSession},raw)
  assert.ok(parsed,'the client adapter accepts only the confirmed exact database shape')
  return parsed
 }
 const testJpeg='/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAcFBQYFBAcGBgYIBwcICxILCwoKCxYPEA0SGhYbGhkWGRgcICgiHB4mHhgZIzAkJiorLS4tGyIyNTEsNSgsLSz/2wBDAQcICAsJCxULCxUsHRkdLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCwsLCz/wAARCAAMAAwDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABQb/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCSAvRD/9k='
 const photoProof=process.env.UPT_DISPOSABLE_STAFF_PHOTOS==='1'
 const beforePhoto=process.env.UPT_DISPOSABLE_STAFF_PHOTOS_BEFORE==='1'
 const saveTilePhoto=(station,tile)=>q('update upt_private.'+(station==='bar'?'paper_register_bar_tiles':'own_register_merch_tiles')+
  " set admin_photo=decode($1,'base64') where id=$2",[testJpeg,tile])
 const runPhotoChecks=async(station,desk,tile,foreign)=>{
  const photoScope={...scopeFor(station,desk),tileId:tile}
  const tiles=station==='bar'?'paper_register_bar_tiles':'own_register_merch_tiles'
  const otherTiles=station==='bar'?'own_register_merch_tiles':'paper_register_bar_tiles'
  await saveTilePhoto(station,tile)
  await saveTilePhoto(station==='bar'?'merch':'bar',foreign)
  try{
   assert.equal((await signedTransportBackend.catalogue(scopeFor(station,desk))).tiles.find(x=>x.id===tile)?.hasPhoto,true)
   const result=await signedTransportBackend.photo(photoScope)
   assert.deepEqual(result,{...photoScope,jpeg:testJpeg})
   assert.equal(await signedTransportBackend.photo({...photoScope,tileId:foreign}),null)
   for(const changed of [{workplaceId:otherDesk},{eventId:otherEvent},{workSessionId:uuid(98)},{station:'tokens'}]){
    await assert.rejects(signedTransportBackend.photo({...photoScope,...changed}),/unavailable/)
   }
   await q('update upt_private.'+tiles+' set archived_at=now() where id=$1',[tile])
   try{assert.equal(await signedTransportBackend.photo(photoScope),null)}
   finally{await q('update upt_private.'+tiles+' set archived_at=null where id=$1',[tile])}
   await localActor(another)
   try{await assert.rejects(signedTransportBackend.photo(photoScope),/unavailable/)}
   finally{await localActor(staff)}
  }finally{
   await q('update upt_private.'+tiles+' set admin_photo=null where id=$1',[tile])
   await q('update upt_private.'+otherTiles+' set admin_photo=null where id=$1',[foreign])
  }
 }
 const discover=()=>single('select upt_private.own_register_current_operator_scope() value')
 const scopeFor=(station,workplaceId)=>({station,eventId:event,workplaceId,workSessionId:session})
 const catalogPreflight=()=>measurePreflight('own_register_operator_catalogue_is_private')
 const photoPreflight=()=>measurePreflight('own_register_operator_photo_remains_private')
 const ordinarySignature='public.upt_own_register_staff_operational(text,text,uuid,uuid,uuid,uuid,integer,jsonb,integer,integer,boolean)'
 if(exerciseOrdinary){
  const configure=(station,enabled)=>q("select public.upt_own_register_configure($1,$2,'own',$3,$4)",[preEvent,preDesk,station,enabled])
  const setupSnapshot=()=>single('select public.upt_own_register_admin_snapshot($1,$2) value',[preEvent,preDesk])
  await localActor(staff)
  await assert.rejects(configure('tokens',false),{message:'own_register_not_authorized'})
  await localActor(manager)
  assert.equal((await setupSnapshot()).checkoutEnabled,null)
  await assert.rejects(configure('tokens',true),{message:'own_register_tariff_required'})
  await q('select public.upt_admin_paper_token_tariff_save($1,200,5,false,1000,array[200,500,1000,2000,5000],0)',[preEvent])
  await assert.rejects(configure('bar',true),{message:'own_register_tiles_required'})
  await assert.rejects(configure('merch',true),{message:'own_register_tiles_required'})
  await configure('tokens',false)
  assert.deepEqual(await setupSnapshot().then(({station,checkoutEnabled,tariffReady,canEdit})=>({station,checkoutEnabled,tariffReady,canEdit})),
   {station:'tokens',checkoutEnabled:false,tariffReady:true,canEdit:false})
  await configure('tokens',true)
  assert.equal((await setupSnapshot()).checkoutEnabled,true)
  await assert.rejects(configure('bar',false),{message:'own_register_station_conflict'})
  await configure('tokens',false)
  assert.equal((await setupSnapshot()).checkoutEnabled,false)
  await assert.rejects(q("select public.upt_own_register_configure($1,$2,'own','tokens',true)",[event,ownTokens]),{message:'own_register_closed_configuration'})
  await localActor(staff)
  console.log('Ordinary setup: signed admin-only prepared and activated Tokens, safe tariff and tile guards, exclusive station, disabled again.')
  for(const [role,allowed] of [['authenticated',true],['anon',false],['service_role',false]])
   assert.equal(await single('select has_function_privilege($1,$2,\'execute\') value',[role,ordinarySignature]),allowed)
 }
 const transportSignature='public.upt_own_register_staff_transport(text,text,uuid,uuid,uuid,uuid,integer,jsonb,integer,integer,boolean)'
 const transportKeys=['p_command','p_station','p_event','p_workplace','p_session','p_request','p_received','p_tiles','p_tariff','p_half_pieces','p_tender_clear']
 const invokeTransport=(args,operational=false)=>single('select public.upt_own_register_staff_'+(operational?'operational':'transport')+'($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11) value',
   transportKeys.map(key=>key==='p_tiles'&&args[key]!=null?JSON.stringify(args[key]):args[key]??null))
 const asSignedTransport=async(role,args,operational=false)=>{
  await db.exec('begin')
  try{
   await db.exec('set local role '+role)
   const result=await invokeTransport(args,operational)
   await db.exec('commit')
   return result
  }catch(error){await db.exec('rollback');throw error}
 }
 // Mirror one PostgREST RPC operation per signed database transaction. A
 // disposable test grant is separate from the migrations and live runtime.
 let transportQueue=Promise.resolve()
 function onTransportConnection(action){
  const pending=transportQueue.then(action)
  transportQueue=pending.then(()=>{},()=>{})
  return pending
 }
 // Browser HTTP requests and exact ledger probes share one synthetic SQL
 // connection. A probe must wait until the signed transaction has reset its
 // role; never make the probes pass by granting private table access.
 const operationalBrowserBackend=signedStaffRegisterTransport((name,args)=>{
  assert.equal(name,STAFF_REGISTER_RPC)
  return onTransportConnection(()=>asSignedTransport('authenticated',args,true))
   .then(data=>({data,error:null}),error=>({data:null,error:{code:error.code}}))
 })
 const runStaffBrowser=async(exercise,{inspect,lookup,resetCase,...options})=>{
  const exerciseSigned=()=>exercise({
   ...options,inspect:()=>onTransportConnection(inspect),
   ...(exerciseOrdinary?{privateBackend:operationalBrowserBackend}:{}),
   ...(lookup?{lookup:(...args)=>onTransportConnection(()=>lookup(...args))}:{}),
   ...(resetCase?{resetCase:receipt=>onTransportConnection(()=>resetCase(receipt))}:{}),
  })
  if(!exerciseOrdinary)return exerciseSigned()
  assert.equal(await asSignedTransport('authenticated',{p_command:'discover'},true),null,'fixture marker cannot appear in the ordinary cashier')
  await q("update public.events set name='Ordinary local event' where id=$1",[event])
  try{return await exerciseSigned()}
  finally{await q("update public.events set name='UPT-QA-REGISTER-'||id::text where id=$1",[event])}
 }

 const signedTransportBackend=signedStaffRegisterTransport((name,args)=>{
  assert.equal(name,STAFF_REGISTER_RPC)
  const pending=onTransportConnection(()=>asSignedTransport('authenticated',args))
  return pending.then(data=>({data,error:null}),error=>({data:null,error:{code:error.code}}))
 })

 assert.equal(await catalogPreflight(),false,'the source requires migration provenance')
 await q("insert into supabase_migrations.schema_migrations(version,name) values ('20261206080600','private_own_register_operator_catalogue')")
 assert.equal(await catalogPreflight(),true)
 assert.equal(await photoPreflight(),false,'source requires photo migration provenance')
 await q("insert into supabase_migrations.schema_migrations(version,name) values ('20261207032100','private_own_register_operator_photo')")
 assert.equal(await photoPreflight(),true)
 await db.exec('grant execute on function upt_private.own_register_operator_photo(text,uuid,uuid,uuid,uuid) to authenticated')
 assert.equal(await photoPreflight(),false,'release gate detects granting private photos')
 await db.exec('revoke execute on function upt_private.own_register_operator_photo(text,uuid,uuid,uuid,uuid) from authenticated')
 assert.equal(await photoPreflight(),true)
 await db.exec('grant execute on function upt_private.own_register_operator_catalogue(text,uuid,uuid,uuid) to authenticated')
 assert.equal(await catalogPreflight(),false,'release gate detects an accidental grant')
 await db.exec('revoke execute on function upt_private.own_register_operator_catalogue(text,uuid,uuid,uuid) from authenticated')
 assert.equal(await catalogPreflight(),true)
 await db.exec('grant execute on function upt_private.own_register_current_operator_scope() to authenticated')
 assert.equal(await catalogPreflight(),false,'release gate detects an accidental discovery grant')
 await db.exec('revoke execute on function upt_private.own_register_current_operator_scope() from authenticated')
 assert.equal(await catalogPreflight(),true)
 for(const role of ['authenticated','anon','service_role']){
  await db.exec('set role '+role)
  await verify(catalogue('tokens',ownTokens),{code:'42501'})
  await verify(discover(),{code:'42501'})
  await verify(single('select upt_private.own_register_operator_photo($1,$2,$3,$4,$5) value',['bar',event,ownBar,session,colaTile]),{code:'42501'})
  await db.exec('reset role')
 }
 assert.equal(await single('select count(*)::int value from upt_private.own_register_transport_release'),0)
 await localActor(staff)
 for(const role of ['authenticated','anon','service_role']){
  await verify(asSignedTransport(role,{p_command:'discover'}),{code:'42501',message:'permission denied for function upt_own_register_staff_transport'})
 }
 await db.exec('grant update on upt_private.own_register_transport_release to authenticated')
 assert.equal(await catalogPreflight(),false,'release gate catches attempts to give app users the switch')
 await db.exec('revoke update on upt_private.own_register_transport_release from authenticated')
 await db.exec('grant execute on function '+transportSignature+' to authenticated')
 assert.equal(await catalogPreflight(),false,'dispatcher permission is detected even with the switch still off')
 await verify(asSignedTransport('authenticated',{p_command:'discover'}),{code:'42501',message:'own_register_transport_unavailable'})
 await q('insert into upt_private.own_register_transport_release(singleton) values(true)')
 await verify(asSignedTransport('authenticated',{p_command:'discover'}),{code:'42501',message:'own_register_transport_unavailable'})
 await verify(q('update upt_private.own_register_transport_release set enabled=true'),{code:'23514'})
 const setRehearsal=async()=>{
  await q(`update upt_private.own_register_transport_release
   set enabled=true,test_event_id=$1,test_operator_id=$2,starts_at=statement_timestamp(),expires_at=statement_timestamp()+interval '1 hour'`,[event,staff])
 }
 await setRehearsal()
 await q("update public.events set name='Other event name' where id=$1",[event])
 await verify(asSignedTransport('authenticated',{p_command:'discover'}),{code:'42501',message:'own_register_transport_unavailable'})
 await q("update public.events set name='UPT-QA-REGISTER-'||id::text where id=$1",[event])
 await verify(q("update upt_private.own_register_transport_release set expires_at='infinity'"),{code:'23514'})
 await q(`update upt_private.own_register_transport_release
  set starts_at=statement_timestamp()-interval '2 hours',expires_at=statement_timestamp()-interval '1 hour'`)
 await verify(asSignedTransport('authenticated',{p_command:'discover'}),{code:'42501',message:'own_register_transport_unavailable'})
 await setRehearsal()
 await q('update upt_private.own_register_transport_release set test_event_id=$1',[otherEvent])
 assert.equal(await asSignedTransport('authenticated',{p_command:'discover'}),null)
 await setRehearsal()
 for(const role of ['anon','service_role']){
  await verify(asSignedTransport(role,{p_command:'discover'}),{code:'42501',message:'permission denied for function upt_own_register_staff_transport'})
 }
 await localActor(null)
 await verify(asSignedTransport('authenticated',{p_command:'discover'}),{code:'42501',message:'own_register_transport_unavailable'})
 await localActor(staff)
 await q("update public.profiles set role='admin' where id=$1",[staff])
 await verify(asSignedTransport('authenticated',{p_command:'discover'}),{code:'42501',message:'own_register_transport_unavailable'})
 await q("update public.profiles set role='staff' where id=$1",[staff])
 // Optional end-to-end Worker HTTP proof. Only this fixture binds the
 // verified synthetic Supabase request to the disposable signed transaction.
 const disposable=process.env.UPT_DISPOSABLE_STAFF_SIGNED_HTTP==='disposable-packed'
 const packed=disposable||process.env.UPT_DISPOSABLE_STAFF_SIGNED_HTTP==='packed'
 const packedStations=[]
 const httpFixture=(packed||process.env.UPT_DISPOSABLE_STAFF_SIGNED_HTTP==='1')?
  await import('../modern/tests/staff-register-http-fixture.mjs'):null
 async function throughNativeHttp(station,desk,requestId,body){
  if(!httpFixture)return book(station,desk,requestId,
   station==='bar'?body.receivedHalfUnits:body.receivedCents,body.tiles,body.tariffRevision??null,body.receivedHalfPieces??null)
  let original=null,checkoutCalls=0
  const scope=scopeFor(station,desk)
  const ref={...scope,requestId}
  await httpFixture.withSignedStaffWorker({actor:staff,testEvent:event,packed,disposable,
   lookupIdentity:()=>[{id:staff,role:'staff',effective_role:'staff',approved:true,account_blocked:false,is_owner:false}],
   replayRpc:async args=>{
    const result=await asSignedTransport('authenticated',args)
    if(args.p_command==='checkout'){checkoutCalls++;original=result;throw new TypeError('SQL committed; response lost')}
    return result
   },
  },async({call,calls})=>{
   if(packed){
    const wrongOrigin=await call('active-register',{origin:'https://crew.uptilldawn.workers.dev'})
    assert.equal(wrongOrigin.status,503)
    assert.deepEqual(await wrongOrigin.json(),{error:'runtime_scope_denied'})
    assert.equal((await call('active-register',{cookies:''})).status,401)
    assert.deepEqual(calls,[],'wrong origin and anonymous requests never reach the database')
   }
   assert.deepEqual(await (await call('active-register')).json(),scope)
   const scoped=await call('catalogue?'+new URLSearchParams(scope))
   assert.equal(scoped.status,200)
   assert.ok(readOperatorCatalogue(scope,await scoped.json()))
   const denied=await call('catalogue?'+new URLSearchParams({...scope,workplaceId:otherDesk}))
   assert.equal(denied.status,503)
   if(station!=='tokens'){
    const tile=station==='bar'?colaTile:shirtTile
    const table=station==='bar'?'paper_register_bar_tiles':'own_register_merch_tiles'
    await saveTilePhoto(station,tile)
    try{
     const path='tile-photo?'+new URLSearchParams({...scope,tileId:tile})
     const image=await call(path)
     assert.equal(image.status,200)
     assert.equal(image.headers.get('content-type'),'image/jpeg')
     assert.equal(image.headers.get('cache-control'),'private, no-store')
     assert.equal(Buffer.from(await image.arrayBuffer()).toString('base64'),testJpeg)
     const unrelated=station==='bar'?shirtTile:colaTile
     assert.equal((await call('tile-photo?'+new URLSearchParams({...scope,tileId:unrelated}))).status,404)
     assert.equal((await call(path,{cookies:''})).status,401)
    }finally{await q('update upt_private.'+table+' set admin_photo=null where id=$1',[tile])}
   }
   const zero=await call('shift-summary?'+new URLSearchParams(scope))
   assert.equal(zero.status,200)
   const baseline=(await zero.json()).totals
   const otherStation=station==='bar'?'merch':'bar'
   assert.equal((await call('shift-summary?'+new URLSearchParams({...scope,station:otherStation}))).status,503)
   if(station==='bar'){
    const missingQuote={...ref,...body,requestId:uuid(63),tiles:body.tiles.map(({tileId,quantity})=>({tileId,quantity}))}
    const callsBefore=calls.length
    const response=await call('checkout',{body:missingQuote})
    assert.equal(response.status,400)
    assert.ok(calls.slice(callsBefore).every(path=>path.endsWith('/upt_current_session_context')),
     'an approved session may be read, but malformed bar lines never reach the checkout RPC')
   }
   if(station==='merch'){
    const stale={...ref,requestId:uuid(64)}
    const {tileId,unitCents}=body.tiles[0]
    await q("update upt_private.own_register_merch_tiles set price_cents=$2 where id=$1",[tileId,unitCents+1])
    try{
     const rejected=await call('checkout',{body:{...stale,...body}})
     assert.equal(rejected.status,503)
     assert.deepEqual(await rejected.json(),{status:'unavailable'})
     assert.equal(checkoutCalls,0,'stale product prices may not book in the signed runtime')
     const evidence=await call('receipt?'+new URLSearchParams(stale))
     assert.equal(evidence.status,200)
     assert.deepEqual(await evidence.json(),{status:'absent'})
     const unchanged=await call('shift-summary?'+new URLSearchParams(scope))
     assert.deepEqual(await unchanged.json(),{...scope,totals:baseline})
    }finally{await q("update upt_private.own_register_merch_tiles set price_cents=$2 where id=$1",[tileId,unitCents])}
   }
   const lost=await call('checkout',{body:{...ref,...body}})
   assert.equal(lost.status,503)
   assert.deepEqual(await lost.json(),{status:'unavailable'})
   assert.ok(original?.receiptId)
   const recovered=await call('receipt?'+new URLSearchParams(ref))
   assert.equal(recovered.status,200)
   assert.deepEqual(await recovered.json(),{status:'found',receipt:original})
   assert.equal(checkoutCalls,1)
   const after=await call('shift-summary?'+new URLSearchParams(scope))
   assert.equal(after.status,200)
   assert.deepEqual(await after.json(),{...scope,totals:{
    receiptCount:baseline.receiptCount+1,
    originalCashSalesCents:baseline.originalCashSalesCents+original.originalCents,
    bookedCashCents:baseline.bookedCashCents+original.cashCents,
    issuedHalfUnits:baseline.issuedHalfUnits+(original.issuedVouchers??0)*2,
    redeemedHalfUnits:baseline.redeemedHalfUnits+(original.redeemedHalfUnits??0),
   }})
   if(disposable){
    // Expire only the synthetic release while this exact Worker stays running.
    await q(`update upt_private.own_register_transport_release
     set starts_at=statement_timestamp()-interval '2 hours',expires_at=statement_timestamp()-interval '1 hour'`)
    try{
     if(station==='tokens')assert.equal((await call('active-register')).status,503)
     const late={...ref,requestId:uuid(63)}
     assert.equal((await call('checkout',{body:{...late,...body}})).status,503)
     assert.equal(checkoutCalls,1,'an expired pilot cannot accept a second checkout')
    }finally{await setRehearsal()}
    const exact=await call('receipt?'+new URLSearchParams(ref))
    assert.deepEqual(await exact.json(),{status:'found',receipt:original})
   }
  })
  if(packed)packedStations.push(station)
  console.log('Staff register '+(packed?'packaged Main workerd':'native HTTP')+' → signed PostgreSQL, exact checkout and receipt: '+station)
  return original
 }
 const liveScope={p_station:'tokens',p_event:event,p_workplace:ownTokens,p_session:session}
 assert.deepEqual(await signedTransportBackend.discover(),scopeFor('tokens',ownTokens))
 await verify(asSignedTransport('authenticated',{p_command:'discover',...liveScope}),
  {code:'22023',message:'own_register_transport_invalid'})
 await verify(asSignedTransport('authenticated',{p_command:'close',...liveScope,p_request:uuid(97)}),
  {code:'22023',message:'own_register_transport_invalid'})
 await verify(asSignedTransport('authenticated',{p_command:'checkout',...liveScope,p_request:uuid(98),p_received:1000,p_tiles:[{amountCents:1000,quantity:1}]}),
  {code:'22023',message:'own_register_transport_invalid'})
 await verify(asSignedTransport('authenticated',{p_command:'catalogue',...liveScope,p_workplace:otherDesk}),
  {code:'42501',message:'own_register_scope_unavailable'})
 assert.deepEqual((await signedTransportBackend.shiftSummary(scopeFor('tokens',ownTokens))).totals,
  {receiptCount:0,originalCashSalesCents:0,bookedCashCents:0,issuedHalfUnits:0,redeemedHalfUnits:0})
 for(const delta of [{p_workplace:otherDesk},{p_event:otherEvent},{p_session:uuid(97)},{p_station:'bar'}]){
  await verify(asSignedTransport('authenticated',{p_command:'shift-summary',...liveScope,...delta}),
   {code:'42501',message:delta.p_event?'own_register_transport_unavailable':'own_register_scope_unavailable'})
 }
 await verify(asSignedTransport('authenticated',{p_command:'shift-summary',...liveScope,p_request:uuid(98)}),
  {code:'22023',message:'own_register_transport_invalid'})
 await localActor(another)
 await verify(asSignedTransport('authenticated',{p_command:'shift-summary',...liveScope}),
  {code:'42501',message:'own_register_transport_unavailable'})
 await localActor(staff)
 await q('update upt_private.own_register_transport_release set enabled=false')
 await verify(asSignedTransport('authenticated',{p_command:'discover'}),{code:'42501',message:'own_register_transport_unavailable'})
 await setRehearsal()
 await verify(catalogue('bar',ownBar),{code:'42501'})
 await verify(catalogue('tokens',ownTokens,event,uuid(100)),{code:'42501'})
 await verify(catalogue('tokens',otherDesk,otherEvent),{code:'42501'})
 await localActor(another)
 await verify(catalogue('tokens',ownTokens),{code:'42501'})
 assert.equal(await discover(),null,'a different account cannot discover the operator’s desk')
 await localActor(null)
 assert.equal(await discover(),null)
 await localActor(staff)
 assert.deepEqual(await discover(),scopeFor('tokens',ownTokens))
 await db.exec('begin')
 try{
  await q('insert into upt_private.paper_register_bars values ($1,$2,true)',[event,ownTokens])
  assert.equal(await discover(),null,'overlapping station types cannot resolve by name or ordering')
 }finally{await db.exec('rollback')}
 await db.exec('begin')
 try{
  await q("insert into public.work_sessions values ($1,$2,$3,$4,'active',now(),null)",[uuid(28),staff,event,origShift])
  assert.equal(await discover(),null,'multiple simultaneous active sessions fail closed')
 }finally{await db.exec('rollback')}
 await db.exec('begin')
 try{
  await q("update public.events set end_at=now()-interval '1 minute' where id=$1",[event])
  assert.equal(await discover(),null,'no register after the event stops')
 }finally{await db.exec('rollback')}
 await db.exec('begin')
 try{
  await q("update upt_private.own_register_token_desks set enabled=false where event_id=$1 and workplace_id=$2",[event,ownTokens])
  assert.equal(await discover(),null,'inactive cashier configuration does not show a register')
 }finally{await db.exec('rollback')}
 assert.deepEqual(await discover(),scopeFor('tokens',ownTokens))
 assert.deepEqual(await catalogue('tokens',ownTokens),{station:'tokens',eventId:event,workplaceId:ownTokens,workSessionId:session,
  tariff:{voucherCents:200,vouchersPerStrip:5,minimumCents:1000,amounts:[200,500,1000],revision:1},tiles:[]})
 assert.equal(await single('select count(*)::int value from public.inventory_movements'),0)
 assert.equal(await single('select count(*)::int value from upt_private.own_register_receipts'),0)
 // The signed catalogue is the pre-tender check. Never let a mismatch
 // in the paper ledger look ready when the same checkout must refuse it.
 await db.exec('begin')
 try{
  await q('update upt_private.paper_register_events set paper_issued=1 where event_id=$1',[event])
  const refusesCatalogue=async(station,desk)=>{
   await db.exec('savepoint paper_gate')
   try{await verify(catalogue(station,desk),{code:'22023',message:'own_register_ledger_needs_review'})}
   finally{await db.exec('rollback to savepoint paper_gate');await db.exec('release savepoint paper_gate')}
  }
  await refusesCatalogue('tokens',ownTokens)
  await q('select public.upt_confirm_workplace_transition($1,$2)',[session,ownBar])
  await refusesCatalogue('bar',ownBar)
 }finally{await db.exec('rollback')}
 assert.deepEqual(await discover(),scopeFor('tokens',ownTokens))
 console.log('Paper pre-tender gate: inconsistent vouchers block Tokens and Bar before any tender, exact scope and intact ledger.')
 const token=[{amountCents:500,quantity:2}],refId=uuid(50)
 await verify(book('tokens',ownTokens,refId,1000,token,2),{code:'40001',message:'own_register_tariff_changed'})
 await verify(book('tokens',ownTokens,refId,1200,[{amountCents:300,quantity:4}],1),{code:'22023',message:'own_register_unknown_amount'})
 assert.equal(await single('select paper_issued value from upt_private.paper_register_events where event_id=$1',[event]),0)
 const issued=await throughNativeHttp('tokens',ownTokens,refId,{receivedCents:1000,tiles:token,tariffRevision:1})
 assert.equal(issued.issuedVouchers,5)
 assert.equal(issued.tariffRevision,1);assert.equal(issued.vouchersPerStrip,5)
 assert.equal(issued.strips,1);assert.equal(issued.looseVouchers,0)
 assert.equal(issued.cashCents,1000)
 assert.deepEqual(await book('tokens',ownTokens,refId,1000,token,1),issued)
 await verify(book('tokens',ownTokens,refId,1000,[{amountCents:1000,quantity:1}],1),{code:'22023',message:'own_register_conflicting_request'})
 assert.equal(await single('select paper_issued value from upt_private.paper_register_events where event_id=$1',[event]),5)
 const refused=uuid(72)
 // Query also through the future signed app interface; these read the
 // same immutable outcome without permitting a fresh write.
 assert.deepEqual(await signedTransportBackend.receipt({...scopeFor('tokens',ownTokens),requestId:refId}),
  {status:'found',receipt:issued})
 const closed={status:'closed-unbooked',...scopeFor('tokens',ownTokens),requestId:refused}
 assert.equal(await unbooked('tokens',ownTokens,refused),null,'missing receipt alone is not proof')
 await verify(closeUnbooked('tokens',ownTokens,refused,null),{code:'22023',message:'own_register_reconciliation_required'})
 assert.equal(await unbooked('tokens',ownTokens,refused),null)
 await verify(closeUnbooked('bar',ownBar,refused,true),{code:'42501'})
 assert.deepEqual(await closeUnbooked('tokens',ownTokens,refused,true),closed)
 assert.deepEqual(await closeUnbooked('tokens',ownTokens,refused,true),closed,'exact repeat is idempotent')
 assert.deepEqual(await unbooked('tokens',ownTokens,refused),closed)
 await verify(book('tokens',ownTokens,refused,1000,token,1),{code:'22023',message:'own_register_attempt_closed_unbooked'})
 assert.equal(await lookup('tokens',ownTokens,session,refused),null)
 assert.deepEqual(await closeUnbooked('tokens',ownTokens,refId,true),{status:'recorded',receipt:issued})
 assert.equal(await unbooked('tokens',ownTokens,refId),null,'a booked request can never be marked unbooked')
 assert.equal(await single('select paper_issued value from upt_private.paper_register_events where event_id=$1',[event]),5)
 await q('update public.profiles set role=$2 where id=$1',[staff,'admin'])
 assert.equal(await discover(),null)
 assert.equal(await lookup('tokens',ownTokens,session,refId),null,'role loss also blocks the private original receipt')
 assert.equal(await unbooked('tokens',ownTokens,refused),null)
 await verify(closeUnbooked('tokens',ownTokens,refId,true),{code:'42501'})
 await verify(book('tokens',ownTokens,refId,1000,token,1),{code:'42501'})
 await q('update public.profiles set role=$2 where id=$1',[staff,'staff'])
 assert.deepEqual(await lookup('tokens',ownTokens,session,refId),issued,'restoring access reads the same immutable receipt')
 assert.deepEqual(await unbooked('tokens',ownTokens,refused),closed)
 assert.equal(await single('select paper_issued value from upt_private.paper_register_events where event_id=$1',[event]),5)
 await localActor(another)
 assert.equal(await unbooked('tokens',ownTokens,refused),null)
 await verify(closeUnbooked('tokens',ownTokens,refused,true),{code:'42501'})
 await localActor(staff)
 if(process.env.UPT_DISPOSABLE_REGISTER_OUTCOME_RACE==='1'){
  const {exerciseRegisterOutcomeRace}=await import('../tests/register-outcome-concurrency.mjs')
  await exerciseRegisterOutcomeRace({db,staff,event,workplace:ownTokens,session,token,uuid})
 }
 const browserSignedBackend=exerciseOrdinary?operationalBrowserBackend:signedTransportBackend
 const browserEndShift=async ended=>{
  if(process.env.UPT_DISPOSABLE_STAFF_SIGNED_UI!=='1')throw Error('Shift closure requires the signed disposable UI')
  await q("update public.work_sessions set ended_at=case when $2::boolean then now() else null end,status=case when $2 then 'completed' else 'active' end where id=$1",[session,ended])
  if(ended)assert.equal(await browserSignedBackend.discover(),null,'real SQL no longer considers the shift active')
 }
 const browserRestart=async started=>{
  if(process.env.UPT_DISPOSABLE_STAFF_SIGNED_UI!=='1')throw Error('Shift restart requires the signed disposable UI')
  const replacement=uuid(170)
  if(started){
   const earlier=await browserSignedBackend.discover()
   assert.ok(earlier?.workplaceId)
   await browserEndShift(true)
   await q(`insert into public.work_sessions(id,user_id,event_id,shift_id,status,started_at,ended_at)
    select $2,user_id,event_id,shift_id,'active',now(),null from public.work_sessions where id=$1`,[session,replacement])
   if(earlier.workplaceId!==ownTokens)await q('select public.upt_confirm_workplace_transition($1,$2)',[replacement,earlier.workplaceId])
  }else{
   await q('delete from public.workplace_transitions where work_session_id=$1',[replacement])
   await q('delete from public.work_sessions where id=$1',[replacement])
   await browserEndShift(false)
  }
  const scope=await browserSignedBackend.discover()
  assert.equal(scope?.workSessionId,started?replacement:session)
  return scope
 }
 // The original signed work session has ended. Only the same operator,
 // back at the exact same station on a new shift, can explicitly resolve it.
 await db.exec('begin')
 try{
  const freshSession=uuid(171), missing=uuid(172)
  const ref={...scopeFor('tokens',ownTokens),requestId:missing}
  const closePrior=(request=missing,oldSession=session)=>closeUnbooked('tokens',ownTokens,request,true,oldSession)
  await q("update public.work_sessions set ended_at=now(),status='completed' where id=$1",[session])
  const denied=async action=>{
   await db.exec('savepoint prior_desk')
   try{await verify(action(),{code:'42501'})}
   finally{await db.exec('rollback to savepoint prior_desk');await db.exec('release savepoint prior_desk')}
  }
  await denied(()=>closePrior())
  await q(`insert into public.work_sessions(id,user_id,event_id,shift_id,status,started_at,ended_at)
    select $2,user_id,event_id,shift_id,'active',now(),null from public.work_sessions where id=$1`,[session,freshSession])
  await db.exec('savepoint other_previous_desk')
  await q('select public.upt_confirm_workplace_transition($1,$2)',[freshSession,ownBar])
  await denied(()=>closePrior())
  await db.exec('rollback to savepoint other_previous_desk')
  await db.exec('release savepoint other_previous_desk')
  await denied(()=>closePrior(missing,uuid(174)))
  const before=await single('select paper_issued value from upt_private.paper_register_events where event_id=$1',[event])
  assert.deepEqual(await lookup('tokens',ownTokens,session,missing),null)
  assert.deepEqual(await closePrior(),{...ref,status:'closed-unbooked'})
  assert.deepEqual(await unbooked('tokens',ownTokens,missing),await closePrior())
  assert.deepEqual(await closePrior(refId),{status:'recorded',receipt:issued})
  await denied(()=>book('tokens',ownTokens,missing,1000,token,1))
  assert.equal(await lookup('tokens',ownTokens,session,missing),null)
  assert.equal(await single('select paper_issued value from upt_private.paper_register_events where event_id=$1',[event]),before)
 }finally{await db.exec('rollback')}
 console.log('Previous shift: signed same-desk closure, exact prior receipt retention, ended and cross-desk denial, no rebooking.')
 const browserTransfer=(from,to)=>async moved=>{
  if(process.env.UPT_DISPOSABLE_STAFF_SIGNED_UI!=='1')throw Error('Desk transfer requires the signed disposable UI')
  await q('select public.upt_confirm_workplace_transition($1,$2)',[session,moved?to:from])
  const scope=await browserSignedBackend.discover()
  assert.equal(scope?.workplaceId,moved?to:from)
  return scope
 }
 let fixturePaperCount
 const browserPaperMismatch=broken=>onTransportConnection(async()=>{
  if(process.env.UPT_DISPOSABLE_STAFF_SIGNED_UI!=='1')throw Error('Paper ledger fixture requires signed disposable UI')
  if(broken){
   assert.equal(fixturePaperCount,undefined)
   fixturePaperCount=await single('select paper_issued value from upt_private.paper_register_events where event_id=$1',[event])
   await q('update upt_private.paper_register_events set paper_issued=paper_issued+1 where event_id=$1',[event])
  }else if(fixturePaperCount!==undefined){
   assert.equal(await single(`update upt_private.paper_register_events set paper_issued=$2
    where event_id=$1 and paper_issued=$2::integer+1 returning paper_issued value`,[event,fixturePaperCount]),fixturePaperCount)
   fixturePaperCount=undefined
  }
 })
 if(process.env.UPT_DISPOSABLE_STAFF_TOKEN_BROWSER==='1'){
  const {exerciseStaffRegisterBrowser}=await import('../tests/staff-bar-sql-browser.mjs')
  await runStaffBrowser(exerciseStaffRegisterBrowser,{actorId:staff,privateBackend:signedTransportBackend,scope:{station:'tokens',eventId:event,workplaceId:ownTokens,workSessionId:session},
   transfer:browserTransfer(ownTokens,ownBar), endShift:browserEndShift, restartShift:browserRestart, paperMismatch:browserPaperMismatch,
   book:intent=>book('tokens',ownTokens,intent.requestId,intent.receivedCents,intent.tiles,intent.tariffRevision),
   lookup:(workSession,request)=>lookup('tokens',ownTokens,workSession,request),
   closeUnbooked:true,
   resetCase:async receipt=>{
    // Exact synthetic rows in the disposable fixture only.
    await db.exec('begin')
    try{
     const deleted=await single(`delete from upt_private.own_register_receipts
      where id=$1 and request_id=$2 and event_id=$3 and workplace_id=$4 and work_session_id=$5 and operator_id=$6
      and station='tokens' and cash_cents=1000 and issued_vouchers=5 returning id value`,
      [receipt.receiptId,receipt.requestId,event,ownTokens,session,staff])
     assert.equal(deleted,receipt.receiptId)
     const issuedCount=await single(`update upt_private.paper_register_events set paper_issued=5
      where event_id=$1 and paper_issued=10 returning paper_issued value`,[event])
     assert.equal(issuedCount,5)
     await db.exec('commit')
    }catch(error){await db.exec('rollback');throw error}
   },
   inspect:()=>single(`select jsonb_build_object(
    'issued',(select paper_issued from upt_private.paper_register_events where event_id=$1),
    'receipts',(select count(*) from upt_private.own_register_receipts),
    'movements',(select count(*) from public.inventory_movements)) value`,[event]),
  })
 }
 await q('select public.upt_confirm_workplace_transition($1,$2)',[session,ownBar])
 await verify(catalogue('tokens',ownTokens),{code:'42501'},'previous desk becomes inaccessible immediately after signed transition')
 assert.deepEqual(await discover(),scopeFor('bar',ownBar))
 await runPhotoChecks('bar',ownBar,colaTile,shirtTile)
 if(photoProof&&process.env.UPT_DISPOSABLE_STAFF_BAR_BROWSER==='1'){
  await saveTilePhoto('bar',colaTile)
  const {exerciseStaffRegisterBrowser}=await import('../tests/staff-bar-sql-browser.mjs')
  await runStaffBrowser(exerciseStaffRegisterBrowser,{actorId:staff,scope:scopeFor('bar',ownBar),privateBackend:signedTransportBackend,
   photoProof:{tileId:colaTile,product:'Cola',beforePhoto},
   inspect:()=>single("select count(*)::int value from upt_private.own_register_receipts")})
  await q('update upt_private.paper_register_bar_tiles set admin_photo=null where id=$1',[colaTile])
 }
 const barCatalogue=await catalogue('bar',ownBar)
 assert.deepEqual(barCatalogue,{station:'bar',eventId:event,workplaceId:ownBar,workSessionId:session,
  tariff:{allowHalf:true,vouchersPerStrip:5},tiles:[{id:colaTile,name:'Cola',menu:'softs',color:null,price:2,available:3}]})
 await q('update public.inventory_items set workplace_id=$2 where id=$1',[cola,ownMerch])
 assert.equal((await catalogue('bar',ownBar)).tiles[0].available,0,'a foreign stock association is never projected')
 await q('update public.inventory_items set workplace_id=$2 where id=$1',[cola,ownBar])
 await db.exec('begin')
 try{
  await q(`with stock as (
   insert into public.inventory_items(id,event_id,workplace_id,is_active,name,available_quantity,total_quantity)
   select gen_random_uuid(),$1,$2,true,'Fixture cap '||n,1,1 from generate_series(1,100) n returning id,name
  ) insert into upt_private.paper_register_bar_tiles(event_id,workplace_id,inventory_item_id,menu,label,voucher_price)
  select $1,$2,id,'softs',name,1 from stock`,[event,ownBar])
  await verify(catalogue('bar',ownBar),{code:'22023',message:'own_register_catalogue_too_large'})
 }finally{await db.exec('rollback')}
 assert.deepEqual(await catalogue('bar',ownBar),barCatalogue,'failed oversized request cannot affect original tiles')
 const exactCupOrder=(tiles,returned,revision=1)=>({items:tiles,ecoCup:{revision,returned}})
 const ecoSetup=()=>q('update upt_private.paper_token_tariffs set voucher_cents=300,eco_cup_cents=150 where event_id=$1',[event])
 // Each negative assertion rolls back its own failed savepoint without
 // touching the other staged rows. Whole fixture is rolled back afterwards.
 await db.exec('begin')
 try{
  await ecoSetup()
  const food=uuid(90),foodTile=uuid(91)
  await q("insert into public.inventory_items(id,event_id,workplace_id,is_active,name,available_quantity,total_quantity) values ($1,$2,$3,true,'Food',3,3)",[food,event,ownBar])
  await q("insert into upt_private.paper_register_bar_tiles(id,event_id,workplace_id,inventory_item_id,menu,label,voucher_price) values ($1,$2,$3,$4,'food','Food',1)",[foodTile,event,ownBar,food])
  const menu=[{tileId:colaTile,quantity:1,unitVouchers:2},{tileId:foodTile,quantity:1,unitVouchers:1}],request=uuid(92)
  const failed=async(promise,expected)=>{
   await db.exec('savepoint bad_cup')
   try{await verify(promise(),expected)}finally{await db.exec('rollback to bad_cup;release bad_cup')}
  }
  assert.deepEqual((await catalogue('bar',ownBar)).tariff,{allowHalf:true,vouchersPerStrip:5,ecoCup:{revision:1,unitHalfUnits:1}})
  await failed(()=>book('bar',ownBar,request,6,menu,null,0),{code:'40001',message:'own_register_tariff_changed'})
  await failed(()=>book('bar',ownBar,request,6,exactCupOrder(menu,1,2),null,0),{code:'40001',message:'own_register_tariff_changed'})
  await failed(()=>book('bar',ownBar,request,6,exactCupOrder(menu,2),null,0),{code:'22023',message:'own_register_bad_cup'})
  await failed(()=>book('bar',ownBar,request,6,exactCupOrder(menu,0),null,0),{code:'22023',message:'own_register_tender_mismatch'})
  await failed(()=>book('bar',ownBar,request,2,exactCupOrder([menu[1]],1),null,0),{code:'22023',message:'own_register_bad_cup'})
  await failed(()=>book('bar',ownBar,request,6,{...exactCupOrder(menu,1),price:0},null,0),{code:'22023',message:'own_register_bad_cup'})
  assert.equal(await lookup('bar',ownBar,session,request),null)
  assert.equal(await single('select count(*)::int value from public.inventory_movements'),0)
  // The totals below still match; a database-side quote change on either
  // line must reject the entire order and leave the attempt unresolved.
  await q('update upt_private.paper_register_bar_tiles set voucher_price=case when id=$1 then 1 else 2 end where id in ($1,$2)',[colaTile,foodTile])
  await failed(()=>book('bar',ownBar,request,7,exactCupOrder(menu,0),null,1),{code:'40001',message:'own_register_price_changed'})
  assert.equal(await lookup('bar',ownBar,session,request),null)
  assert.equal(await single('select count(*)::int value from public.inventory_movements'),0)
  assert.equal(await single('select count(*)::int value from upt_private.own_register_request_outcomes where request_id=$1',[request]),0)
  assert.equal(await single('select sum(available_quantity)::int value from public.inventory_items where id in ($1,$2)',[cola,food]),6)
  await q('update upt_private.paper_register_bar_tiles set voucher_price=case when id=$1 then 2 else 1 end where id in ($1,$2)',[colaTile,foodTile])
  const noLineQuote=menu.map(({tileId,quantity})=>({tileId,quantity}))
  await failed(()=>book('bar',ownBar,request,7,exactCupOrder(noLineQuote,0),null,1),{code:'22023',message:'own_register_bad_order_line'})
  const receipt=await book('bar',ownBar,request,7,exactCupOrder(menu,0),null,1)
  assert.deepEqual(receipt.lines.map(({label,unitHalfUnits})=>[label,unitHalfUnits]),[['Cola',4],['Food',2]])
  assert.deepEqual([receipt.cupEligible,receipt.cupReturned,receipt.cupUnitHalfUnits,receipt.redeemedHalfUnits,receipt.cashCents],[1,0,1,7,0])
  assert.deepEqual(await book('bar',ownBar,request,7,exactCupOrder([...menu].reverse(),0),null,1),receipt)
  await failed(()=>book('bar',ownBar,request,6,exactCupOrder(menu,1),null,0),{code:'22023',message:'own_register_conflicting_request'})
  assert.equal(await single('select count(*)::int value from public.inventory_movements'),2)
  await q('update upt_private.paper_token_tariffs set eco_cup_cents=null,revision=2 where event_id=$1',[event])
  assert.deepEqual(await lookup('bar',ownBar,session,request),receipt)
  assert.deepEqual(await book('bar',ownBar,request,7,exactCupOrder(menu,0),null,1),receipt)
  await localActor(manager)
  await db.exec('set local role authenticated')
  const raw=await single('select public.upt_own_register_admin_receipt($1,$2,$3) value',[event,ownBar,receipt.receiptId])
  const {parseOwnRegisterReceiptEvidence}=await import('../lib/sales/own-register-receipt-evidence.ts')
  const evidence=parseOwnRegisterReceiptEvidence(raw,event,ownBar,receipt.receiptId)
  assert.deepEqual(evidence?.cup,{unit:1,eligible:1,returned:0})
  assert.deepEqual(evidence?.lines,[{label:'Cola',quantity:1,unit:4},{label:'Food',quantity:1,unit:2}])
  await db.exec('reset role')
  await localActor(staff)
 }finally{await db.exec('rollback')}
 console.log('Signed Drank eco cup: deposit minus explicit return, food excluded, stale and excessive counts denied, immutable tender/receipt and single stock movements.')
 const bar=[{tileId:colaTile,quantity:2,unitVouchers:2}]
 await verify(book('tokens',ownTokens,uuid(51),1000,token,1),{code:'42501'})
 await verify(book('bar',ownBar,refId,7,bar,null,1),{code:'22023',message:'own_register_tender_mismatch'})
 assert.equal(await single('select available_quantity value from public.inventory_items where id=$1',[cola]),3)
 assert.equal(await single('select count(*)::int value from public.inventory_movements'),0)
 if(!photoProof&&process.env.UPT_DISPOSABLE_STAFF_BAR_BROWSER==='1'){
  const {exerciseStaffRegisterBrowser}=await import('../tests/staff-bar-sql-browser.mjs')
  const ecoBrowser=process.env.UPT_DISPOSABLE_STAFF_ECO_BROWSER==='1'
  if(ecoBrowser)await ecoSetup()
  try{await runStaffBrowser(exerciseStaffRegisterBrowser,{actorId:staff,privateBackend:signedTransportBackend,ecoCup:ecoBrowser,scope:{station:'bar',eventId:event,workplaceId:ownBar,workSessionId:session},
   transfer:browserTransfer(ownBar,ownMerch), endShift:browserEndShift, restartShift:browserRestart, paperMismatch:browserPaperMismatch,
   book:intent=>book('bar',ownBar,intent.requestId,intent.receivedHalfUnits,intent.ecoCup?{items:intent.tiles,ecoCup:intent.ecoCup}:intent.tiles,null,intent.receivedHalfPieces),
   lookup:(workSession,request)=>lookup('bar',ownBar,workSession,request),
   resetCase:async receipt=>{
    // This fixture owns the disposable database. Delete only the exact
    // synthetic movement and receipt proved by the browser; never use this
    // as a live return, stock correction or refund.
    await db.exec('begin')
    try{
     const reference=[receipt.receiptId,receipt.requestId,event,ownBar,session,staff]
     const row=await single(`delete from upt_private.own_register_receipts
      where id=$1 and request_id=$2 and event_id=$3 and workplace_id=$4 and work_session_id=$5 and operator_id=$6
      and station='bar' and cash_cents=0 and redeemed_half_units=4 returning id value`,reference)
     assert.equal(row,receipt.receiptId)
     const movement=await single(`delete from public.inventory_movements where notes=$1 and item_id=$2 and event_id=$3
      and workplace_id=$4 and actor_id=$5 and movement_type='sold' and quantity=1 returning id value`,
      ['Eigen kassa · '+receipt.receiptId,cola,event,ownBar,staff])
     assert.ok(movement)
     assert.equal(await single(`update public.inventory_items set available_quantity=3,total_quantity=3
      where id=$1 and event_id=$2 and workplace_id=$3 and available_quantity=2 and total_quantity=2 returning id value`,[cola,event,ownBar]),cola)
     await db.exec('commit')
    }catch(error){await db.exec('rollback');throw error}
   },
   inspect:()=>single(`select jsonb_build_object(
    'stock',(select available_quantity from public.inventory_items where id=$1),
    'receipts',(select count(*) from upt_private.own_register_receipts),
    'movements',(select count(*) from public.inventory_movements)) value`,[cola]),
  })}finally{if(ecoBrowser)await q('update upt_private.paper_token_tariffs set voucher_cents=200,eco_cup_cents=null where event_id=$1',[event])}
 }
 const drank=await throughNativeHttp('bar',ownBar,refId,{receivedHalfUnits:8,receivedHalfPieces:2,tiles:bar})
 assert.equal(drank.redeemedHalfUnits,8)
 assert.equal(drank.receivedHalfPieces,2)
 assert.equal(drank.cashCents,0)
 assert.deepEqual(await book('bar',ownBar,refId,8,bar,null,2),drank)
 assert.deepEqual(await lookup('bar',ownBar,session,refId),drank)
 await verify(book('bar',ownBar,uuid(51),4,[{tileId:colaTile,quantity:1,unitVouchers:2}],null,0),{code:'22023',message:'own_register_vouchers_unavailable'})
 await q('select public.upt_confirm_workplace_transition($1,$2)',[session,ownMerch])
 await verify(catalogue('bar',ownBar),{code:'42501'})
 assert.deepEqual(await discover(),scopeFor('merch',ownMerch))
 assert.deepEqual(await catalogue('merch',ownMerch),{station:'merch',eventId:event,workplaceId:ownMerch,workSessionId:session,
  tariff:null,tiles:[
   {id:shirtTile,name:'Shirt',menu:'t-shirts',color:null,price:1238,available:2},
   {id:hatTile,name:'Hat',menu:'accessories',color:null,price:997,available:1},
  ]})
 await runPhotoChecks('merch',ownMerch,shirtTile,colaTile)
 if(photoProof&&process.env.UPT_DISPOSABLE_STAFF_MERCH_BROWSER==='1'){
  await saveTilePhoto('merch',shirtTile)
  const {exerciseStaffRegisterBrowser}=await import('../tests/staff-bar-sql-browser.mjs')
  await runStaffBrowser(exerciseStaffRegisterBrowser,{actorId:staff,scope:scopeFor('merch',ownMerch),privateBackend:signedTransportBackend,
   photoProof:{tileId:shirtTile,product:'Shirt',beforePhoto},
   inspect:()=>single("select count(*)::int value from upt_private.own_register_receipts")})
  await q('update upt_private.own_register_merch_tiles set admin_photo=null where id=$1',[shirtTile])
 }
 if(!photoProof&&process.env.UPT_DISPOSABLE_STAFF_MERCH_BROWSER==='1'){
  const {exerciseStaffRegisterBrowser}=await import('../tests/staff-bar-sql-browser.mjs')
  await runStaffBrowser(exerciseStaffRegisterBrowser,{actorId:staff,privateBackend:signedTransportBackend,scope:{station:'merch',eventId:event,workplaceId:ownMerch,workSessionId:session},
   transfer:browserTransfer(ownMerch,ownTokens), endShift:browserEndShift, restartShift:browserRestart,
   book:intent=>book('merch',ownMerch,intent.requestId,intent.receivedCents,intent.tiles),
   lookup:(workSession,request)=>lookup('merch',ownMerch,workSession,request),
   resetCase:async receipt=>{
    // Exact synthetic rows in the disposable fixture only.
    await db.exec('begin')
    try{
     const deleted=await single(`delete from upt_private.own_register_receipts
      where id=$1 and request_id=$2 and event_id=$3 and workplace_id=$4 and work_session_id=$5 and operator_id=$6
      and station='merch' and original_cents=1238 and cash_cents=1240 returning id value`,
      [receipt.receiptId,receipt.requestId,event,ownMerch,session,staff])
     assert.equal(deleted,receipt.receiptId)
     const movement=await single(`delete from public.inventory_movements where notes=$1 and item_id=$2 and event_id=$3
      and workplace_id=$4 and actor_id=$5 and movement_type='sold' and quantity=1 returning id value`,
      ['Eigen kassa · '+receipt.receiptId,shirt,event,ownMerch,staff])
     assert.ok(movement)
     assert.equal(await single(`update public.inventory_items set available_quantity=2,total_quantity=2
      where id=$1 and event_id=$2 and workplace_id=$3 and available_quantity=1 and total_quantity=1 returning id value`,
      [shirt,event,ownMerch]),shirt)
     await db.exec('commit')
    }catch(error){await db.exec('rollback');throw error}
   },
   inspect:()=>single(`select jsonb_build_object(
    'stock',(select available_quantity from public.inventory_items where id=$1),
    'receipts',(select count(*) from upt_private.own_register_receipts),
    'movements',(select count(*) from public.inventory_movements)) value`,[shirt]),
  })
 }
 const sold=[{tileId:shirtTile,quantity:1,unitCents:1238},{tileId:hatTile,quantity:1,unitCents:997}]
 const bounds=()=>single('select jsonb_agg(available_quantity order by id) value from public.inventory_items')
 assert.deepEqual(await bounds(),[1,2,1])
 await verify(book('merch',ownMerch,refId,2235,[sold[0],{tileId:foreignTile,quantity:1,unitCents:1238}]),{code:'22023',message:'own_register_unknown_product'})
 await verify(book('merch',ownMerch,refId,2000,sold),{code:'22023',message:'own_register_tender_mismatch'})
 assert.deepEqual(await bounds(),[1,2,1],'rejected late totals roll back ALL inventory movement')
 // €12.38 and €12.39 both collect €12.40, but the price the operator saw
 // must still match each locked catalogue row at settlement.
 await q("update upt_private.own_register_merch_tiles set price_cents=1239 where id=$1",[shirtTile])
 await verify(book('merch',ownMerch,uuid(61),1240,[{tileId:shirtTile,quantity:1,unitCents:1238}]),{code:'40001',message:'own_register_price_changed'})
 assert.deepEqual(await bounds(),[1,2,1],'stale prices leave stock untouched')
 assert.equal(await lookup('merch',ownMerch,session,uuid(61)),null)
 await verify(book('merch',ownMerch,uuid(62),1240,[{tileId:shirtTile,quantity:1}]),{code:'22023',message:'own_register_bad_order_line'})
 // Price edits that cancel out across two products still require a new confirmation.
 await q("update upt_private.own_register_merch_tiles set price_cents=996 where id=$1",[hatTile])
 await verify(book('merch',ownMerch,uuid(63),2235,sold),{code:'40001',message:'own_register_price_changed'})
 assert.deepEqual(await bounds(),[1,2,1],'equal gross with changed lines leaves stock untouched')
 await q("update upt_private.own_register_merch_tiles set price_cents=997 where id=$1",[hatTile])
 await q("update upt_private.own_register_merch_tiles set price_cents=1238 where id=$1",[shirtTile])

 const soldReceipt=await book('merch',ownMerch,refId,2235,sold)
 assert.equal(soldReceipt.originalCents,2235)
 assert.deepEqual(await book('merch',ownMerch,refId,2235,[...sold].reverse()),soldReceipt)
 assert.deepEqual(await bounds(),[1,1,0])
 assert.deepEqual((await catalogue('merch',ownMerch)).tiles.map(tile=>tile.available),[1,0])
 console.log('Main test register isolation: one signed operator and one marked test event, expired/renamed/foreign contexts denied; no grants by migration.')
 console.log('Private operator catalogue: Tokens → Drank → Merch reuses the actual shift scope, prices and fresh stock; no app grants or side effects.')
 await verify(book('merch',ownMerch,uuid(51),1240,[{tileId:hatTile,quantity:1,unitCents:997}]),{code:'22023',message:'own_register_stock_unavailable'})
 // One open work session covers two consecutive roster shifts at this same
 // drawer. The server captures the shift at checkout, not at reporting time.
 const nextMerchShift=uuid(972)
 const oldEnd=await single('select scheduled_end::text value from public.shifts where id=$1',[merchShift])
 await q("update public.shifts set scheduled_end=now()-interval '1 second' where id=$1",[merchShift])
 await q(`insert into public.shifts values
  ($1,$2,$3,$4,'confirmed','accepted','event',now()-interval '1 second',now()+interval '10 minutes')`,
  [nextMerchShift,staff,event,ownMerch])
 const rounded=await throughNativeHttp('merch',ownMerch,uuid(52),{receivedCents:1240,tiles:[{tileId:shirtTile,quantity:1,unitCents:1238}]})
 assert.deepEqual(await book('merch',ownMerch,refId,2235,sold),soldReceipt,'retry after the next shift must not reassign the original booking')
 const evidence=async ()=>(await q(`select id,scheduled_shift_id,cash_cents from upt_private.own_register_receipts
   where id=any($1::uuid[]) order by cash_cents`,[[soldReceipt.receiptId,rounded.receiptId]])).rows
 const expectedEvidence=[
  {id:rounded.receiptId,scheduled_shift_id:nextMerchShift,cash_cents:1240},
  {id:soldReceipt.receiptId,scheduled_shift_id:merchShift,cash_cents:2235},
 ]
 assert.deepEqual(await evidence(),expectedEvidence)
 await q('delete from public.shifts where id=$1',[nextMerchShift])
 await q('update public.shifts set scheduled_end=$2 where id=$1',[merchShift,oldEnd])
 assert.deepEqual(await evidence(),expectedEvidence,'later edits to or removal of roster dates cannot change booked ownership')
 await localActor(manager)
 await db.exec('begin read only')
 let firstCloseout,nextCloseout
 try{
  firstCloseout=await shiftCash('merch',ownMerch,merchShift)
  nextCloseout=await shiftCash('merch',ownMerch,nextMerchShift)
 }finally{await db.exec('rollback')}
 assert.deepEqual([firstCloseout,nextCloseout].map(x=>[x.status,x.attributedReceiptCount,x.attributedBookedCashCents]),
   [['confirmed',1,2235],['confirmed',1,1240]])
 assert.match(nextCloseout.fingerprint,/^[a-f0-9]{64}$/)
 assert.notEqual(nextCloseout.fingerprint,firstCloseout.fingerprint)
 assert.deepEqual(await shiftCash('merch',ownMerch,nextMerchShift),nextCloseout)
 const nextScope={eventId:event,workplaceId:ownMerch,station:'merch',scheduledShiftId:nextMerchShift}
 await db.exec('begin')
 try{
  await q(`insert into upt_private.own_register_receipts
   (event_id,workplace_id,work_session_id,operator_id,station,request_id,original_cents,cash_cents,
    issued_vouchers,redeemed_half_units,operation_lines,scheduled_shift_id)
   select event_id,workplace_id,work_session_id,operator_id,station,gen_random_uuid(),original_cents,cash_cents,
    issued_vouchers,redeemed_half_units,operation_lines,scheduled_shift_id
   from upt_private.own_register_receipts cross join generate_series(1,10000) where id=$1`,[rounded.receiptId])
  assert.deepEqual(await shiftCash('merch',ownMerch,nextMerchShift),{status:'limit-exceeded',...nextScope})
 }finally{await db.exec('rollback')}
 await db.exec('begin')
 try{
  await q('update upt_private.own_register_receipts set id=$1 where id=$2',[uuid(973),rounded.receiptId])
  const swapped=await shiftCash('merch',ownMerch,nextMerchShift)
  assert.equal(swapped.attributedBookedCashCents,nextCloseout.attributedBookedCashCents)
  assert.equal(swapped.attributedReceiptCount,nextCloseout.attributedReceiptCount)
  assert.notEqual(swapped.fingerprint,nextCloseout.fingerprint,'same amount and count cannot hide a changed receipt')
 }finally{await db.exec('rollback')}
 const confirmShiftCash=(requestId=uuid(974),fingerprint=firstCloseout.fingerprint,opening=500,counted=2730,confirmed=true)=>
   single('select upt_private.own_register_confirm_cash_shift_closeout($1,$2,$3,$4,$5,$6,$7,$8,$9) value',
    [event,ownMerch,'merch',merchShift,requestId,fingerprint,opening,counted,confirmed])
 await verify(confirmShiftCash(uuid(974),firstCloseout.fingerprint,500,2730,false),{message:'own_register_cash_closeout_invalid'})
 await verify(confirmShiftCash(),{message:'own_register_cash_shift_not_ended'})
 await localActor(staff)
 await verify(confirmShiftCash(),{code:'42501'})
 await localActor(manager)
 await q("update public.shifts set scheduled_end=now()-interval '1 second' where id=$1",[merchShift])
 await verify(confirmShiftCash(uuid(974),'0'.repeat(64)),{code:'40001',message:'own_register_cash_snapshot_changed'})
 await q('update upt_private.own_register_receipts set scheduled_shift_id=null where id=$1',[soldReceipt.receiptId])
 await verify(confirmShiftCash(),{code:'40001',message:'own_register_cash_snapshot_changed'})
 await q('update upt_private.own_register_receipts set scheduled_shift_id=$2 where id=$1',[soldReceipt.receiptId,merchShift])
 if(typeof db.connect==='function'){
  const confirmer=await db.connect(),delayedReceipt=uuid(977)
  const pid=(await confirmer.query('select pg_backend_pid() value')).rows[0].value
  await confirmer.query("select set_config('qa.uid',$1,false)",[manager])
  await db.exec('begin')
  let pending
  try{
   await q('select 1 from upt_private.paper_register_events where event_id=$1 for update',[event])
   // Stand-in for a booking already being committed under the existing event lock.
   await q(`insert into upt_private.own_register_receipts
    (id,event_id,workplace_id,work_session_id,operator_id,station,request_id,original_cents,cash_cents,
    issued_vouchers,redeemed_half_units,operation_lines,scheduled_shift_id)
    select $1,event_id,workplace_id,work_session_id,operator_id,station,gen_random_uuid(),original_cents,cash_cents,
     issued_vouchers,redeemed_half_units,operation_lines,scheduled_shift_id
    from upt_private.own_register_receipts where id=$2`,[delayedReceipt,soldReceipt.receiptId])
   pending=assert.rejects(confirmer.query(
    'select upt_private.own_register_confirm_cash_shift_closeout($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [event,ownMerch,'merch',merchShift,uuid(974),firstCloseout.fingerprint,500,2730,true]),
    {code:'40001',message:'own_register_cash_snapshot_changed'})
   pending.catch(()=>{})
   let waiting=false
   for(let i=0;i<60&&!waiting;i++){
    await q('select pg_stat_clear_snapshot()')
    waiting=await single("select wait_event_type='Lock' value from pg_stat_activity where pid=$1",[pid])
    if(!waiting)await new Promise(r=>setTimeout(r,20))
   }
   assert.equal(waiting,true,'cash count must wait for the booking lock')
   await db.exec('commit')
   await pending
   assert.equal(await single('select count(*)::int value from upt_private.own_register_cash_shift_closeouts'),0)
   await q('delete from upt_private.own_register_receipts where id=$1',[delayedReceipt])
   console.log('Own register physical closeout concurrency: an in-flight booking commits first; stale snapshot was rejected.')
  }finally{await db.exec('rollback');await pending?.catch(()=>{});await confirmer.end()}
 }
 const finalCount=await confirmShiftCash()
 assert.deepEqual(finalCount,{status:'confirmed',eventId:event,workplaceId:ownMerch,station:'merch',
  scheduledShiftId:merchShift,requestId:uuid(974),confirmedAt:finalCount.confirmedAt,receiptCount:1,
  bookedCashCents:2235,openingCents:500,countedCents:2730,differenceCents:-5})
 assert.ok(Number.isFinite(Date.parse(finalCount.confirmedAt)))
 assert.deepEqual(await confirmShiftCash(),finalCount,'retry returns the original closeout')
 const readSaved=(target=merchShift,desk=ownMerch)=>single(
   "select upt_private.own_register_read_cash_shift_closeout($1,$2,'merch',$3) value",[event,desk,target])
 assert.deepEqual(await readSaved(),finalCount,'read path independently confirms the persisted record')
 assert.equal(await readSaved(nextMerchShift),null)
 assert.equal(await readSaved(merchShift,ownTokens),null)
 if(process.env.UPT_DISPOSABLE_CASH_CLOSEOUT_BROWSER==='1'){
  const {proveOwnShiftCloseoutInBrowser}=await import('../tests/qa-own-shift-closeout-sql-browser.mjs')
  const browserScope={eventId:event,workplaceId:ownMerch,station:'merch',scheduledShiftId:nextMerchShift}
  const candidateSignature='public.upt_own_register_admin_closeout_candidate(text,uuid,uuid,text,uuid,uuid,text,integer,integer,boolean)'
  const candidate=async (actor,name,args={})=>{
   await localActor(actor)
   await db.exec('set role authenticated')
   try{return await single('select '+candidateSignature.split('(')[0]+'($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) value',
    [name,event,ownMerch,name==='scope'?null:'merch',name==='scope'?null:nextMerchShift,
     args.requestId??null,args.fingerprint??null,args.openingCents??null,args.countedCents??null,args.confirmed??null])}
   finally{await db.exec('reset role')}
  }
  await verify(candidate(manager,'scope'),{code:'42501'})
  const savedEvent=(await q('select status,end_at from public.events where id=$1',[event])).rows[0]
  await q(`insert into public.shifts values
    ($1,$2,$3,$4,'confirmed','accepted','event',now()-interval '10 minutes',now()-interval '1 second')`,
    [nextMerchShift,staff,event,ownMerch])
  try{
   await db.exec('grant execute on function '+candidateSignature+' to authenticated')
   await verify(candidate(manager,'scope'),{code:'42501'},'grant alone cannot enable the pilot')
   await q("update public.events set status='closed',end_at=now()-interval '1 second' where id=$1",[event])
   await q(`insert into upt_private.own_register_cash_closeout_candidate_scopes(event_id,workplace_id,station,scheduled_shift_id,expires_at)
    values ($1,$2,'merch',$3,now()+interval '10 minutes')`,[event,ownMerch,nextMerchShift])
   assert.deepEqual(await candidate(manager,'scope'),browserScope)
   await verify(candidate(staff,'scope'),{code:'42501'})
   await q('insert into upt_private.app_owners(user_id) values ($1)',[manager])
   await verify(candidate(manager,'scope'),{code:'42501'})
   await q('delete from upt_private.app_owners where user_id=$1',[manager])
   await proveOwnShiftCloseoutInBrowser({scope:browserScope,manager,staff,
    inspect:()=>single('select count(*)::int value from upt_private.own_register_cash_shift_closeouts where event_id=$1 and workplace_id=$2 and scheduled_shift_id=$3',
      [event,ownMerch,nextMerchShift]),
    runSql:candidate,
   })
   await q("update upt_private.own_register_cash_closeout_candidate_scopes set enabled_at=now()-interval '2 hours',expires_at=now()-interval '1 hour' where event_id=$1 and workplace_id=$2",[event,ownMerch])
   await verify(candidate(manager,'scope'),{code:'42501'})
   await verify(candidate(manager,'read'),{code:'42501'})
   console.log('SIGNED_CASH_CLOSEOUT_CANDIDATE '+JSON.stringify({defaultDenied:true,unarmedDenied:true,expiredDenied:true,makerDenied:true,hosted:false}))
  }finally{
   await localActor(manager)
   await db.exec('revoke execute on function '+candidateSignature+' from authenticated')
   await q('delete from upt_private.own_register_cash_closeout_candidate_scopes where event_id=$1 and workplace_id=$2',[event,ownMerch])
   await q('update public.events set status=$2,end_at=$3 where id=$1',[event,savedEvent.status,savedEvent.end_at])
   await q("delete from upt_private.own_register_cash_shift_closeouts where event_id=$1 and workplace_id=$2 and station='merch' and scheduled_shift_id=$3",
    [event,ownMerch,nextMerchShift])
   await q('delete from public.shifts where id=$1',[nextMerchShift])
  }
 }
 await localActor(assignedAdmin)
 await verify(readSaved(),{code:'42501'})
 await localActor(manager)
 await verify(confirmShiftCash(uuid(975)),{message:'own_register_cash_shift_closed'})
 await verify(confirmShiftCash(uuid(974),firstCloseout.fingerprint,500,2731),{message:'own_register_cash_shift_closed'})
 assert.equal(await single('select count(*)::int value from upt_private.own_register_cash_shift_closeouts'),1)
 assert.equal(await single('select confirmed_by value from upt_private.own_register_cash_shift_closeouts'),manager)
 // A later timetable edit cannot reopen a closed drawer shift.
 await q('update public.shifts set scheduled_end=$2 where id=$1',[merchShift,oldEnd])
 await localActor(staff)
 assert.deepEqual(await book('merch',ownMerch,refId,2235,sold),soldReceipt,'existing receipt recovery remains available')
 await verify(book('merch',ownMerch,uuid(976),2235,sold),{message:'own_register_cash_shift_closed'})
 assert.equal(await single('select count(*)::int value from upt_private.own_register_receipts where event_id=$1',[event]),4)
 assert.equal(await single('select count(*)::int value from public.inventory_movements'),4)
 console.log('Own register exact cash closeout preview: read-only scope, immutable history, no fingerprint for unknown receipts, changed identity invalidates same-amount preview.')
 console.log('Own register physical closeout: authorized and explicitly confirmed; exact snapshot and one outcome, no replay, late booking, sales or inventory change.')

 console.log('Own register shift evidence: consecutive shifts in one work session, replay and roster edits preserve original receipt ownership.')
 assert.equal(rounded.originalCents,1238);assert.equal(rounded.cashCents,1240)
 assert.deepEqual(await single('select operation_lines value from upt_private.own_register_receipts where id=$1',[rounded.receiptId]),
  [{tileId:shirtTile,label:'Shirt',quantity:1,unitCents:1238}])
 assert.equal(await single('select count(*)::int value from public.inventory_movements where notes=$1',['Eigen kassa · '+rounded.receiptId]),1)
 assert.deepEqual(rounded.lines,[{tileId:shirtTile,label:'Shirt',quantity:1,unitCents:1238}])
 await q("update upt_private.own_register_merch_tiles set label='Nieuwe naam',price_cents=1455 where id=$1",[shirtTile])
 assert.deepEqual(await lookup('merch',ownMerch,session,uuid(52)),rounded)


 assert.equal(await single('select count(*)::int value from public.inventory_movements'),4)
 await verify(book('merch',ownMerch,uuid(52),1240,[{tileId:shirtTile,quantity:2,unitCents:1238}]),{code:'22023',message:'own_register_conflicting_request'})
 const report=await single(`select jsonb_build_object('orders',count(*),'cash',sum(cash_cents),'whole',sum(issued_vouchers),
  'halfSpent',sum(redeemed_half_units)) value from upt_private.own_register_receipts where event_id=$1`,[event])
 assert.deepEqual(report,{orders:4,cash:4475,whole:5,halfSpent:8})
 assert.deepEqual((await q(`select station,scheduled_shift_id from upt_private.own_register_receipts
   where event_id=$1 and station in ('bar','tokens') order by station`,[event])).rows,[
  {station:'bar',scheduled_shift_id:barShift},{station:'tokens',scheduled_shift_id:origShift},
 ])

 const rollup=(scope,target=event,desk=null,sid=null)=>single(
  'select upt_private.own_register_report($1,$2,$3,$4) value',[scope,target,desk,sid])
 const reportMeasure=()=>measurePreflight('own_register_report_remains_private')
 assert.equal(await reportMeasure(),false)
 await q("insert into supabase_migrations.schema_migrations(version,name) values ('20261205195500','private_own_register_report')")
 assert.equal(await reportMeasure(),true)
 await db.exec('grant execute on function upt_private.own_register_report(text,uuid,uuid,uuid) to service_role')
 assert.equal(await reportMeasure(),false)
 await db.exec('revoke execute on function upt_private.own_register_report(text,uuid,uuid,uuid) from service_role')
 assert.equal(await reportMeasure(),true)
 for(const role of ['authenticated','anon','service_role']){
  await db.exec('set role '+role)
  await verify(rollup('shift',event,ownMerch,session),{code:'42501'})
  await db.exec('reset role')
 }
 await verify(rollup('event'),{code:'42501'})
 await verify(rollup('workplace',event,ownMerch),{code:'42501'})
 await verify(rollup('shift',event,ownBar,session),{code:'42501'})
 await verify(rollup('shift',event,ownMerch,uuid(61)),{code:'42501'})
 await db.exec('begin read only')
 const shiftReport=await rollup('shift',event,ownMerch,session)
 await db.exec('commit')
 assert.equal(shiftReport.receiptCount,2)
 assert.equal(shiftReport.bookedCashCents,3475)
 assert.equal(shiftReport.outstandingHalfUnits,null)
 assert.equal(shiftReport.bookedWorkplaces,undefined,'never widen a shift report')
 assert.equal(shiftReport.stations.tokens.receiptCount,0)
 await localActor(assignedAdmin)
 await verify(rollup('event'),{code:'42501'})
 await q('insert into public.event_members values ($1,$2)',[event,assignedAdmin])
 assert.equal((await rollup('event')).receiptCount,4)
 await verify(rollup('event',otherEvent),{code:'42501'})
 await localActor(manager)
 const totals=await rollup('event')
 assert.equal(totals.receiptCount,4)
 assert.equal(totals.originalCashSalesCents,4473)
 assert.equal(totals.bookedCashCents,4475)
 assert.equal(totals.cashRoundingDeltaCents,2)
 assert.equal(totals.issuedHalfUnits,10)
 assert.equal(totals.redeemedHalfUnits,8)
 assert.equal(totals.outstandingHalfUnits,2)
 assert.equal(totals.stations.bar.bookedCashCents,0)
 assert.equal(totals.stations.tokens.bookedCashCents,1000)
 assert.equal(totals.stations.merch.bookedCashCents,3475)
 const barReport=await rollup('workplace',event,ownBar)
 assert.equal(barReport.receiptCount,1)
 assert.equal(barReport.bookedCashCents,0)
 assert.equal(barReport.redeemedHalfUnits,8)
 assert.equal(barReport.outstandingHalfUnits,null,'a bar sub-total cannot imply net event vouchers')
 await verify(rollup('workplace',event,otherDesk),{code:'42501'})
 await verify(rollup('workplace'),{code:'42501'})
 await verify(rollup('event',event,ownMerch),{code:'42501'})
 await verify(rollup('event',otherEvent),{code:'42501'})
 await verify(rollup(null),{code:'42501'})
 await localActor(null)
 await verify(rollup('event'),{code:'42501'})
 await localActor(staff)
 await q("update public.profiles set account_blocked=true where id=$1",[staff])
 await verify(rollup('shift',event,ownMerch,session),{code:'42501'})
 await q("update public.profiles set account_blocked=false where id=$1",[staff])
 await q("update public.work_sessions set status='completed',ended_at=now() where id=$1",[session])
 assert.equal(await discover(),null,'clocking out immediately closes automatic register discovery')
 await verify(rollup('shift',event,ownMerch,session),{code:'42501'})
 await q("insert into public.work_sessions values ($1,$2,$3,$4,'active',now(),null)",[uuid(61),staff,event,merchShift])
 assert.equal((await rollup('shift',event,ownMerch,uuid(61))).receiptCount,0)
 assert.equal((await rollup('shift',event,ownMerch,uuid(61))).bookedCashCents,0)
 assert.equal((await signedTransportBackend.shiftSummary({...scopeFor('merch',ownMerch),workSessionId:uuid(61)})).totals.bookedCashCents,0)
 await verify(asSignedTransport('authenticated',{p_command:'shift-summary',p_station:'merch',p_event:event,p_workplace:ownMerch,p_session:session}),
  {code:'42501',message:'own_register_scope_unavailable'})
 await verify(rollup('shift',event,ownMerch,session),{code:'42501'})
 await localActor(manager)
 assert.deepEqual(await rollup('event'),totals,'new shifts never reset historical event totals')
 const zeroCorrections={total:0,wrong_items:0,wrong_tender:0,duplicate_suspected:0,other_discrepancy:0}
 const adminAdapter=(evt=event,desk=null)=>single('select public.upt_own_register_admin_report($1,$2) value',[evt,desk])
 const measureAdapter=()=>measurePreflight('own_register_admin_report_is_signed_read_only')
 assert.equal(await measureAdapter(),false)
 await q("insert into supabase_migrations.schema_migrations(version,name) values ('20261205232000','admin_own_register_report_read')")
 assert.equal(await measureAdapter(),true)
 for(const role of ['anon','service_role']){
  await db.exec('set role '+role)
  await verify(adminAdapter(),{code:'42501'})
  await db.exec('reset role')
 }
 await localActor(assignedAdmin)
 await db.exec('set role authenticated')
 assert.deepEqual(await adminAdapter(),{status:'confirmed',report:totals,correctionSummary:zeroCorrections,recentCorrections:[]})
 assert.deepEqual(await adminAdapter(event,ownBar),{status:'confirmed',report:barReport,correctionSummary:zeroCorrections,recentCorrections:[]})
 await verify(adminAdapter(event,otherDesk),{code:'42501'})
 await verify(adminAdapter(otherEvent),{code:'42501'})
 await localActor(staff)
 await verify(adminAdapter(),{code:'42501'})
 await localActor(manager)
 assert.deepEqual(await adminAdapter(otherEvent),{status:'not_active'})
 await db.exec('begin read only')
 assert.deepEqual(await adminAdapter(),{status:'confirmed',report:totals,correctionSummary:zeroCorrections,recentCorrections:[]})
 await db.exec('commit;reset role')
 // The same condition that blocks the signed staff pre-tender check
 // must be shown as an unresolved paper balance, not a confirmed total.
 assert.deepEqual(totals.paperBalance,{recordedIssuedVouchers:5,legacyCollectedVouchers:0,state:'verified'})
 assert.deepEqual(totals.bookedWorkplaces.find(desk=>desk.workplaceId===ownMerch),{
  workplaceId:ownMerch,station:'merch',receiptCount:2,originalCashSalesCents:3473,
  bookedCashCents:3475,issuedHalfUnits:0,redeemedHalfUnits:0})
 assert.equal(barReport.bookedWorkplaces,undefined,'never widen a workplace report')

 await db.exec('begin')
 try{
  await q('update upt_private.paper_register_events set paper_issued=6,paper_collected=1 where event_id=$1',[event])
  await db.exec('set local role authenticated')
  const mismatch=await adminAdapter()
  assert.equal(mismatch.report.outstandingHalfUnits,null)
  assert.deepEqual(mismatch.report.paperBalance,{recordedIssuedVouchers:6,legacyCollectedVouchers:1,state:'review'})
  assert.equal(mismatch.report.bookedCashCents,4475)
  assert.equal((await adminAdapter(event,ownBar)).report.paperBalance,undefined,'never widen a workplace report')
 }finally{await db.exec('rollback')}
 assert.deepEqual((await adminAdapter()).report,totals)
 console.log('Admin paper balance: signed mismatch, no confirmed outstanding count, unchanged booked cash and exact scope.')
 // Cash reconciliation is typically done after the event. Disabling the
 // register or retiring a workplace must not erase already booked receipts.
 await db.exec('begin')
 try{
  const denied=async(check)=>{
   await db.exec('savepoint report_denial')
   try{await verify(check(),{code:'42501'})}
   finally{await db.exec('rollback to savepoint report_denial;release savepoint report_denial')}
  }
  await q('update upt_private.own_register_token_desks set enabled=false where event_id=$1',[event])
  await q('update upt_private.paper_register_bars set enabled=false where event_id=$1',[event])
  await q('update upt_private.own_register_merch_desks set enabled=false where event_id=$1',[event])
  await q("update public.events set status='completed',end_at=now()-interval '1 minute' where id=$1",[event])
  await q('update public.workplaces set is_active=false where id=$1',[ownBar])
  await db.exec('set local role authenticated')
  assert.deepEqual(await adminAdapter(),{status:'confirmed',report:totals,correctionSummary:zeroCorrections,recentCorrections:[]},'closing the event must retain booked totals')
  assert.deepEqual(await adminAdapter(event,ownBar),{status:'confirmed',report:barReport,correctionSummary:zeroCorrections,recentCorrections:[]},'retired desk retains only its own receipts')
  await denied(()=>adminAdapter(event,otherDesk))
  await localActor(assignedAdmin)
  assert.deepEqual(await adminAdapter(),{status:'confirmed',report:totals,correctionSummary:zeroCorrections,recentCorrections:[]})
  await denied(()=>adminAdapter(otherEvent))
  await localActor(staff)
  await denied(()=>adminAdapter())
  await db.exec('reset role')
  await q("update upt_private.paper_register_events set mode='eventpay' where event_id=$1",[event])
  await localActor(manager)
  await db.exec('set local role authenticated')
  const historical=await adminAdapter()
  assert.equal(historical.report.paperBalance,undefined,'never interpret provider counters as the internal paper balance')
  assert.deepEqual({...historical,report:{...historical.report,paperBalance:totals.paperBalance}},
   {status:'confirmed',report:totals,correctionSummary:zeroCorrections,recentCorrections:[]},'a provider change cannot erase own-register history')
 }finally{await db.exec('rollback')}
 const review=(receipt=rounded.receiptId,desk=ownMerch,evt=event)=>single(
  'select upt_private.own_register_correction_review($1,$2,$3) value',[evt,desk,receipt])
 const flag=(request=uuid(81),reason='wrong_items',receipt=rounded.receiptId,desk=ownMerch,evt=event)=>single(
  'select upt_private.own_register_request_correction($1,$2,$3,$4,$5) value',[evt,desk,receipt,request,reason])
 const exactEvidence=(receipt=rounded.receiptId,desk=ownMerch,evt=event)=>single(
  'select public.upt_own_register_admin_receipt($1,$2,$3) value',[evt,desk,receipt])
 assert.equal(await measurePreflight('own_register_admin_receipt_is_exact_read_only'),false)
 await q("insert into supabase_migrations.schema_migrations(version,name) values ('20261207232400','admin_own_receipt_evidence')")
 assert.equal(await measurePreflight('own_register_admin_receipt_is_exact_read_only'),true)
 await db.exec('grant execute on function public.upt_own_register_admin_receipt(uuid,uuid,uuid) to anon')
 assert.equal(await measurePreflight('own_register_admin_receipt_is_exact_read_only'),false)
 await db.exec('revoke execute on function public.upt_own_register_admin_receipt(uuid,uuid,uuid) from anon')
 const requestReview=(request=uuid(81),confirmed=true,reason='wrong_items',receipt=rounded.receiptId,desk=ownMerch,evt=event)=>single(
  'select public.upt_own_register_admin_request_review($1,$2,$3,$4,$5,$6) value',[evt,desk,receipt,request,reason,confirmed])
 assert.equal(await measurePreflight('own_register_review_intake_requires_confirmation'),false)
 await q("insert into supabase_migrations.schema_migrations(version,name) values ('20261207235400','admin_register_review_intake')")
 assert.equal(await measurePreflight('own_register_review_intake_requires_confirmation'),true)
 const measureCorrection=()=>measurePreflight('own_register_correction_evidence_is_private')
 assert.equal(await measureCorrection(),false)
 await q("insert into supabase_migrations.schema_migrations(version,name) values ('20261206000600','private_own_register_correction_evidence')")
 assert.equal(await measureCorrection(),true)
 await db.exec('grant execute on function upt_private.own_register_correction_review(uuid,uuid,uuid) to authenticated')
 assert.equal(await measureCorrection(),false)
 await db.exec('revoke execute on function upt_private.own_register_correction_review(uuid,uuid,uuid) from authenticated')
 assert.equal(await measureCorrection(),true)
 for(const role of ['anon','authenticated','service_role']){
  await db.exec('set role '+role)
  await verify(flag(),{code:'42501'})
  await verify(review(),{code:'42501'})
  if(role!=='authenticated'){await verify(exactEvidence(),{code:'42501'});await verify(requestReview(),{code:'42501'})}
  await verify(q('select id from upt_private.own_register_correction_evidence'),{code:'42501'})
  await db.exec('reset role')
 }
 await localActor(staff)
 await verify(flag(),{code:'42501'})
 await verify(review(),{code:'42501'})
 await db.exec('set role authenticated')
 await verify(exactEvidence(),{code:'42501'})
 await verify(requestReview(),{code:'42501'})
 await db.exec('reset role')
 await localActor(assignedAdmin)
 await db.exec('set role authenticated')
 const immutablePreview={eventId:event,workplaceId:ownMerch,receiptId:rounded.receiptId,station:'merch',
  originalCents:1238,cashCents:1240,issuedVouchers:0,redeemedHalfUnits:0,recordedAt:rounded.recordedAt,correctionReason:null,reviewClosedAt:null,canCloseReview:false,
  lines:[{label:'Shirt',quantity:1,unit:1238}],cup:null}
 assert.deepEqual(await exactEvidence(),immutablePreview)
 assert.deepEqual((await exactEvidence(issued.receiptId,ownTokens)).lines,[{label:null,quantity:2,unit:500}])
 assert.deepEqual((await exactEvidence(drank.receiptId,ownBar)).lines,[{label:'Cola',quantity:2,unit:4}])
 assert.equal(await exactEvidence(rounded.receiptId,ownBar),null)
 assert.equal(await exactEvidence(uuid(815)),null)
 await verify(exactEvidence(rounded.receiptId,ownMerch,otherEvent),{code:'42501'})
 await db.exec('reset role')
 await db.exec('begin')
 try{
  await q('update upt_private.own_register_merch_tiles set label=$2,price_cents=$3 where id=$1',[shirtTile,'Renamed after sale',9999])
  await db.exec('set local role authenticated')
  assert.deepEqual(await exactEvidence(),immutablePreview,'catalogue rename and price changes never rewrite original receipt lines')
 }finally{await db.exec('rollback')}
 console.log('Exact admin receipt lines: tokens, drinks, merch; no identifiers or fields beyond the curated original line projection.')
 await verify(flag(uuid(81),'wrong_items',rounded.receiptId,otherDesk),{code:'42501'})
 await verify(flag(uuid(81),'wrong_items',rounded.receiptId,ownMerch,otherEvent),{code:'42501'})
 await verify(flag(uuid(81),'money_refunded'),{code:'22023'})
 assert.equal(await review(),null)
 const invBefore=await bounds()
 const history=()=>single('select jsonb_agg(to_jsonb(o) order by o.id) value from upt_private.own_register_receipts o')
 const historyBefore=await history()
 await db.exec('set role authenticated')
 await verify(requestReview(uuid(81),false),{code:'22023'})
 await verify(requestReview(uuid(81),true,'wrong_items',rounded.receiptId,ownBar),{code:'42501'})
 assert.deepEqual(await exactEvidence(),immutablePreview)
 const caseRecord=await requestReview()
 assert.deepEqual(await requestReview(),caseRecord)
 await verify(requestReview(uuid(82)),{code:'23505'})
 await db.exec('reset role')
 assert.equal(caseRecord.receiptId,rounded.receiptId)
 assert.equal(caseRecord.status,'awaiting-manual-review')
 assert.deepEqual(await review(),caseRecord)
 assert.deepEqual(await flag(),caseRecord)
 assert.equal(Object.hasOwn(caseRecord,'requestedBy'),false)
 assert.equal(await review(rounded.receiptId,ownBar),null)
 await verify(flag(uuid(82)),{code:'23505'})
 await verify(flag(uuid(81),'wrong_tender'),{code:'23505'})
 await verify(flag(uuid(81),'wrong_items',soldReceipt.receiptId),{code:'23505'})
 await db.exec('set role authenticated')
 assert.deepEqual(await exactEvidence(),{...immutablePreview,correctionReason:'wrong_items'})
 const pending={...zeroCorrections,total:1,wrong_items:1}
 const {status:caseStatus,...reviewable}=caseRecord
 assert.equal(caseStatus,'awaiting-manual-review')
 assert.deepEqual(await adminAdapter(),{status:'confirmed',report:totals,correctionSummary:pending,recentCorrections:[reviewable]})
 assert.deepEqual((await adminAdapter(event,ownMerch)).recentCorrections,[reviewable])
 assert.deepEqual((await adminAdapter(event,ownBar)).recentCorrections,[])
 assert.deepEqual((await adminAdapter(event,ownBar)).correctionSummary,zeroCorrections)
 await verify(adminAdapter(event,otherDesk),{code:'42501'})
 await verify(adminAdapter(otherEvent),{code:'42501'})
 await localActor(staff)
 await verify(adminAdapter(),{code:'42501'})
 await db.exec('reset role')
 await localActor(manager)
 await verify(flag(),{code:'23505'})
 await q("update public.profiles set account_blocked=true where id=$1",[manager])
 await verify(flag(),{code:'42501'})
 await verify(review(),{code:'42501'})
 await q("update public.profiles set account_blocked=false where id=$1",[manager])
 assert.deepEqual(await history(),historyBefore)
 assert.deepEqual(await bounds(),invBefore)
 assert.deepEqual(await rollup('event'),totals)
 assert.equal(await single('select count(*)::int value from public.inventory_movements'),4)
 assert.equal(await single('select count(*)::int value from upt_private.own_register_correction_evidence'),1)
 assert.equal(await measurePreflight('own_register_review_pages_are_scoped_read_only'),false)
 await q("insert into supabase_migrations.schema_migrations(version,name) values ('20261208005200','admin_register_review_pages')")
 assert.equal(await measurePreflight('own_register_review_pages_are_scoped_read_only'),true)
 assert.equal(await measurePreflight('own_register_review_disposition_is_admin_confirmed'),false)
 await q("insert into supabase_migrations.schema_migrations(version,name) values ('20261208012200','admin_register_review_disposition')")
 assert.equal(await measurePreflight('own_register_review_disposition_is_admin_confirmed'),true)
 for(const role of ['anon','service_role']){
  await db.exec('set role '+role)
  await verify(single('select public.upt_own_register_admin_close_review($1,$2,$3,true) value',[event,ownMerch,rounded.receiptId]),{code:'42501'})
  await db.exec('reset role')
 }

 const more=(after,desk=ownMerch,target=event)=>single(
  'select public.upt_own_register_admin_review_page($1,$2,$3) value',[target,after,desk])
 for(const role of ['anon','service_role']){
  await db.exec('set role '+role)
  await verify(more(caseRecord.caseId),{code:'42501'})
  await db.exec('reset role')
 }
 await localActor(staff)
 await db.exec('set role authenticated')
 await verify(more(caseRecord.caseId),{code:'42501'})
 await db.exec('reset role')
 await localActor(manager)
 // Seed distinct older correction evidence in a single test transaction only.
 await db.exec('begin')
 try{
  for(let n=1;n<=21;n++){
   const receipt=uuid(200+n)
   await q(`insert into upt_private.own_register_receipts
    (id,event_id,workplace_id,work_session_id,operator_id,station,request_id,original_cents,cash_cents,issued_vouchers,redeemed_half_units,operation_lines)
    select $2,event_id,workplace_id,work_session_id,operator_id,station,$2,original_cents,cash_cents,issued_vouchers,redeemed_half_units,operation_lines
    from upt_private.own_register_receipts where id=$1`,[rounded.receiptId,receipt])
   await q(`insert into upt_private.own_register_correction_evidence (id,receipt_id,request_id,requested_by,requested_at,reason)
    values ($1,$1,$1,$2,'2026-01-01'::timestamptz+($3::int/2*interval '1 minute'),'wrong_tender')`,[receipt,manager,n])
  }
  await db.exec('set local role authenticated')
  const history=await adminAdapter(event,ownMerch)
  assert.equal(history.correctionSummary.total,22)
  assert.equal(history.correctionCaseSetSha256,undefined,'never widen the workplace summary')
  const eventBeforeClose=await adminAdapter()
  assert.match(eventBeforeClose.correctionCaseSetSha256,/^[a-f0-9]{64}$/)
  assert.deepEqual(history.recentCorrections.map(row=>row.receiptId),[rounded.receiptId,...Array.from({length:9},(_,i)=>uuid(221-i))])
  const firstAnchor=history.recentCorrections.at(-1).caseId
  const older=await more(firstAnchor)
  assert.deepEqual(Object.keys(older).sort(),['afterCase','cases','eventId','hasOlder','workplaceId'])
  assert.deepEqual({...older,cases:undefined},{afterCase:firstAnchor,eventId:event,workplaceId:ownMerch,hasOlder:true,cases:undefined})
  assert.deepEqual(older.cases.map(row=>row.receiptId),Array.from({length:10},(_,i)=>uuid(212-i)))
  assert.ok(older.cases.every(row=>Object.keys(row).length===7&&row.eventId===event&&row.workplaceId===ownMerch))
  assert.deepEqual((await more(firstAnchor,null)).cases,older.cases)
   // The head admin can close one of these pending fixture cases without
  // any financial or inventory adjustment. Keep the write in the test transaction.
  const close=(receipt,confirmed=true,desk=ownMerch,target=event)=>single(
   'select public.upt_own_register_admin_close_review($1,$2,$3,$4) value',[target,desk,receipt,confirmed])
  const oldest=uuid(201)
  await localActor(assignedAdmin)
  await db.exec('savepoint office_review')
  await verify(close(oldest),{code:'42501'})
  await db.exec('rollback to savepoint office_review; release savepoint office_review')
  const officeOpen=await exactEvidence(oldest)
  assert.equal(officeOpen.canCloseReview,false);assert.equal(officeOpen.reviewClosedAt,null)
  await localActor(manager)
  assert.equal((await exactEvidence(oldest)).canCloseReview,true)
  for(const [args,code] of [[[oldest,false],'22023'],[[oldest,true,ownBar],'42501'],[[uuid(909)],'42501']]){
   await db.exec('savepoint invalid_close')
   await verify(close(...args),{code})
   await db.exec('rollback to savepoint invalid_close; release savepoint invalid_close')
  }
 const tail=await more(older.cases.at(-1).caseId)
  assert.deepEqual(tail.cases.map(row=>row.receiptId),[uuid(202),uuid(201)])
  assert.equal(tail.hasOlder,false)
  assert.deepEqual((await more(tail.cases.at(-1).caseId)).cases,[])
  for(const args of [[firstAnchor,ownBar],[firstAnchor,null,otherEvent],[uuid(908)]]){
   await db.exec('savepoint denied_page')
   await verify(more(...args),{code:'42501'})
   await db.exec('rollback to savepoint denied_page; release savepoint denied_page')
  }
  assert.deepEqual((await adminAdapter(event,ownBar)).recentCorrections,[])
  const beforeClose=await adminAdapter(event,ownMerch)
  const closed=await close(oldest)
  assert.ok(Date.parse(closed.reviewClosedAt))
  assert.equal(closed.canCloseReview,false);assert.equal(closed.correctionReason,'wrong_tender')
  assert.equal(closed.originalCents,1238);assert.equal(closed.cashCents,1240)
  assert.deepEqual(await close(oldest),closed,'same final decision cannot change audit time')
  assert.deepEqual(await exactEvidence(oldest),closed)
  assert.deepEqual((await more(older.cases.at(-1).caseId)).cases.map(row=>row.receiptId),[uuid(202)])
  const afterClose=await adminAdapter(event,ownMerch)
  assert.equal(afterClose.correctionSummary.total,beforeClose.correctionSummary.total-1)
  assert.deepEqual(afterClose.report,beforeClose.report)
  const eventAfterClose=await adminAdapter()
  assert.match(eventAfterClose.correctionCaseSetSha256,/^[a-f0-9]{64}$/)
  assert.notEqual(eventAfterClose.correctionCaseSetSha256,eventBeforeClose.correctionCaseSetSha256)
  if(process.env.UPT_DISPOSABLE_MIXED_REGISTER_XLSX==='1'){
   const {checkPagedRegisterXlsx}=await import('../tests/qa-mixed-register-xlsx.mjs')
   await checkPagedRegisterXlsx({db,event,manager,superseded:tail.cases[1],expected:[
    ...afterClose.recentCorrections.map(row=>row.receiptId),
    ...older.cases.map(row=>row.receiptId),uuid(202),
   ]})
  }

  await db.exec('reset role')
  assert.equal(await single('select count(*)::int value from upt_private.own_register_review_dispositions'),1)
  assert.equal(await single('select count(*)::int value from upt_private.own_register_correction_evidence'),22)
 }finally{await db.exec('rollback')}
 assert.deepEqual(await history(),historyBefore)
 assert.deepEqual(await bounds(),invBefore)
 console.log('Cash correction review: exact event/workplace projection, all 22 through bounded pages; timestamp ties, wrong cursor and scope covered, no reporting actor or mutations.')
 if(process.env.UPT_DISPOSABLE_MIXED_REGISTER_XLSX==='1'){
  const {checkMixedRegisterXlsx}=await import('../tests/qa-mixed-register-xlsx.mjs')
  await checkMixedRegisterXlsx({db,event,manager,ownMerch,legacyItem:shirt,uuid,localActor})
 }
 await localActor(staff)
 console.log('Private register correction evidence: exact receipt and signed role, immutable single case, no cash, vouchers or stock changed.')
 console.log('Signed own-register report adapter: administrator and scoped Office only; inactive, confirmed and denied responses differ.')
 console.log('Private dormant register reporting: exact event/workplace/current shift, booked cash separate from vouchers, read-only snapshot, no new grants.')
 assert.deepEqual(await lookup('merch',ownMerch,session,uuid(52)),rounded)
 await verify(book('merch',ownMerch,uuid(52),1240,[{tileId:shirtTile,quantity:1,unitCents:1238}]),{code:'42501'})
 await db.exec('revoke execute on function '+transportSignature+' from authenticated')
 await q('delete from upt_private.own_register_transport_release')
 assert.equal(await catalogPreflight(),true,'default permissions restored after signed transport fixture')
 // Run the entire exact release SQL (not a fabricated psql response) with
 // only its documented metadata column rights, no private schema access.
 const expectedChecks=[...preflight.matchAll(/^\s*SELECT '([a-z0-9_]+)', true,/gmi)].map(m=>m[1]).sort()
 await db.exec('set role upt_production_preflight')
 await verify(q('select id from upt_private.own_register_receipts'),{code:'42501'})
 await verify(q('select statements from supabase_migrations.schema_migrations'),{code:'42501'})
 await db.exec('begin read only')
 let fullResult
 try{
  fullResult=(await q(preflight)).rows
  assert.deepEqual(fullResult.filter(row=>row.required).map(row=>row.name).sort(),expectedChecks)
  for(const name of [
   'own_register_receipt_foundation_is_private','own_register_settlement_remains_private',
   'own_register_report_remains_private','own_register_admin_report_is_signed_read_only',
   'own_register_correction_evidence_is_private','own_register_operator_catalogue_is_private','own_register_operator_photo_remains_private',
   'own_register_admin_receipt_is_exact_read_only','own_register_review_disposition_is_admin_confirmed',
   'own_register_review_intake_requires_confirmation',
   'own_register_review_pages_are_scoped_read_only',
  ])assert.deepEqual(fullResult.find(row=>row.name===name),{name,required:true,passed:true,verdict:'PASS'})
  assert.ok(fullResult.some(row=>row.required&&row.passed===false&&row.verdict==='BLOCK RELEASE'),
   'required schema objects outside the fixture are missing and must fail closed')
 }finally{await db.exec('rollback;reset role')}
 assert.deepEqual(fullResult,(await q(preflight)).rows,'reader and fixture owner must see identical verdicts')
 console.log('Exact production metadata SQL: ' + expectedChecks.length +
  ' required verdicts under the limited reader, with private data and migration contents denied.')
 console.log('Private dormant register settlement: all three stations use stored prices, atomic stock and receipt, strict cash rounding, and recoverable original shift without replay.')
 if(disposable){
  assert.deepEqual(packedStations,['tokens','bar','merch'])
  console.log('DISPOSABLE_PACKED_REGISTER tokens,bar,merch; local-only and not release evidence')
 }else if(packed){
  const {recordPackedStaffRegisterRuntime}=await import('../modern/tests/packed-staff-register-runtime.mjs')
  recordPackedStaffRegisterRuntime(packedStations)
 }

 }
}finally{await db.close()}

// Reuse the fast register CI's isolated PostgreSQL harness for the new
// candidate. The drawer check owns a fresh local database, never Main.
if(!fullDormantAlignment)await import('./qa-cash-drawer-windows.mjs')
