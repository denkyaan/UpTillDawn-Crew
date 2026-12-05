import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
const root=fileURLToPath(new URL('../',import.meta.url))
const dependency=process.argv[2]
assert.ok(dependency,'Local PGlite module path required')
const {PGlite}=await import(pathToFileURL(resolve(dependency)).href)
const db=new PGlite()
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [admin,member,staff,outsider,event,legacy,crewTask,promoTask,promoWrong,oldGeneral,legacyAssignment,legacyGeneral]=Array.from({length:12},(_,i)=>id(i+1))
const authAs=async user=>{await db.exec('reset role');await db.query("select set_config('qa.uid',$1,false)",[user]);await db.exec('set role authenticated')}
const sql=readFileSync(resolve(root,'supabase/migrations/20261108015413_promotion_task_management.sql'),'utf8')
function routine(prefix){const start=sql.indexOf(prefix);const end=sql.indexOf('$$;',start);assert.ok(start>=0&&end>start);return sql.slice(start,end+3)}
try{
 await db.exec(`
 create role authenticated;create role anon;
 create schema auth;create schema upt_private;
 create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('qa.uid',true),'')::uuid $f$;
 create function public.upt_is_admin() returns boolean language sql stable as $f$ select auth.uid()='${admin}' $f$;
 create function upt_private.promotion_task_access() returns boolean language sql stable as $f$ select auth.uid()='${member}' $f$;
 create function public.upt_promotion_is_blocked() returns boolean language sql stable as $f$ select false $f$;
 create function upt_private.event_operational(uuid) returns boolean language sql stable as $f$ select $1='${event}' $f$;
 create function public.upt_feature_allowed(text,uuid,uuid) returns boolean language sql stable as $f$ select true $f$;
 create table public.tasks(id uuid primary key,event_id uuid,workplace_id uuid,promotion_only boolean not null default false,title text,description text);
 create table public.task_assignments(id uuid default gen_random_uuid() primary key,user_id uuid,task_id uuid,assigned_by uuid,status text,confirmed_at timestamptz,updated_at timestamptz,unique(task_id,user_id));
 create table public.event_members(event_id uuid,user_id uuid);
 create table public.shifts(event_id uuid,workplace_id uuid,user_id uuid,status text);
 create table public.upt_audit_logs(actor_id uuid,action text,entity_type text,entity_id uuid,metadata jsonb);
 create table public.crew_notifications(user_id uuid,title text,body text,kind text,link text);
 create table public.profiles(id uuid primary key,approved boolean,account_blocked boolean);
 create table public.portal_role_assignments(user_id uuid,portal text,role text,approved boolean,revoked_at timestamptz);
 create table public.promotion_discipline(user_id uuid,permanently_blocked boolean,blocked_until timestamptz);
 create table public.promotion_evidence(assignment_id uuid);
 grant usage on schema auth,upt_private to authenticated;
 grant select on public.tasks,public.task_assignments to authenticated;
 insert into profiles values ('${member}',true,false),('${staff}',true,false);
 insert into portal_role_assignments values ('${member}','promotion','promoter',true,null);
 insert into event_members values ('${event}','${member}'),('${event}','${staff}');
 insert into public.tasks(id,event_id,title) values ('${legacy}','${event}','Legacy event promotion'),('${crewTask}','${event}','Regular task'),('${promoTask}','${event}','Explicit event promotion'),('${promoWrong}','${event}','Unavailable member');
 insert into public.tasks(id,event_id,title,promotion_only) values ('${oldGeneral}',null,'Existing general promotion',true);
 insert into public.task_assignments(id,user_id,task_id,status) values
 ('${legacyAssignment}','${member}','${legacy}','NOT STARTED'),('${legacyGeneral}','${member}','${oldGeneral}','NOT STARTED');
 `)
 for(const prefix of ['create function upt_private.require_promotion_task_member','create function upt_private.start_promotion_task','create function public.upt_start_promotion_task'])await db.exec(routine(prefix))
 await db.exec('revoke all on function public.upt_start_promotion_task(uuid),upt_private.start_promotion_task(uuid) from public;grant execute on function public.upt_start_promotion_task(uuid),upt_private.start_promotion_task(uuid) to authenticated')
 await db.exec(readFileSync(resolve(root,'supabase/migrations/20261205131000_distinguish_new_promotion_task_assignments.sql'),'utf8'))
 await db.exec('create trigger notify_task_assignment after insert on public.task_assignments for each row execute function public.upt_notify_task_assignment(); create trigger require_confirmed_promotion before insert on public.promotion_evidence for each row execute function upt_private.promotion_evidence_confirmation();')
 const legacyRows=(await db.query('select id,portal_scope,status from public.task_assignments order by id')).rows
 assert.deepEqual(legacyRows,[{id:legacyAssignment,portal_scope:null,status:'NOT STARTED'},{id:legacyGeneral,portal_scope:null,status:'NOT STARTED'}])
 const crew=(await db.query("insert into public.task_assignments(user_id,task_id,status) values($1,$2,'NOT STARTED') returning id,portal_scope",[member,crewTask])).rows[0]
 assert.equal(crew.portal_scope,'event_operations')
 await authAs(outsider)
 await assert.rejects(db.query('select public.upt_admin_assign_event_promotion_task($1,$2)',[promoTask,member]),{code:'42501'})
 await authAs(admin)
 const assign=(t,u)=>db.query('select public.upt_admin_assign_event_promotion_task($1,$2) as id',[t,u])
 await assert.rejects(assign(crewTask,member),{code:'23505'})
 await assert.rejects(assign(legacy,member),{code:'23505'})
 await assert.rejects(assign(promoWrong,staff),{code:'42501'})
 const assigned=(await assign(promoTask,member)).rows[0].id
 assert.equal((await assign(promoTask,member)).rows[0].id,assigned)
 await db.exec('reset role')
 assert.deepEqual((await db.query('select body,link from crew_notifications order by body')).rows,[
  {body:'Explicit event promotion',link:'/portals/promotion/tasks'},{body:'Regular task',link:'/tasks'}
 ])
 assert.equal((await db.query('select portal_scope from task_assignments where id=$1',[assigned])).rows[0].portal_scope,'promotion')
 for(const rejected of [crew.id,assigned])await assert.rejects(db.query('insert into public.promotion_evidence values($1)',[rejected]),{code:'42501'})
 await authAs(member)
 assert.deepEqual((await db.query('select * from public.upt_my_promotion_assignment_summary()')).rows,[{not_started:2,in_progress:0,unclassified:1}])
 const start=a=>db.query('select public.upt_start_promotion_task($1) as id',[a])
 await assert.rejects(start(crew.id),{code:'42501'})
 for(const yes of [assigned,legacyAssignment,legacyGeneral])assert.equal((await start(yes)).rows[0].id,yes)
 assert.deepEqual((await db.query('select * from public.upt_my_promotion_assignment_summary()')).rows,[{not_started:0,in_progress:2,unclassified:1}])
 await authAs(staff)
 assert.deepEqual((await db.query('select * from public.upt_my_promotion_assignment_summary()')).rows,[{not_started:0,in_progress:0,unclassified:0}])
 await db.exec('reset role')
 await db.query('insert into public.promotion_evidence values($1)',[assigned])
 assert.equal((await db.query('select count(*)::int as n from upt_audit_logs where action=$1',['TASK_ASSIGNED'])).rows[0].n,1)
 await authAs(member)
 const classify=(a,scope)=>db.query('select public.upt_admin_classify_event_task_assignment($1,$2) as id',[a,scope])
 await assert.rejects(classify(legacyAssignment,'promotion'),{code:'42501'})
 await db.exec('reset role')
 await db.query('insert into public.promotion_evidence values($1)',[legacyAssignment])
 await authAs(admin)
 await assert.rejects(classify(legacyAssignment,'event_operations'),{code:'42501'})
 await assert.rejects(classify(legacyGeneral,'promotion'),{code:'42501'})
 assert.equal((await classify(legacyAssignment,'promotion')).rows[0].id,legacyAssignment)
 await assert.rejects(classify(legacyAssignment,'promotion'),{code:'23505'})
 await db.exec('reset role')
 assert.deepEqual((await db.query('select portal_scope,status from task_assignments where id=$1',[legacyAssignment])).rows,[{portal_scope:'promotion',status:'IN PROGRESS'}])
 assert.equal((await db.query('select count(*)::int as n from upt_audit_logs where action=$1',['TASK_PORTAL_SCOPE_CLASSIFIED'])).rows[0].n,1)
 assert.equal((await db.query('select status from task_assignments where id=$1',[crew.id])).rows[0].status,'NOT STARTED')
 console.log('Promotion and operations scope, unchanged legacy, restricted writes, correct notifications, confirmed evidence and one audit.')
}finally{await db.close()}
