// Run only against a fresh disposable PostgreSQL adapter with connect().
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

assert.equal(process.argv.length,3,'Provide the fresh local PostgreSQL fixture adapter.')
const {PGlite}=await import(pathToFileURL(resolve(process.argv[2])).href)
const db=new PGlite()
const uuid=n=>'20000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [task,event,driver,recipient,post,other]=[1,2,3,4,5,6].map(uuid)
const sql=file=>readFileSync(new URL('../supabase/migrations/'+file,import.meta.url),'utf8')
const change='select public.upt_driver_set_trip_status($1,$2,$3)'
const stamp=async()=> (await db.query("select proacl,oid::int from pg_proc where oid='public.upt_driver_set_trip_status(uuid,text,timestamptz)'::regprocedure")).rows
const result=async()=> (await db.query("select status,extract(epoch from eta_at)::int eta,completed_at,(select count(*)::int from public.crew_notifications) count from public.driver_task_details")).rows[0]
const begin=async(client,actor=driver,role='authenticated')=>{
 await client.query('begin')
 await client.query("select set_config('app.fixture_actor',$1,true)",[actor])
 assert.ok(['anon','authenticated'].includes(role))
 await client.query('set local role '+role)
}
try{
 await db.exec(`
 create role authenticated nologin;
 create role anon nologin;
 create schema auth;
 create schema upt_private;
 create function auth.uid() returns uuid language sql stable as $f$select nullif(current_setting('app.fixture_actor',true),'')::uuid$f$;
 create function public.upt_is_admin(uuid) returns boolean language sql stable as $f$select false$f$;
 create function upt_private.guestlist_backstage_workplace(uuid) returns uuid language sql stable as $f$select '${post}'::uuid$f$;
 create table public.tasks(id uuid primary key,event_id uuid);
 create table public.task_assignments(task_id uuid,user_id uuid);
 create table public.driver_task_details(task_id uuid primary key,status text not null,estimated_drive_minutes int,
   passenger_name text,eta_at timestamptz,completed_at timestamptz);
 create table public.responsible_assignments(user_id uuid,event_id uuid,workplace_id uuid);
 create table public.crew_notifications(user_id uuid,title text,body text,link text,kind text);
 insert into public.tasks values ('${task}','${event}');
 insert into public.task_assignments values ('${task}','${driver}');
 insert into public.driver_task_details values ('${task}','at_passenger',20,'Fictitious passenger',null,null);
 insert into public.responsible_assignments values ('${recipient}','${event}','${post}');
 `)
 await db.exec(sql('20261005161000_driver_return_eta_server.sql'))
 await db.exec('revoke all on function public.upt_driver_set_trip_status(uuid,text,timestamptz) from public,anon')
 const acl=await stamp()
 const a=await db.connect(),b=await db.connect()
 const pid=(await b.query('select pg_backend_pid() id')).rows[0].id
 const first='2026-01-01T04:05Z',second='2026-01-01T04:06Z'
 for(const revised of [false,true]){
  if(revised){
   await db.exec(sql('20261207115000_driver_trip_status_once.sql'))
   assert.deepEqual(await stamp(),acl)
   await db.exec("update public.driver_task_details set status='at_passenger',eta_at=null; truncate public.crew_notifications")
  }
  await begin(a);await begin(b)
  await a.query(change,[task,'returning',first])
  const waiting=b.query(change,[task,'returning',second])
  let locked=false
  for(let i=0;i<30&&!locked;i++){
   locked=(await db.query("select wait_event_type='Lock' locked from pg_stat_activity where pid=$1",[pid])).rows[0].locked
   if(!locked)await new Promise(r=>setTimeout(r,20))
  }
  await a.query('commit');await waiting;await b.query('commit')
  assert.equal(locked,true,'second request really overlapped the first')
  assert.deepEqual(await result(),{status:'returning',eta:Date.parse(revised?first:second)/1000,completed_at:null,count:revised?1:2})
  assert.deepEqual((await db.query('select distinct user_id from public.crew_notifications')).rows,[{user_id:recipient}])
  console.log(revised?'Candidate: first ETA preserved; exactly one Backstage alert.':'Baseline: second device replaced ETA and sent another Backstage alert.')
 }
 for(const [actor,role,target,status,code] of [
  [driver,'authenticated',task,'at_passenger','55000'],
  [driver,'authenticated',task,'driving','55000'],
  [other,'authenticated',task,'completed','P0001'],
  [driver,'anon',task,'completed','42501'],
 ]){
  await begin(a,actor,role)
  await assert.rejects(a.query(change,[target,status,null]),{code})
  await a.query('rollback')
 }
 await begin(a)
 await a.query(change,[task,'completed',null])
 await a.query('commit')
 const completed=await result()
 assert.equal(completed.status,'completed')
 assert.ok(completed.completed_at)
 await begin(b)
 await b.query(change,[task,'completed',null])
 await b.query('commit')
 assert.deepEqual(await result(),completed,'retry does not reset completion timestamp')
 assert.equal(completed.count,1)
 console.log('Stale steps, unrelated user and anonymous calls denied; retry preserves completion.')
}finally{await db.close()}
