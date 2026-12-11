import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {dirname,join} from 'node:path'
import {pathToFileURL} from 'node:url'

const pkg=process.argv[2]
const {PGlite}=await import(pkg?pathToFileURL(pkg).href:'@electric-sql/pglite')
const {btree_gist}=await import(pkg?pathToFileURL(join(dirname(pkg),'contrib/btree_gist.js')).href:'@electric-sql/pglite/contrib/btree_gist')
const sql=await readFile(new URL('../supabase/upgrades/candidates/20261210203200_ordinary_cash_drawer_windows.sql',import.meta.url),'utf8')
const countSql=await readFile(new URL('../supabase/upgrades/candidates/20261210203600_ordinary_cash_drawer_confirmation.sql',import.meta.url),'utf8')
const listSql=await readFile(new URL('../supabase/upgrades/candidates/20261210205000_ordinary_cash_drawer_listing.sql',import.meta.url),'utf8')
const activationSql=await readFile(new URL('../supabase/upgrades/candidates/20261210212000_ordinary_cash_drawer_activation.sql',import.meta.url),'utf8')
const uid=n=>'40000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [event,foreignEvent,desk,otherDesk,firstWindow,secondWindow,otherWindow,staffA,staffB]=Array.from({length:9},(_,i)=>uid(i+1))
const db=new PGlite({extensions:{btree_gist}})
const scalar=async(sql,params=[]) => (await db.query(sql,params)).rows[0].result
const deny=(fn,code)=>assert.rejects(fn,error=>error.code===code)
const admin=uid(90),maker=uid(91),secondAdmin=uid(92)
const changeSignature='public.upt_own_register_admin_change_drawer(uuid,uuid,text,uuid,uuid,timestamptz,timestamptz,boolean)'
const planSignature='public.upt_own_register_admin_plan_drawer(uuid,uuid,text,uuid,timestamptz,timestamptz)'
const countSignature='public.upt_own_register_admin_drawer_count(text,uuid,uuid,text,uuid,uuid,text,integer,integer,boolean)'
const actor=id=>db.query("select set_config('qa.uid',$1,false)",[id??''])
try{
 await db.exec(`create role anon; create role authenticated; create role service_role;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $uid$select nullif(current_setting('qa.uid',true),'')::uuid$uid$;
  create function public.upt_is_admin() returns boolean language sql stable as $gate$select auth.uid() in ('${admin}','${secondAdmin}','${maker}')$gate$;
  create schema upt_private; grant usage on schema upt_private to anon,authenticated,service_role;
  create function upt_private.is_app_owner(id uuid) returns boolean language sql stable as $owner$select id='${maker}'$owner$;
  create function upt_private.own_register_assert_admin_event(e uuid) returns void language plpgsql as $gate$
   begin if e<>'${event}' or public.upt_is_admin() is not true then raise exception 'denied' using errcode='42501';end if;end$gate$;
  create table public.events(id uuid primary key,name text not null,status text default 'published',
   start_at timestamptz default '2026-07-01T22:00:00Z',end_at timestamptz default '2100-01-01T00:00:00Z');
  create table public.workplaces(id uuid primary key,event_id uuid not null,is_active boolean default true);
  create table upt_private.own_register_token_desks(event_id uuid,workplace_id uuid,enabled boolean);
  create table upt_private.own_register_merch_desks(event_id uuid,workplace_id uuid,enabled boolean);
  create table upt_private.paper_register_bars(event_id uuid,workplace_id uuid,enabled boolean);
  create table upt_private.paper_register_events(event_id uuid primary key,mode text not null);
  create table upt_private.own_register_receipts(id uuid primary key,event_id uuid not null,workplace_id uuid not null,
   station text not null,operator_id uuid not null,recorded_at timestamptz not null,cash_cents integer not null default 400);
  alter table upt_private.own_register_receipts enable row level security;`)
 await db.query("insert into public.events values($1,'Ordinary event'),($2,'Other event')",[event,foreignEvent])
 await db.query("insert into upt_private.paper_register_events values($1,'own'),($2,'eventpay')",[event,foreignEvent])
 await db.query('insert into public.workplaces values($1,$2),($3,$2)',[desk,event,otherDesk])
 await db.query('insert into upt_private.own_register_merch_desks values($1,$2,true)',[event,desk])
 await db.query('insert into upt_private.own_register_token_desks values($1,$2,false)',[event,otherDesk])
 const insert=(id,eventId,workplace,station,actor,at)=>db.query(
  'insert into upt_private.own_register_receipts(id,event_id,workplace_id,station,operator_id,recorded_at) values($1,$2,$3,$4,$5,$6)',
  [uid(id),eventId,workplace,station,actor,at])
 const start='2026-07-01T22:00:00Z', seam='2026-07-02T00:00:00Z',end='2026-07-02T03:00:00Z'
 await insert(20,event,desk,'merch',staffA,'2026-07-01T23:00:00Z')
 await db.exec(sql)
 const window=(id,workplace,station,from,to,registered='2026-07-01T12:00:00Z')=>db.query(
  'insert into upt_private.own_register_drawer_windows(id,workplace_id,station,starts_at,ends_at,registered_at) values($1,$2,$3,$4,$5,$6)',
  [id,workplace,station,from,to,registered])
 await window(firstWindow,desk,'merch',start,seam)
 await window(secondWindow,desk,'merch',seam,end)
 await window(otherWindow,otherDesk,'tokens',start,seam)
 await deny(()=>window(uid(10),desk,'merch','2026-07-01T23:00:00Z',end),'23P01')
 await deny(()=>window(uid(11),desk,'tokens',start,seam),'23P01')
 await deny(()=>window(uid(12),desk,'bar',end,'2026-07-02T04:00:00Z'),'23514')
 await deny(()=>window(uid(13),desk,'merch',end,end),'23514')
 await deny(()=>window(uid(14),desk,'merch',end,'infinity'),'23514')
 await deny(()=>window(uid(15),desk,'merch',end,'2026-07-02T04:00:00Z','2026-07-02T03:30:00Z'),'23514')
 await insert(21,event,desk,'merch',staffA,start)
 await insert(22,event,desk,'merch',staffB,'2026-07-01T23:45:00Z')
 await insert(23,event,desk,'merch',staffA,seam)
 await insert(24,event,desk,'merch',staffA,end)
 await insert(25,event,otherDesk,'tokens',staffB,start)
 await insert(26,event,desk,'bar',staffB,start)
 await insert(27,foreignEvent,desk,'merch',staffB,start)
 await db.query('insert into upt_private.own_register_receipts(id,event_id,workplace_id,station,operator_id,recorded_at,drawer_window_id) values($1,$2,$3,$4,$5,$6,$7)',
  [uid(28),event,desk,'merch',staffB,start,otherWindow])
 const got=await db.query('select drawer_window_id from upt_private.own_register_receipts order by id')
 assert.deepEqual(got.rows.map(r=>r.drawer_window_id),[null,firstWindow,firstWindow,secondWindow,null,otherWindow,null,null,firstWindow])
 await deny(()=>db.query('update upt_private.own_register_receipts set drawer_window_id=$1 where id=$2',[otherWindow,uid(21)]),'23503')
 await deny(()=>db.query("update upt_private.own_register_drawer_windows set ends_at=ends_at-interval '1 minute' where id=$1",[firstWindow]),'55000')
 await deny(()=>db.query('delete from upt_private.own_register_drawer_windows where id=$1',[secondWindow]),'55000')
 await window(uid(16),desk,'merch','2099-01-01T22:00:00Z','2099-01-02T00:00:00Z')
 await db.exec(countSql)
 await db.exec(listSql)
 for(const role of ['anon','authenticated','service_role']){
  assert.equal(await scalar("select has_table_privilege($1,'upt_private.own_register_drawer_windows','insert,select,update,delete') result",[role]),false)
  assert.equal(await scalar("select has_function_privilege($1,'upt_private.own_register_assign_drawer_window()','execute') result",[role]),false)
  assert.equal(await scalar("select has_function_privilege($1,'upt_private.own_register_protect_drawer_window()','execute') result",[role]),false)
  assert.equal(await scalar("select has_function_privilege($1,$2,'execute') result",[role,countSignature]),false)
  assert.equal(await scalar("select has_table_privilege($1,'upt_private.own_register_drawer_counts','insert,select,update,delete') result",[role]),false)
 }
 console.log('PASS drawer windows: shared operators, adjacent boundaries, overlap denial, unchanged history, exact scope and private grants')

 // The authenticated grant exists only inside this disposable test, never in the candidate.
 const listSignature='public.upt_own_register_admin_drawer_windows(uuid,uuid)'
 for(const role of ['anon','authenticated','service_role']){
  assert.equal(await scalar("select has_function_privilege($1,$2,'execute') result",[role,listSignature]),false)
  assert.equal(await scalar("select has_function_privilege($1,$2,'execute') result",[role,planSignature]),false)
  assert.equal(await scalar("select has_function_privilege($1,$2,'execute') result",[role,changeSignature]),false)
 }
 await db.exec('grant execute on function '+countSignature+' to authenticated; grant execute on function '+listSignature+' to authenticated; grant execute on function '+planSignature+' to authenticated; grant execute on function '+changeSignature+' to authenticated')
 const list=(eventId=event,workplace=null)=>scalar('select public.upt_own_register_admin_drawer_windows($1,$2) result',[eventId,workplace])
 const plan=(window=uid(70),from='2098-12-01T22:00:00Z',to='2098-12-02T03:00:00Z',workplace=desk,station='merch',evt=event)=>
  scalar('select public.upt_own_register_admin_plan_drawer($1,$2,$3,$4,$5,$6) result',[evt,workplace,station,window,from,to])
 const change=(period=uid(70),request=uid(72),from=null,to=null,confirmed=true,workplace=desk,station='merch',evt=event)=>
  scalar('select public.upt_own_register_admin_change_drawer($1,$2,$3,$4,$5,$6,$7,$8) result',[evt,workplace,station,period,request,from,to,confirmed])
 const send=(command,period=secondWindow,request=null,fingerprint=null,opening=null,counted=null,confirmed=null,workplace=desk,station='merch',eventId=event)=>
  scalar('select public.upt_own_register_admin_drawer_count($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) result',
   [command,eventId,workplace,station,period,request,fingerprint,opening,counted,confirmed])
 await db.exec('set role authenticated')
 for(const deniedActor of [null,staffA,maker]){
  await actor(deniedActor)
  await deny(()=>send('preview'),'42501')
  await deny(()=>list(),'42501')
  await deny(()=>plan(),'42501')
  await deny(()=>change(),'42501')
 }
 await actor(admin)
 const listed=await list()
 assert.equal(listed.status,'listed')
 assert.equal(listed.eventId,event)
 assert.equal(listed.workplaceId,null)
 assert.equal(listed.hasOrphans,true)
 assert.deepEqual(listed.desks,[{workplaceId:desk,station:'merch'}])
 assert.deepEqual(new Set(listed.windows.map(row=>row.id)),new Set([firstWindow,secondWindow,otherWindow,uid(16)]))
 const scoped=await list(event,otherDesk)
 assert.equal(scoped.workplaceId,otherDesk)
 assert.equal(scoped.hasOrphans,false)
 assert.deepEqual(scoped.desks,[])
 assert.deepEqual(scoped.windows.map(row=>row.id),[otherWindow])
 await deny(()=>list(event,uid(98)),'42501')
 await deny(()=>list(foreignEvent),'42501')
 await deny(()=>plan(uid(71),start,seam),'22023')
 await deny(()=>plan(uid(71),'2099-12-31T23:59:00Z','2100-01-01T00:01:00Z'),'22023')
 await deny(()=>plan(uid(71),'infinity','infinity'),'22023')
 await deny(()=>plan(uid(71),undefined,undefined,otherDesk,'tokens'),'42501')
 await deny(()=>plan(uid(71),undefined,undefined,desk,'bar'),'42501')
 const planned=await plan()
 assert.equal(planned.status,'planned')
 assert.equal(planned.id,uid(70))
 assert.deepEqual(await plan(),planned)
 await deny(()=>plan(uid(71)),'23P01')
 await deny(()=>plan(uid(70),undefined,'2098-12-02T02:00:00Z'),'23505')
 await actor(secondAdmin)
 await deny(()=>plan(),'23505')
 await actor(admin)
 assert.equal((await list(event,desk)).windows.filter(row=>row.id===uid(70)&&row.canChange===true).length,1)
 await deny(()=>change(uid(70),uid(72),null,null,false),'22023')
 await deny(()=>change(secondWindow),'55000')
 await deny(()=>change(uid(70),uid(72),'2099-01-01T22:10:00Z','2099-01-01T23:10:00Z'),'23P01')
 assert.equal((await list(event,desk)).windows.some(row=>row.id===uid(70)),true)
 const correct=()=>change(uid(70),uid(72),'2098-12-01T22:15:00Z','2098-12-02T03:00:00Z')
 const corrected=await correct()
 assert.equal(corrected.status,'corrected')
 assert.deepEqual(await correct(),corrected)
 await deny(()=>change(uid(70),uid(72),'2098-12-01T22:20:00Z','2098-12-02T03:00:00Z'),'23505')
 await deny(()=>change(uid(70),uid(73)),'23505')
 await deny(()=>send('preview',uid(70)),'42501')
 assert.equal((await list(event,desk)).windows.some(row=>row.id===uid(70)),false)
 assert.equal((await list(event,desk)).windows.some(row=>row.id===uid(72)),true)
 const cancel=()=>change(uid(72),uid(74))
 const cancelled=await cancel()
 assert.equal(cancelled.status,'cancelled')
 assert.deepEqual(await cancel(),cancelled)
 assert.equal((await list(event,desk)).windows.some(row=>row.id===uid(72)),false)
 assert.equal((await plan(uid(75))).status,'planned','cancelled periods do not reserve the drawer')
 assert.equal((await send('preview',firstWindow)).status,'unattributed-history')
 assert.equal((await send('preview',uid(16))).status,'window-open')
 await deny(()=>send('confirm',uid(16),uid(52),'a'.repeat(64),0,0,true),'22023')
 await deny(()=>send('confirm',firstWindow,uid(53),'a'.repeat(64),0,0,true),'40001')
 await deny(()=>send('preview',otherWindow),'42501')
 await deny(()=>send('preview',secondWindow,null,null,null,null,null,desk,'bar'),'42501')
 assert.equal(await send('read'),null)
 const prior=await send('preview')
 assert.equal(prior.receiptCount,1)
 assert.equal(prior.bookedCents,400)
 await deny(()=>send('confirm',secondWindow,uid(50),prior.fingerprint,300,1105,false),'22023')

 await db.exec('reset role')
 await insert(29,event,desk,'merch',staffB,'2026-07-02T00:01:00Z')
 await db.exec('set role authenticated')
 await deny(()=>send('confirm',secondWindow,uid(50),prior.fingerprint,300,1105,true),'40001')
 const fresh=await send('preview')
 assert.notEqual(fresh.fingerprint,prior.fingerprint)
 assert.equal(fresh.bookedCents,800)
 const confirm=()=>send('confirm',secondWindow,uid(50),fresh.fingerprint,300,1105,true)
 const saved=await confirm()
 assert.equal(saved.differenceCents,5)
 assert.equal(saved.receiptCount,2)
 assert.deepEqual(await confirm(),saved)
 assert.deepEqual(await send('read'),saved)
 await deny(()=>send('confirm',secondWindow,uid(51),fresh.fingerprint,300,1105,true),'55000')
 await actor(secondAdmin)
 await deny(confirm,'55000')
 assert.deepEqual(await send('read'),saved)
 await db.exec('reset role')
 await deny(()=>insert(30,event,desk,'merch',staffB,'2026-07-02T01:00:00Z'),'55000')
 assert.equal(await scalar('select count(*)::int result from upt_private.own_register_drawer_counts'),1)
 await db.query('delete from upt_private.own_register_drawer_windows where id=$1',[uid(16)])
 assert.equal(await scalar('select count(*)::int result from upt_private.own_register_drawer_windows where cancelled_at is not null'),2)
 console.log('PASS drawer changes: confirmed, ledger untouched, no overlap, stale/changed exact request rejected, no hard deletion')
 console.log('PASS drawer setup: scope, enabled exact station, future bounds, overlap and exact signed replay')
 console.log('PASS drawer listing: admin scope, workplace filter, unassigned cash warning and no operational grants')
 console.log('PASS drawer confirmation: role and exact scope, open/unattributed denial, stale preview, single stored count, replay and late-booking guard')
 // Run the actual opt-in activation SQL on the disposable database, not on Main.
 await db.exec(activationSql)
 await db.exec('revoke usage on schema upt_private from anon')
 const ready=async()=>{
  await db.exec('set role anon')
  try{return await scalar('select public.upt_ordinary_drawer_closeout_ready() result')}
  finally{await db.exec('reset role')}
 }
 assert.equal(await ready(),true)
 await db.exec('alter table upt_private.own_register_receipts disable trigger own_register_receipt_drawer_window_closed')
 assert.equal(await ready(),false)
 await db.exec('alter table upt_private.own_register_receipts enable trigger own_register_receipt_drawer_window_closed')
 await db.exec('grant select(opening_cents) on upt_private.own_register_drawer_counts to authenticated')
 assert.equal(await ready(),false)
 await db.exec('revoke select(opening_cents) on upt_private.own_register_drawer_counts from authenticated')
 await db.exec('grant execute on function '+planSignature+' to service_role')
 assert.equal(await ready(),false)
 await db.exec('revoke execute on function '+planSignature+' from service_role')
 assert.equal(await ready(),true)
 await db.exec([listSignature,planSignature,countSignature,changeSignature].map(sig=>'revoke execute on function '+sig+' from authenticated').join(';'))
 assert.equal(await ready(),false)
 assert.equal(await scalar('select count(*)::int result from upt_private.own_register_drawer_counts'),1)
 console.log('PASS drawer release: metadata-only anon check, exact narrow grants, trigger/column drift denied, disable preserves saved count')

}finally{await db.close()}
