import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'

const {PGlite}=await import(process.argv[2]?pathToFileURL(process.argv[2]).href:'@electric-sql/pglite')
const db=new PGlite()
const uuid=n=>`f0400000-0000-4000-8000-${String(n).padStart(12,'0')}`
const [staff,manager,another,event,ownTokens,ownBar,ownMerch,origShift,barShift,merchShift,session,otherEvent,otherDesk,preEvent,preDesk]=Array.from({length:15},(_,i)=>uuid(i+1))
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
 create schema auth; create schema upt_private; create schema supabase_migrations;
 create table supabase_migrations.schema_migrations(version text primary key,name text);
 create function auth.uid() returns uuid language sql stable as $f$select nullif(current_setting('qa.uid',true),'')::uuid$f$;
 create function upt_private.is_app_owner(uuid) returns boolean language sql stable as $f$select false$f$;
 create table public.profiles (id uuid primary key,approved boolean,account_blocked boolean);
 create function public.upt_can_manage_administration() returns boolean language sql stable as $f$select auth.uid()='${manager}'$f$;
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
 create table public.inventory_items(id uuid primary key,event_id uuid,workplace_id uuid,is_active boolean,catalog_item_id uuid,name text,available_quantity integer);
 grant usage on schema auth,upt_private to authenticated,anon,service_role;
 alter default privileges in schema upt_private grant select,insert,update,delete on tables to service_role;
 alter default privileges in schema upt_private grant execute on functions to service_role;
 insert into profiles values ('${staff}',true,false),('${another}',true,false),('${manager}',true,false);
 insert into events values ('${event}','live',now()-interval '1 hour',now()+interval '1 hour'),
 ('${otherEvent}','live',now()-interval '1 hour',now()+interval '1 hour'),
 ('${preEvent}','draft',now()+interval '1 day',now()+interval '2 days');
 insert into workplaces values ('${ownTokens}','${event}',true,'01'),('${ownBar}','${event}',true,'02'),
 ('${ownMerch}','${event}',true,'03'),('${otherDesk}','${otherEvent}',true,'04'),('${preDesk}','${preEvent}',true,'05');
 insert into shifts values
 ('${origShift}','${staff}','${event}','${ownTokens}','active','accepted','event',now()-interval '1 hour',now()+interval '1 hour'),
 ('${barShift}','${staff}','${event}','${ownBar}','scheduled','accepted','event',now()-interval '1 hour',now()+interval '1 hour'),
 ('${merchShift}','${staff}','${event}','${ownMerch}','confirmed','accepted','event',now()-interval '1 hour',now()+interval '1 hour');
 insert into work_sessions values ('${session}','${staff}','${event}','${origShift}','active',now()-interval '10 minutes',null);
 `)
 await db.exec(await migration('20261118095730_deny_blocked_in_central_approval_guard'))
 await db.exec(extract(await migration('20260927091501_canonical_live_workplace_status'),
  /create or replace function upt_private\.current_session_workplace[\s\S]+?from public,anon,authenticated;/))
 await db.exec(extract(await migration('20260922210724_uptilldawn_operational_security'),
  /CREATE OR REPLACE FUNCTION public\.upt_confirm_workplace_transition[\s\S]+?\$function\$\s*;/))
 for(const name of ['20261204194000_admin_register_catalog','20261204214500_admin_paper_token_tariffs',
  '20261205185000_dormant_own_register_receipts'])await db.exec(await migration(name))
 const preflight=await readFile(new URL('./production-preflight-readonly.sql',import.meta.url),'utf8')
 const proof=extract(preflight,/SELECT 'own_register_receipt_foundation_is_private'[\s\S]+?(?=\s+UNION ALL)/)
 const measure=()=>single(`with installed_release_migrations as (select version from supabase_migrations.schema_migrations),
 checks(name,required,value) as (${proof}) select value from checks`)
 assert.equal(await measure(),false,'release requires an actual migration record')
 await q("insert into supabase_migrations.schema_migrations values ('20261205185000','dormant_own_register_receipts')")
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
}finally{await db.close()}
