import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {resolveVisiblePortals} from '../lib/portal-access.ts'
const {PGlite}=await import(process.argv[2]?pathToFileURL(process.argv[2]).href:'@electric-sql/pglite')
const db=new PGlite()
const uuid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const [head,left,right,staff,office,owner,blocked,rep,legacy,chat,event]=Array.from({length:11},(_,i)=>uuid(i+1))
const matrix={}
const query=(text,params=[])=>db.query(text,params)
const actor=async id=>{
 await db.exec('reset role');await query("select set_config('qa.uid',$1,false)",[id??''])
 await db.exec(id?'set role authenticated':'set role anon')
}
const entitlement=async()=>await query('select * from public.upt_my_portal_assignments()')
const hasAccess=async()=>(await query('select public.upt_can_manage_administration() allowed')).rows[0].allowed
const grantCount=async id=>Number((await query("select count(*) n from public.portal_role_assignments where user_id=$1 and portal='administration' and approved and revoked_at is null",[id])).rows[0].n)
try{
 await db.exec(`
 create role anon;create role authenticated;create role service_role;
 create schema auth;create schema upt_private;create schema upt_administration_private;
 grant usage on schema auth,upt_private,upt_administration_private to authenticated,anon;
 create function auth.uid() returns uuid language sql stable as $f$select nullif(current_setting('qa.uid',true),'')::uuid$f$;
 create table profiles(id uuid primary key,role text,approved boolean,account_blocked boolean);
 create table portal_role_assignments(user_id uuid,portal text,role text,approved boolean,approved_by uuid,approved_at timestamptz,revoked_at timestamptz,primary key(user_id,portal,role));
 create table upt_organization_leadership(slot text primary key,user_id uuid unique,assigned_by uuid,assigned_at timestamptz default now(),managed_portal_grant boolean default false);
 create table upt_personnel_role_slots(user_id uuid primary key,role_one text,role_two text,updated_by uuid,updated_at timestamptz default now());
 create table upt_audit_logs(actor_id uuid,action text,entity_type text,entity_id uuid,metadata jsonb);
 create table events(id uuid primary key default gen_random_uuid(),name text,venue text,start_at timestamptz,end_at timestamptz,start_date timestamptz,end_date timestamptz,status text,created_by uuid,updated_at timestamptz,address text,latitude numeric(9,6),longitude numeric(9,6));
 create table crew_notifications(user_id uuid,title text,body text,link text,kind text);
 create table timesheets(id uuid primary key,event_id uuid,status text);
 create table admin_obligation_notifications(obligation_id uuid,user_id uuid,due_at timestamptz,unique(obligation_id,user_id,due_at));
 create table admin_operational_obligations(id uuid,title text,kind text,status text,due_at timestamptz);
 create table admin_automation_runs(delivered integer,error_code text);
 create table push_subscriptions(user_id uuid,locale text,updated_at timestamptz);
 create table chat_channels(id uuid primary key,name text,kind text);
 create table promotion_discipline(user_id uuid,permanently_blocked boolean,blocked_until timestamptz);
 create function upt_private.is_app_owner(id uuid) returns boolean language sql stable as $f$select coalesce(id='${owner}',false)$f$;
 create function public.upt_is_approved() returns boolean language sql stable security definer as $f$select exists(select 1 from public.profiles where id=auth.uid() and approved and not account_blocked)$f$;
 create function public.upt_is_admin(uid uuid default auth.uid()) returns boolean language sql stable security definer as $f$select upt_private.is_app_owner(uid) or exists(select 1 from public.profiles where id=uid and approved and not account_blocked and role='admin')$f$;
 insert into profiles values
 ('${head}','admin',true,false),('${left}','staff',true,false),('${right}','responsible_lead',true,false),
 ('${staff}','staff',true,false),('${office}','staff',true,false),('${owner}','staff',true,false),
 ('${blocked}','staff',true,true),('${rep}','staff',true,false),('${legacy}','staff',true,false);
 insert into upt_organization_leadership(slot,user_id,assigned_by) values('head','${head}','${head}'),('left_hand','${left}','${head}'),('right_hand','${right}','${head}');
 insert into portal_role_assignments(user_id,portal,role,approved) values('${office}','administration','administrative_staff',true);
 insert into chat_channels values('${chat}','Admin · Administratie','organization');
 insert into events(id,name,status,created_by) values('${event}','Existing fixture','live','${head}');
 `)
 await db.exec(await readFile(new URL('../supabase/migrations/20261204204200_administration_access_from_leadership.sql',import.meta.url),'utf8'))
 await db.exec('create trigger intake after insert or update on timesheets for each row execute function public.upt_notify_administration_timesheet()')
 for(const [id,role] of [[head,'admin'],[left,'staff'],[right,'responsible_lead']]){
  assert.equal(await grantCount(id),0,'no stored grant for leader')
  await actor(id)
  const rows=(await entitlement()).rows
  assert.deepEqual(rows,[{portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}])
  assert.equal(await hasAccess(),true)
  const allowed=await resolveVisiblePortals(async()=>({data:rows,error:null}),{approved:true,blocked:false,isOwner:false,realIsAdmin:role==='admin',role})
  assert.ok(allowed.includes('administration'))
  matrix[id===head?'head':id===left?'left':'right']={role,rows,allowed}
  const permanent=(await query('select public.upt_is_admin() as admin')).rows[0].admin
  assert.equal(permanent,id===head,'deputies never become permanent admin')
  await assert.rejects(query('select upt_private.administration_leadership($1)',[id]),{code:'42501'})
  await actor(null);await db.exec('reset role')
  assert.equal((await query('select upt_private.chat_standard_allowed($1,$2) value',[chat,id])).rows[0].value,true)
 }
 for(const id of [staff,blocked]){
  await actor(id);assert.equal(await hasAccess(),false);assert.deepEqual((await entitlement()).rows,[])
 }
 await actor(null);await assert.rejects(entitlement(),{code:'42501'})
 await actor(left)
 await assert.rejects(query("select public.upt_administration_save_event_draft($1,'Foreign draft',now(),now()+interval '1 day',null)",[event]),{code:'42501'})
 const draft=(await query("select public.upt_administration_save_event_draft(null,'Deputy draft',now(),now()+interval '1 day',null) id")).rows[0].id
 await actor(right)
 await assert.rejects(query("select public.upt_administration_save_event_draft($1,'Other deputy draft',now(),now()+interval '1 day',null)",[draft]),{code:'42501'})
 await assert.rejects(query("select public.upt_leadership_assign('left_hand',$1)",[right]),{code:'42501'})
 await db.exec('reset role')
 assert.equal((await query('select status from events where id=$1',[draft])).rows[0].status,'draft')
 // The located draft uses the exact same base leadership/portal guards as the original.
 await db.exec(await readFile(new URL('../supabase/migrations/20261208175001_administration_event_draft_location.sql',import.meta.url),'utf8'))
 const saveLocation="select public.upt_administration_save_located_event_draft($1,'Located draft',now(),now()+interval '1 day','Fixture Hall',$2,$3,$4) id"
 const readLocation=id=>query('select name,status,created_by,address,latitude::float8,longitude::float8 from events where id=$1',[id]).then(r=>r.rows[0])
 await actor(office)
 const located=(await query(saveLocation,[null,'  Fixture Street 4  ',0,179.75])).rows[0].id
 const previous=(await query("select public.upt_administration_save_event_draft($1,'Legacy name change',now(),now()+interval '1 day','New Hall') id",[located])).rows[0].id
 assert.equal(previous,located)
 for(const [address,lat,lon] of [['Partial',null,4],['Out of range',91,4],['Non-finite','NaN',4],['x'.repeat(501),null,null]]){
  await assert.rejects(query(saveLocation,[located,address,lat,lon]),{code:'22023'})
 }
 for(const id of [null,staff,blocked,right]){
  await actor(id)
  await assert.rejects(query(saveLocation,[located,'Forbidden',null,null]),{code:'42501'})
 }
 await actor(head)
 await assert.rejects(query(saveLocation,[event,'Published event',null,null]),{code:'42501'})
 await db.exec('reset role')
 await db.exec('set role service_role')
 await assert.rejects(query(saveLocation,[located,'No service grants',null,null]),{code:'42501'})
 await db.exec('reset role')
 assert.deepEqual(await readLocation(located),{name:'Legacy name change',status:'draft',created_by:office,address:'Fixture Street 4',latitude:0,longitude:179.75})
 await actor(left)
 assert.equal((await query(saveLocation,[draft,'Deputy Street 7',50.12,4.62])).rows[0].id,draft)
 await actor(head)
 assert.equal((await query(saveLocation,[located,'Manually changed address',null,null])).rows[0].id,located)
 await db.exec('reset role')
 assert.deepEqual(await readLocation(located),{name:'Located draft',status:'draft',created_by:office,address:'Manually changed address',latitude:null,longitude:null})
 assert.equal((await readLocation(event)).address,null)
 console.log('Located event drafts: real database persisted and reloaded GPS, preserved legacy edits, rejected invalid and foreign/live changes.')
 await query("insert into timesheets values($1,$2,'submitted')",[uuid(30),event])
 await query("update timesheets set status='submitted' where id=$1",[uuid(30)])
 const all=(await query("select user_id from crew_notifications where kind='timesheet' order by user_id")).rows.map(x=>x.user_id)
 assert.deepEqual(all,[head,left,right,office])
 await query("insert into admin_operational_obligations values($1,'Due fixture','tasks','open',now()-interval '1 day')",[uuid(31)])
 assert.equal((await query('select upt_administration_private.run_deadline_notifications() n')).rows[0].n,4)
 assert.equal((await query('select upt_administration_private.run_deadline_notifications() n')).rows[0].n,0)
 await actor(head)
 await query("select public.upt_admin_set_two_personnel_roles($1,'left_hand','staff',false)",[rep])
 await db.exec('reset role')
 assert.equal(await grantCount(rep),0)
 await actor(rep);assert.equal(await hasAccess(),true)
 await actor(left);assert.equal(await hasAccess(),false)
 await actor(head)
 await assert.rejects(query("select public.upt_admin_set_two_personnel_roles($1,'staff',null,false)",[head]),{code:'23514'})
 await query("select public.upt_admin_set_two_personnel_roles($1,'staff',null,false)",[rep])
 await actor(rep);assert.equal(await hasAccess(),false,'removing a deputy works with no secondary role')
 await db.exec('reset role')
 await query("update profiles set account_blocked=true where id=$1",[head])
 await actor(head)
 await assert.rejects(query("select public.upt_leadership_assign('left_hand',$1)",[rep]),{code:'42501'})
 await db.exec('reset role')
 await query("update profiles set account_blocked=false where id=$1",[head])
 await actor(head)
 await query("select public.upt_leadership_assign('right_hand',$1)",[office])
 await query("select public.upt_leadership_assign('right_hand',null)")
 await actor(office);assert.equal(await hasAccess(),true,'explicit grant remains after direct slot removal')
 await db.exec('reset role')
 await query("insert into portal_role_assignments(user_id,portal,role,approved) values($1,'administration','administrative_staff',true)",[legacy])
 await query("insert into upt_organization_leadership(slot,user_id,managed_portal_grant) values('right_hand',$1,true)",[legacy])
 await actor(head);await query("select public.upt_leadership_assign('right_hand',null)")
 await actor(legacy);assert.equal(await hasAccess(),false,'legacy leadership-generated role is revoked when slot is removed')
 // Apply the original table read policy to the synthetic schema before exercising the new invoker RPC.
 await db.exec(`reset role;
  alter table public.upt_personnel_role_slots enable row level security;
  grant select on public.upt_personnel_role_slots to authenticated;
  create policy upt_personnel_role_slots_admin_read on public.upt_personnel_role_slots
    for select to authenticated using (public.upt_is_admin() or user_id=(select auth.uid()));`)
 await db.exec(await readFile(new URL('../supabase/migrations/20261213090305_personnel_role_revision_guard.sql',import.meta.url),'utf8'))
 const revision=(await query("select updated_at::text from public.upt_personnel_role_slots where user_id=$1",[rep])).rows[0].updated_at
 const save=(first,second,expected,slot=1)=>query(
  "select public.upt_admin_set_personnel_roles_if_current($1,$2,$3,false,$4,$5)",[rep,first,second,expected,slot])
 const savedPair=()=>query("select role_one,role_two,updated_at::text from public.upt_personnel_role_slots where user_id=$1",[rep]).then(r=>r.rows[0])
 const auditCount=()=>query("select count(*)::int as n from public.upt_audit_logs where entity_id=$1 and action='PERSONNEL_TWO_ROLES_CHANGED'",[rep]).then(r=>r.rows[0].n)
 const startAudits=await auditCount()
 await actor(head)
 await assert.rejects(save('staff','promotion',null,2),{code:'40001'})
 await save('staff','promotion',revision,2)
 const updated=await savedPair()
 assert.notEqual(updated.updated_at,revision)
 assert.equal(updated.role_two,'promotion')
 await assert.rejects(save('responsible_lead',null,revision),{code:'40001'})
 await assert.rejects(save('responsible_lead',null,updated.updated_at),{code:'40001'})
 assert.deepEqual(await savedPair(),updated)
 await save('responsible_lead','promotion',updated.updated_at)
 const final=await savedPair()
 assert.equal(final.role_one,'responsible_lead')
 assert.equal(final.role_two,'promotion')
 for(const id of [null,staff,blocked,left]){
  await actor(id)
  await assert.rejects(save('staff',null,final.updated_at),{code:'42501'})
 }
 await db.exec('reset role')
 assert.deepEqual(await savedPair(),final)
 assert.equal(await auditCount(),startAudits+2,'only the two confirmed saves may write audit rows')
 console.log('Personnel roles: stale revision and changed untouched slot rejected, second role retained, no unauthorized or duplicate writes.')
 // Re-run the exact CI lifecycle SQL with the original profile guard and
 // synthetic auth profile provisioning, entirely inside disposable PGlite.
 await db.exec(`reset role;
  select set_config('qa.uid','',false);
  truncate public.upt_organization_leadership,public.portal_role_assignments,public.profiles;
  create table auth.users(id uuid primary key,email text);
  create or replace function auth.uid() returns uuid language sql stable as $f$
   select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
  $f$;
  create function auth.qa_provision_profile() returns trigger language plpgsql as $f$
  begin insert into public.profiles values(new.id,'staff',false,false);return new;end $f$;
  create trigger qa_provision_profile after insert on auth.users for each row execute function auth.qa_provision_profile();`)
 const original=await readFile(new URL('../supabase/migrations/20261109112256_single_head_and_two_deputies.sql',import.meta.url),'utf8')
 const profileGuard=original.split('create or replace function upt_private.guard_single_head_profile()')[1]?.split('-- Explicit appointment interface')[0]
 assert.ok(profileGuard?.includes('create trigger upt_single_head_profile_gate'))
 await db.exec('create or replace function upt_private.guard_single_head_profile()'+profileGuard)
 const sql=await readFile(new URL('../tests/sql/single_head_leadership_lifecycle.sql',import.meta.url),'utf8')
 const checks=await db.exec(sql)
 assert.ok(checks.some(r=>r.rows?.[0]?.result?.startsWith('PASS: one Head')))
 assert.equal((await query('select count(*)::int as n from auth.users')).rows[0].n,0,'lifecycle fixture must roll back')
 if(process.argv.includes('--emit-matrix'))console.log('SIGNED_ADMIN_MATRIX '+JSON.stringify(matrix))
 console.log('Leadership: no saved role needed for Head, Left or Right; signed portal access and draft, no cross-role admin, blocked/revoked access, explicit entitlement preserved, notifications once.')
}finally{await db.close()}
