import {readFileSync} from "node:fs"
import {pathToFileURL} from "node:url"
import assert from "node:assert/strict"

export async function verifyDriverMileage(modulePath) {
 const {PGlite}=await import(pathToFileURL(modulePath).href)
 const db=new PGlite()
 try{
  await db.exec(`
   create role anon;
   create role authenticated;
   create schema auth;
   create schema upt_private;
   create function auth.uid() returns uuid language sql stable
    as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   create function public.upt_is_admin(uuid) returns boolean language sql stable as $$select false$$;
   create function upt_private.guestlist_backstage_workplace(uuid) returns uuid language sql stable
    as $$select '00000000-0000-0000-0000-000000000090'::uuid$$;
   create table public.work_sessions (id uuid primary key,user_id uuid,started_at timestamptz,ended_at timestamptz);
   create table public.driver_sessions (
    id uuid primary key,work_session_id uuid,task_id uuid,user_id uuid,event_id uuid,
    started_at timestamptz default now(),ended_at timestamptz,end_latitude numeric,end_longitude numeric,
    expected_km numeric(10,2),actual_km numeric(10,2),artist_arrival_notified_at timestamptz);
   create table public.upt_audit_logs (actor_id uuid,action text,entity_type text,entity_id uuid,metadata jsonb);
   create table public.driver_task_details (task_id uuid,direction text,passenger_name text,guestlist_entry_id uuid);
   create table public.crew_notifications (user_id uuid,title text,body text,link text,kind text);
   create table public.responsible_assignments (user_id uuid,event_id uuid,workplace_id uuid);
   create table public.chat_channels (id uuid,kind text,event_id uuid,workplace_id uuid,created_at timestamptz default now());
   create table public.messages (user_id uuid,sender_id uuid,channel_id uuid,body text,content text,event_id uuid,workplace_id uuid);
   create table public.profiles (id uuid,role text,approved boolean,account_blocked boolean);
   insert into public.work_sessions values
    ('00000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000001',now(),null);
   insert into public.driver_sessions (id,work_session_id,task_id,user_id,event_id,expected_km) select
    ('00000000-0000-0000-0000-0000000000'||r)::uuid,'00000000-0000-0000-0000-000000000010',
    case when r=21 then '00000000-0000-0000-0000-000000000030'::uuid end,
    '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000040',12 from generate_series(21,24) r;
   insert into public.driver_task_details values
    ('00000000-0000-0000-0000-000000000030','pickup','Testartist','00000000-0000-0000-0000-000000000050');
   insert into public.responsible_assignments values
    ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000040','00000000-0000-0000-0000-000000000090');
   insert into public.chat_channels (id,kind,event_id,workplace_id) values
    ('00000000-0000-0000-0000-000000000060','workplace','00000000-0000-0000-0000-000000000040','00000000-0000-0000-0000-000000000090');
  `)
  await db.exec(readFileSync(new URL("../supabase/migrations/20261203222500_driver_measured_mileage.sql",import.meta.url),"utf8"))
  const ride=n=>"00000000-0000-0000-0000-0000000000"+n
  const stop=(n,km)=>db.query("select public.upt_stop_driving($1::uuid,50.9,4.7,$2::numeric)",[ride(n),km])
  await db.exec("set role anon")
  await assert.rejects(stop(21,null),/permission denied/)
  await db.exec("set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-000000000002'")
  await assert.rejects(stop(21,null),/Geen actieve Driving-registratie/)
  await db.exec("set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001'")
  await stop(21,null)
  await stop(22,0)
  await stop(23,5.75)
  for(const invalid of [-1,100000000,"NaN"])await assert.rejects(stop(24,invalid),/Ongeldige rijafstand/)
  await assert.rejects(stop(21,null),/Geen actieve Driving-registratie/)
  const {rows:[summary]}=await db.query("select total_km from public.upt_driver_time_summary('00000000-0000-0000-0000-000000000010')")
  assert.equal(Number(summary.total_km),5.75)
  await db.exec("reset role")
  const {rows}=await db.query("select actual_km,expected_km,ended_at is not null as stopped,artist_arrival_notified_at is not null as arrived from public.driver_sessions order by id")
  assert.deepEqual(rows.map(r=>[r.actual_km===null?null:Number(r.actual_km),Number(r.expected_km),r.stopped,r.arrived]),[[null,12,true,true],[0,12,true,false],[5.75,12,true,false],[null,12,false,false]])
  const {rows:[arrival]}=await db.query("select (select count(*)::int from public.crew_notifications where kind='driver_artist_arrival') as notices,(select count(*)::int from public.messages) as messages")
  assert.deepEqual(arrival,{notices:1,messages:1})
  const {rows:[audit]}=await db.query("select metadata from public.upt_audit_logs where entity_id=$1",[ride(21)])
  assert.equal(audit.metadata.actual_km,null)
  assert.equal(audit.metadata.expected_km,12)
  console.log("PASS driver mileage: unmeasured, zero, signed ownership, recorded total, Backstage notification and audit")
 }finally{await db.close()}
}
