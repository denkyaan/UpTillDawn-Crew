import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'

// Called only inside the in-memory rehearsal, after creating the register
// baseline. This proves an aborted transaction, not recovery of a deployed DB.
export async function rehearseCandidateMigrationBatch({db,migration,preflight,event,staff,manager,localActor,fullDormantAlignment=false,fullOrdinaryCutover=false}){
 const others=[
  ['20261205084500','record_role_watcher_successful_checks','role_watcher_health_checks_are_private'],
  ['20261205122900','event_onboarding_current_briefings','event_onboarding_requires_current_briefings'],
  ['20261205131000','distinguish_new_promotion_task_assignments','promotion_assignment_scope_is_installed'],
  ['20261205140000','owner_bound_god_sql_diagnostics','maker_sql_diagnostics_are_owner_bound'],
  ['20261205185000','dormant_own_register_receipts','own_register_receipt_foundation_is_private'],
  ['20261205192000','private_own_register_settlement','own_register_settlement_remains_private'],
  ['20261205195500','private_own_register_report','own_register_report_remains_private'],
  ['20261205232000','admin_own_register_report_read','own_register_admin_report_is_signed_read_only'],
  ['20261206000600','private_own_register_correction_evidence','own_register_correction_evidence_is_private'],
  ['20261206080600','private_own_register_operator_catalogue','own_register_operator_catalogue_is_private'],
  ['20261206174800','admin_eco_cup_tariff','paper_eco_cup_tariff_is_scoped'],
  ['20261206222800','register_pending_layout_selection','pending_register_layout_is_generation_bound'],
  ['20261207032100','private_own_register_operator_photo','own_register_operator_photo_remains_private'],
  ['20261207102200','independent_backstage_checklist_flags','backstage_checklist_updates_are_independent'],
  ['20261207115000','driver_trip_status_once','driver_trip_status_is_serialized'],
  ['20261207232400','admin_own_receipt_evidence','own_register_admin_receipt_is_exact_read_only'],
  ['20261207235400','admin_register_review_intake','own_register_review_intake_requires_confirmation'],
  ['20261208005200','admin_register_review_pages','own_register_review_pages_are_scoped_read_only'],
  ['20261208012200','admin_register_review_disposition','own_register_review_disposition_is_admin_confirmed'],
  ['20261208175001','administration_event_draft_location','administration_event_draft_location_is_signed'],
  ['20261208191937','maker_error_closure_requires_current_occurrence','maker_error_closure_checks_latest_occurrence'],
 ]
 const alignment=[
  ['20261204172000','scope_operational_profile_reads','scoped_profiles_and_portal_role_reads'],
  ['20261204194000','admin_register_catalog','administration_register_catalog_is_signed_and_dormant'],
  ['20261204201500','admin_event_lifecycle_checklist','admin_event_lifecycle_checklist_is_private'],
  ['20261204201700','admin_register_global_templates','register_global_templates_use_signed_rpc_only'],
  ['20261204204200','administration_access_from_leadership','administration_checks_verified_leadership'],
  ['20261204205200','register_saved_layout_library',null],
  ['20261204205400','register_link_layout_to_event_stock','register_layout_library_and_scoped_stock_trigger'],
  ['20261204214500','admin_paper_token_tariffs','paper_token_tariffs_are_scoped_and_checkout_dormant'],
 ]
 const acl=['20261211011000','restrict_artist_signature_cancellation_execute','artist_signature_cancellation_requires_authenticated_rpc']
 const bundle=fullDormantAlignment?[...alignment,...others,acl]:others
 const checks=bundle.filter(([, ,name])=>name)
 const review=fullDormantAlignment?JSON.parse(await readFile(new URL('./reviewed-pr580-migrations.json',import.meta.url),'utf8')):null
 if(review){
  assert.deepEqual(alignment.map(([v,n])=>v+'_'+n+'.sql'),Object.keys(review.productionAlignment).sort())
  assert.deepEqual(others.map(([v,n])=>v+'_'+n+'.sql'),Object.keys(review.candidateAdditions).sort())
 }
 const query=db.query.bind(db)
 const get=async(sql,params)=> (await query(sql,params)).rows
 assert.deepEqual(others.map(([version])=>version),[...new Set(others.map(([version])=>version))].sort())
 const fixtureTask='f0400000-0000-4000-8000-000000000910'
 const fixtureAssignment='f0400000-0000-4000-8000-000000000911'
 const fixtureMaker='f0400000-0000-4000-8000-000000000912'
 const artistEntry='f0400000-0000-4000-8000-000000000913'
 const makerReport='f0400000-0000-4000-8000-000000000915'
 const makerLast='2026-01-03T10:00:00.123456Z'
 const fixtureMakerToken='fixture-maker-token-00000000000000000000000001'
 const wholeRoutine=(sql,start,delimiter)=>{
  const at=sql.indexOf(start),end=sql.indexOf(delimiter+';',at)
  assert.ok(at>=0&&end>at,start)
  return sql.slice(at,end+delimiter.length+1)
 }
 await db.exec('begin')
 try{
  await db.exec(`
    alter table public.events add column onboarding_required boolean, alter column id set default gen_random_uuid(),
      add column address text, add column latitude numeric(9,6), add column longitude numeric(9,6),
      add column venue text, add column created_by uuid, add column start_date timestamptz,
      add column end_date timestamptz, add column updated_at timestamptz;
    create table public.briefings(id uuid primary key,event_id uuid,required boolean,workplace_id uuid,version integer);
    create table public.briefing_acknowledgements(briefing_id uuid,user_id uuid,version integer,acknowledged_at timestamptz);
    create table public.event_onboarding_progress(event_id uuid,user_id uuid,step text,completed_at timestamptz,unique(event_id,user_id,step));
    insert into public.event_onboarding_progress values ('${event}','${staff}','safety','2026-01-01T00:00:00Z');
    create table public.feature_rollouts(feature_key text primary key,enabled boolean);
    create table public.automation_rules(automation_key text primary key,enabled boolean,last_run_at timestamptz);
    insert into public.automation_rules values ('staff_ops_watch',true,null),('responsible_ops_watch',true,null);
    create function upt_private.automation_enabled(text,boolean) returns boolean language sql stable as $f$
     select coalesce((select enabled from public.automation_rules where automation_key=$1),$2)$f$;
    create function upt_private.refresh_staff_operational_automations() returns integer language sql stable as $f$select 0$f$;
    create function upt_private.refresh_responsible_operational_automations() returns integer language sql stable as $f$select 0$f$;
    create schema cron;
    create table cron.job(jobid bigint primary key,jobname text,database text,schedule text,command text,active boolean);
    create function cron.alter_job(job_id bigint,command text) returns void language sql
     as $f$update cron.job j set command=$2 where j.jobid=$1$f$;
    insert into cron.job values
     (1,'uptilldawn-staff-ops',current_database(),'*/5 * * * *','select upt_private.refresh_staff_operational_automations()',true),
     (2,'uptilldawn-responsible-ops',current_database(),'*/5 * * * *','select upt_private.refresh_responsible_operational_automations()',true);
    create table public.tasks(id uuid primary key,event_id uuid,workplace_id uuid,promotion_only boolean not null,title text,description text);
    create table public.task_assignments(id uuid default gen_random_uuid() primary key,user_id uuid,task_id uuid,assigned_by uuid,
     status text,confirmed_at timestamptz,updated_at timestamptz,unique(task_id,user_id));
    create table public.crew_notifications(user_id uuid,title text,body text,kind text,link text);
    create table public.user_error_reports(id uuid primary key,user_id uuid,status text,reported_count integer,
     last_reported_at timestamptz,resolution_note text,resolved_at timestamptz,updated_at timestamptz,
     route text,error_name text,error_message text,ai_severity text,ai_summary text,maker_action text,created_at timestamptz);
    insert into public.user_error_reports values('${makerReport}','${staff}','needs_maker',2,'${makerLast}',null,null,null,
     '/fixture/old','Fictitious','Fictitious incident','high',null,null,'2026-01-01Z');
    insert into public.user_error_reports (id,user_id,status,reported_count,last_reported_at,created_at)
    select gen_random_uuid(),'${staff}','needs_maker',1,'2026-01-02Z','2026-01-02Z' from generate_series(1,105);
    create table public.driver_task_details(task_id uuid primary key,status text not null,estimated_drive_minutes int,
      passenger_name text,eta_at timestamptz,completed_at timestamptz);
    create table public.responsible_assignments(user_id uuid,event_id uuid,workplace_id uuid);
    create function upt_private.guestlist_backstage_workplace(uuid) returns uuid language sql stable
      as $f$select 'f0400000-0000-4000-8000-000000000914'::uuid$f$;
    insert into public.responsible_assignments values ('${manager}','${event}','f0400000-0000-4000-8000-000000000914');
    insert into public.driver_task_details values ('${fixtureTask}','at_passenger',20,'Fictitious passenger',null,null);
    create table public.promotion_evidence(assignment_id uuid);
    create table public.portal_role_assignments(user_id uuid,portal text,role text,approved boolean,revoked_at timestamptz);
    create table public.promotion_discipline(user_id uuid,permanently_blocked boolean,blocked_until timestamptz);
    create function public.upt_is_admin(uuid) returns boolean language sql stable as $f$select $1='${manager}'$f$;
    create or replace function upt_private.is_app_owner(p_uid uuid) returns boolean language sql stable as $f$select $1='${fixtureMaker}'$f$;
    create table public.artist_backstage_checklists(guestlist_entry_id uuid primary key,event_id uuid not null,
     drinks_ready boolean not null default false,artist_received boolean not null default false,drinks_ready_at timestamptz,
     artist_received_at timestamptz,updated_by uuid,updated_at timestamptz);
    insert into public.artist_backstage_checklists(guestlist_entry_id,event_id) values ('${artistEntry}','${event}');
    create function upt_private.artist_backstage_can_view(uuid,uuid) returns boolean language sql stable
     as $f$select $1='${event}' and $2='${manager}'$f$;
    create schema extensions;
    create function extensions.digest(t text,h text) returns bytea language sql immutable as $f$
     select case when h='sha256' then sha256(convert_to(t,'UTF8')) end$f$;
    create table upt_private.god_mode_sessions(token_hash bytea primary key,expires_at timestamptz not null);
    insert into upt_private.god_mode_sessions values(extensions.digest('${fixtureMakerToken}','sha256'),now()+interval '1 hour');
    insert into public.tasks values ('${fixtureTask}','${event}',null,false,'Historical fixture',null);
    insert into public.task_assignments(id,user_id,task_id,status) values ('${fixtureAssignment}','${staff}','${fixtureTask}','NOT STARTED');
    grant select on public.tasks,public.task_assignments to authenticated;
  `)
  if(fullDormantAlignment)await db.exec(`
   alter table public.profiles add column full_name text, add column phone_number text, add column profile_photo_url text, add column preferred_workplace_id uuid, add column national_register_number text;
   alter table public.portal_role_assignments enable row level security;
   grant select on public.portal_role_assignments to authenticated;
   create policy portal_role_self on public.portal_role_assignments for select to authenticated using(user_id=auth.uid());
   create policy portal_role_admin_read on public.portal_role_assignments for select to authenticated using(public.upt_is_admin());
   create table public.upt_organization_leadership(slot text primary key,user_id uuid unique,assigned_by uuid,assigned_at timestamptz,managed_portal_grant boolean);
   insert into public.upt_organization_leadership(slot,user_id,assigned_by) values('head','${manager}','${manager}');
   create table public.upt_personnel_role_slots(user_id uuid primary key,role_one text,role_two text,updated_by uuid,updated_at timestamptz);
   create table public.timesheets(id uuid primary key,event_id uuid,status text);
   create table public.admin_obligation_notifications(obligation_id uuid,user_id uuid,due_at timestamptz,unique(obligation_id,user_id,due_at));
   create table public.admin_operational_obligations(id uuid,title text,kind text,status text,due_at timestamptz);
   create table public.admin_automation_runs(delivered integer,error_code text);
   create table public.push_subscriptions(user_id uuid,locale text,updated_at timestamptz);
   create table public.chat_channels(id uuid primary key,name text,kind text);
   create schema upt_administration_private;
   create function public.upt_manager_live_sessions()
    returns table(session_id uuid,user_id uuid,event_id uuid,shift_id uuid,workplace_id uuid,workplace_name text,started_at timestamptz)
    language sql as $f$select null::uuid,null::uuid,null::uuid,null::uuid,null::uuid,null::text,null::timestamptz where false$f$;
   create function public.upt_staff_workplace_live_status()
    returns table(session_id uuid,user_id uuid,full_name text,workplace_id uuid,workplace_name text,status text)
    language sql as $f$select null::uuid,null::uuid,null::text,null::uuid,null::text,null::text where false$f$;
   create unique index idx_upt_workplaces_event_name on public.workplaces(event_id,name);
  `)
  if(fullDormantAlignment){
   const priorCancellation=await migration('20261030145023_administration_restore_booking_schema')
   await db.exec(wholeRoutine(priorCancellation,'create or replace function public.upt_cancel_artist_signature_preparation(','$$'))
  }
  const activeProof=fullOrdinaryCutover?await import('./qa-production-ordinary-branch.mjs'):null
  if(activeProof)await activeProof.prepareProductionLegacyFixture(db)
  const oldDraft=await migration('20261204204200_administration_access_from_leadership')
  await db.exec(wholeRoutine(oldDraft,'CREATE OR REPLACE FUNCTION public.upt_administration_save_event_draft(','$$'))
  const onboarding=await migration('20260928072444_platform_operations_intelligence')
  const gate=await migration('20260928074009_onboarding_enforcement_feature_gate')
  const promotion=await migration('20261108015413_promotion_task_management')
  const originalMakerReports=await migration('20260928090414_error_report_ai_recovery')
  const maker=await migration('20261006220000_god_mode_owner_bound_sessions')
  const driver=await migration('20261005161000_driver_return_eta_server')
  const backstage=await migration('20260928101133_guestlist_backstage_artist_arrival')
  for(const [text,start,delimiter] of [
   [driver,'create or replace function public.upt_driver_set_trip_status(','$fn$'],
   [backstage,'create or replace function public.upt_backstage_artist_checklist_update(','$fn$'],
   [onboarding,'create or replace function public.upt_complete_event_onboarding_step(','$fn$'],
   [onboarding,'create or replace function public.upt_event_onboarding_status(','$fn$'],
   [gate,'create or replace function upt_private.require_event_onboarding_before_checkin(','$fn$'],
   ...['create function upt_private.require_promotion_task_member(','create function upt_private.start_promotion_task(',
       'create or replace function public.upt_notify_task_assignment(','create or replace function public.upt_task_reconfirm_after_change(',
       'create function upt_private.promotion_evidence_confirmation('].map(start=>[promotion,start,'$$']),
   [maker,'create or replace function upt_private.god_session_valid(','$$'],
   [originalMakerReports,'create or replace function public.upt_god_error_report_resolve(','$fn$'],
  ])await db.exec(wholeRoutine(text,start,delimiter))
  await db.exec(`
    revoke all on function public.upt_driver_set_trip_status(uuid,text,timestamptz) from public,anon;
    grant execute on function public.upt_driver_set_trip_status(uuid,text,timestamptz),
       public.upt_god_error_report_resolve(text,uuid,text) to authenticated;
    revoke all on function public.upt_complete_event_onboarding_step(uuid,text),public.upt_event_onboarding_status(uuid) from public,anon;
    revoke all on function public.upt_backstage_artist_checklist_update(uuid,boolean,boolean) from public,anon;
    grant execute on function public.upt_backstage_artist_checklist_update(uuid,boolean,boolean) to authenticated;
    grant execute on function public.upt_complete_event_onboarding_step(uuid,text),public.upt_event_onboarding_status(uuid) to authenticated;
    revoke all on function upt_private.require_event_onboarding_before_checkin(),upt_private.god_session_valid(text),
       upt_private.promotion_evidence_confirmation() from public,anon,authenticated;
    create trigger notify_task_assignment after insert on public.task_assignments for each row execute function public.upt_notify_task_assignment();
    create trigger promotion_evidence_confirmation before insert on public.promotion_evidence for each row execute function upt_private.promotion_evidence_confirmation();
  `)
  const snapshot=async()=>Promise.all([
   get(`select n.nspname schema,p.proname,pg_get_function_identity_arguments(p.oid) args,
     md5(pg_get_functiondef(p.oid)) hash,p.proacl::text acl
     from pg_proc p join pg_namespace n on n.oid=p.pronamespace
     where n.nspname in ('public','upt_private') order by 1,2,3`),
   get(`select n.nspname schema,c.relname, c.relrowsecurity, c.relacl::text acl,
     (select jsonb_agg(jsonb_build_array(a.attname,format_type(a.atttypid,a.atttypmod),a.attnotnull,pg_get_expr(d.adbin,d.adrelid)) order by a.attnum)
      from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
      where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped) cols,
     (select jsonb_agg(pg_get_indexdef(i.indexrelid) order by i.indexrelid) from pg_index i where i.indrelid=c.oid) indexes,
     (select jsonb_agg(pg_get_constraintdef(ct.oid) order by ct.conname) from pg_constraint ct where ct.conrelid=c.oid) constraints,
     (select jsonb_agg(pg_get_triggerdef(t.oid) order by t.tgname) from pg_trigger t where t.tgrelid=c.oid and not t.tgisinternal) triggers,
     (select jsonb_agg(jsonb_build_array(p.polname,p.polcmd,p.polroles,pg_get_expr(p.polqual,p.polrelid),pg_get_expr(p.polwithcheck,p.polrelid))
        order by p.polname) from pg_policy p where p.polrelid=c.oid) policies
     from pg_class c join pg_namespace n on n.oid=c.relnamespace
     where n.nspname in ('public','upt_private') and c.relkind in ('r','p') order by 1,2`),
   get('select * from cron.job order by jobid'),
   get('select * from public.automation_rules order by automation_key'),
   get('select * from public.task_assignments order by id'),
   get('select * from public.event_onboarding_progress order by event_id,user_id,step'),
   get('select * from supabase_migrations.schema_migrations order by version'),
   get('select * from public.driver_task_details order by task_id'),
   get('select * from public.events order by id'),
   get('select * from public.user_error_reports order by id'),
   get('select * from public.crew_notifications order by user_id,title,body'),
  ])
  const flags=()=>get('select drinks_ready,artist_received,drinks_ready_at::text,artist_received_at::text from public.artist_backstage_checklists where guestlist_entry_id=$1',[artistEntry])
  const legacy=await flags()
  const toggle='select public.upt_backstage_artist_checklist_update($1,$2,$3)'
  await localActor(manager)
  await db.exec('savepoint stale_controls')
  await db.exec('set local role authenticated')
  await get(toggle,[artistEntry,true,false])
  await get(toggle,[artistEntry,false,true])
  await db.exec('reset role')
  assert.deepEqual((await flags()).map(r=>[r.drinks_ready,r.artist_received]),[[false,true]],'old client sends a stale second flag')
  await db.exec('rollback to savepoint stale_controls')
  const before=await snapshot()
  const verdicts=async()=>{
   const results=new Map((await get(preflight)).map(r=>[r.name,r]))
   return checks.map(([, ,name])=>results.get(name))
  }
  assert.ok((await verdicts()).every(r=>r?.passed===false),'candidate contracts must not pre-exist')
  await db.exec('savepoint candidate_batch')
  try{
   for(const [version,name] of bundle){
    const file=version+'_'+name
    const sql=await migration(file)
    if(review)assert.equal(createHash('sha256').update(sql).digest('hex'),
     (review.productionAlignment[file+'.sql']??review.candidateAdditions[file+'.sql']??(name===acl[1]?'38fbec4b3adf6cb88ed5bd7fe6d3f08a15a871c9b3c977c6574a8d7f51216d41':null)))
    await db.exec(sql)
    await query('insert into supabase_migrations.schema_migrations(version,name) values($1,$2)',[version,name])
   }
   await db.exec('set local role upt_production_preflight')
   assert.deepEqual(await verdicts(),checks.map(([, ,name])=>({name,required:true,passed:true,verdict:'PASS'})))
   await db.exec('reset role')
   if(fullDormantAlignment){
    assert.deepEqual(await get("select to_regclass('public.idx_upt_workplaces_event_name')::text as index_name,to_regclass('public.workplaces_event_id_name_key') is null as canonical_absent"),
     [{index_name:'idx_upt_workplaces_event_name',canonical_absent:true}])
    assert.deepEqual(await get("select to_regprocedure('public.upt_own_register_staff_operational(text,text,uuid,uuid,uuid,uuid,integer,jsonb,integer,integer,boolean)') is null as dormant"),
     [{dormant:true}])
    await localActor(staff)
    await db.exec('set local role authenticated')
    assert.deepEqual(await get('select id from public.upt_visible_operational_profiles()'),[{id:staff}])
    assert.deepEqual(await get('select public.upt_can_manage_administration() allowed'),[{allowed:false}])
    await db.exec('reset role')
    await localActor(manager)
    await db.exec('set local role authenticated')
    assert.deepEqual(await get('select public.upt_can_manage_administration() allowed'),[{allowed:true}])
    assert.deepEqual(await get("select portal,role from public.upt_my_portal_assignments() where portal='administration'"),
     [{portal:'administration',role:'administrative_staff'}])
    await db.exec('reset role')
   }
   const surface=await readFile(new URL('../tests/sql/security-definer-surface.sql',import.meta.url),'utf8')
   const guardStart=surface.indexOf('CREATE TEMP TABLE register_verified_delegates')
   const guardEnd=surface.indexOf('DO $surface$')
   assert.ok(guardStart>=0&&guardEnd>guardStart,'missing canonical release authorization checks')
   const guardSql=surface.slice(guardStart,guardEnd)
   // Negative fixture: changing the first executed private authorization
   // call must still block registration of a public forwarding wrapper.
   await db.exec('savepoint changed_register_guard')
   try{
    await db.exec('alter function upt_private.finish_maker_error_report(text,uuid,text,timestamptz,integer,boolean) reset search_path')
    await assert.rejects(db.exec(guardSql),/exact private authorization delegate/)
   }finally{await db.exec('rollback to changed_register_guard;release changed_register_guard')}
   await db.exec(guardSql)
   assert.deepEqual(await get('select count(*)::int count from register_verified_delegates'),[{count:18}])
   const godGateStart=surface.indexOf('DO $god_session_surface$')
   const godGateEnd=surface.indexOf('\n$god_session_surface$;',godGateStart)
   assert.ok(godGateStart>=0&&godGateEnd>godGateStart,'missing canonical signed Maker session gate')
   const godGate=surface.slice(godGateStart,godGateEnd+'\n$god_session_surface$;'.length)
   await db.exec(godGate)
   for(const [signature,error] of [
    ['public.upt_god_error_report_resolve(text,uuid,text)',/not owner\/session guarded: upt_god_error_report_resolve\(/],
    ['public.upt_god_error_report_resolve_verified(text,uuid,text,timestamptz,integer)',/not owner\/session guarded: upt_god_error_report_resolve_verified\(/],
   ]){
    assert.deepEqual(await get("select has_function_privilege('authenticated',$1,'execute') allowed",[signature]),[{allowed:true}])
    await db.exec('savepoint missing_maker_scope_proof')
    try{
     await query('delete from register_verified_delegates where rpc=$1::regprocedure',[signature])
     await assert.rejects(db.exec(godGate),error)
    }finally{await db.exec('rollback to missing_maker_scope_proof;release missing_maker_scope_proof')}
   }
   await db.exec('drop table register_verified_delegates')
   // Actual signed SQL persists the address alongside its GPS values and is rolled back with the batch.
   await localActor(manager)
   await db.exec('set local role authenticated')
   const location=await get("select public.upt_administration_save_located_event_draft(null,'Batch draft',now(),now()+interval '1 hour','Hall','Loopback Street 4',0,4.125) id")
   await db.exec('reset role')
   assert.deepEqual(await get("select status,venue,address,latitude::float8,longitude::float8 from public.events where id=$1",[location[0].id]),
    [{status:'draft',venue:'Hall',address:'Loopback Street 4',latitude:0,longitude:4.125}])
   const closeIncident='select public.upt_god_error_report_resolve_verified($1,$2,$3,$4,$5) closed'
   const latest=[fixtureMakerToken,makerReport,'Verified closure fixture note',makerLast,2]
   const notificationCount=()=>get("select count(*)::int count from public.crew_notifications where kind='error_report_resolved'")
   await localActor(staff)
   const findIncident='select public.upt_god_open_error_report($1,$2) report'
   await db.exec('savepoint foreign_maker')
   try{
    await db.exec('set local role authenticated')
    await assert.rejects(get(findIncident,latest.slice(0,2)),{code:'42501'})
   }finally{await db.exec('rollback to savepoint foreign_maker')}
   await db.exec('savepoint foreign_maker_close')
   try{
    await db.exec('set local role authenticated')
    await assert.rejects(get(closeIncident,latest),{code:'42501'})
   }finally{await db.exec('rollback to savepoint foreign_maker_close')}
   await localActor(fixtureMaker)
   await db.exec('set local role authenticated')
   const exactIncident=(await get(findIncident,latest.slice(0,2)))[0].report
   assert.equal(exactIncident.id,makerReport)
   assert.equal(exactIncident.reported_count,2)
   assert.equal(exactIncident.route,'/fixture/old')
   assert.equal('user_id' in exactIncident || 'stack_trace' in exactIncident,false)
   assert.deepEqual(await get(findIncident,[fixtureMakerToken,'00000000-0000-4000-8000-00000000a321']),[{report:null}])
   for(const stale of [[...latest.slice(0,4),1],[...latest.slice(0,3),'2026-01-03T10:00:00.123455Z',2],
    [...latest.slice(0,3),null,2],[...latest.slice(0,4),null]]){
    assert.deepEqual(await get(closeIncident,stale),[{closed:false}])
   }
   await db.exec('reset role')
   assert.deepEqual(await notificationCount(),[{count:0}])
   assert.deepEqual(await get('select status,resolved_at from public.user_error_reports where id=$1',[makerReport]),[{status:'needs_maker',resolved_at:null}])
   await db.exec('set local role authenticated')
   assert.deepEqual(await get(closeIncident,latest),[{closed:true}])
   assert.deepEqual(await get(findIncident,latest.slice(0,2)),[{report:null}])
   assert.deepEqual(await get(closeIncident,latest),[{closed:false}])
   await db.exec('reset role')
   assert.deepEqual(await notificationCount(),[{count:1}])
   assert.deepEqual(await get('select status,reported_count,resolution_note from public.user_error_reports where id=$1',[makerReport]),
    [{status:'resolved',reported_count:2,resolution_note:latest[2]}])
   const driverStatus='select public.upt_driver_set_trip_status($1,$2,$3)'
   await localActor(staff)
   await db.exec('set local role authenticated')
   await get(driverStatus,[fixtureTask,'returning','2026-01-01T04:05Z'])
   await get(driverStatus,[fixtureTask,'returning','2026-01-01T04:06Z'])
   await db.exec('reset role')
   assert.deepEqual(await get("select status,extract(epoch from eta_at)::int eta from public.driver_task_details"),
     [{status:'returning',eta:1767240300}])
   assert.equal((await get("select * from public.crew_notifications where kind='driver_status'")).length,1)
   await db.exec('savepoint stale_driver')
   try{
    await db.exec('set local role authenticated')
    await assert.rejects(get(driverStatus,[fixtureTask,'at_passenger',null]),{code:'55000'})
   }finally{await db.exec('rollback to savepoint stale_driver')}
   await localActor(manager)
   await db.exec('set local role authenticated')
   await get(toggle,[artistEntry,true,null])
   await db.exec('reset role')
   const readyAt=(await flags())[0].drinks_ready_at
   assert.ok(readyAt)
   await db.exec('set local role authenticated')
   await get(toggle,[artistEntry,null,true])
   await db.exec('reset role')
   const both=(await flags())[0]
   assert.equal(both.drinks_ready,true)
   assert.equal(both.artist_received,true)
   assert.equal(both.drinks_ready_at,readyAt)
   assert.ok(both.artist_received_at)
   await db.exec('set local role authenticated')
   await get(toggle,[artistEntry,false,null])
   await db.exec('reset role')
   const cleared=(await flags())[0]
   assert.equal(cleared.drinks_ready_at,null)
   assert.equal(cleared.artist_received_at,both.artist_received_at)
   for(const [actor,target,args,msg] of [[staff,artistEntry,[true,null],/Geen toegang/],[manager,artistEntry,[null,null],/Geen wijziging/],
      [manager,fixtureMaker,[true,null],/niet gevonden/]]){
    await db.exec('savepoint denied_toggle')
    try{
     await localActor(actor)
     await db.exec('set local role authenticated')
     await assert.rejects(get(toggle,[target,...args]),msg)
    }finally{await db.exec('rollback to savepoint denied_toggle')}
    assert.deepEqual(await flags(),[cleared])
   }
   assert.deepEqual(await get('select jobid::int id,schedule,active from cron.job order by jobid'),
    [{id:1,schedule:'*/5 * * * *',active:true},{id:2,schedule:'*/5 * * * *',active:true}])
   assert.ok((await get('select command from cron.job')).every(row=>row.command.includes('check_role_operational_automation')))
   for(const key of ['staff_ops_watch','responsible_ops_watch']){
    assert.deepEqual(await get('select upt_private.check_role_operational_automation($1) count',[key]),[{count:0}])
   }
   assert.equal((await get('select * from public.automation_rules where last_run_at is not null')).length,2)
   assert.deepEqual(await get('select portal_scope from public.task_assignments where id=$1',[fixtureAssignment]),[{portal_scope:null}])
   assert.deepEqual(await get('select * from public.event_onboarding_progress order by event_id,user_id,step'),before[5])
   assert.deepEqual(await get('select * from upt_private.own_register_token_desks'),[])
   assert.deepEqual(await get('select * from upt_private.own_register_receipts'),[])
   assert.deepEqual(await get('select * from upt_private.own_register_correction_evidence'),[])
   await localActor(staff)
   await db.exec('set local role authenticated')
   assert.deepEqual(await get('select * from public.upt_my_promotion_assignment_summary()'),
    [{not_started:0,in_progress:0,unclassified:1}])
   await db.exec('reset role')
   await localActor(fixtureMaker)
   await db.exec('set local role authenticated')
   assert.deepEqual(await get("select public.upt_god_sql_diagnostics($1,'connection') result",[fixtureMakerToken]),
    [{result:{ok:true,mode:'managed-diagnostics',readOnly:true}}])
   await db.exec('reset role')
   await localActor(manager)
   await db.exec('set local role authenticated')
   assert.deepEqual(await get('select public.upt_own_register_admin_report($1) result',[event]),[{result:{status:'not_active'}}])
   await db.exec('reset role')
   if(activeProof)await activeProof.rehearseProductionOrdinaryBranch({db,get,verdicts,alignedNames:checks.map(([, ,name])=>name)})
  }finally{await db.exec('rollback to savepoint candidate_batch')}
  assert.deepEqual(await flags(),legacy)
  assert.deepEqual(await snapshot(),before,'aborted batch must restore schema, ACLs, jobs, migration history and old rows exactly')
  assert.ok((await verdicts()).every(r=>r?.passed===false),'rollback must remove all new release contracts')
  console.log(`Candidate transaction: ${bundle.length} exact migration files applied together; ${checks.length}/${checks.length} scoped contracts passed; original definitions, ACLs, cron, history and rows restored on rollback.`)
 }finally{await db.exec('rollback')}
}
