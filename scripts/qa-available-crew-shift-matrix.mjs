import assert from "node:assert/strict"
import {readFile} from "node:fs/promises"
import {pathToFileURL} from "node:url"
const modulePath=process.argv[2]
assert.ok(modulePath?.startsWith("/"))
const {PGlite}=await import(pathToFileURL(modulePath).href)
const db=new PGlite()
const source=async name=>readFile(new URL("../supabase/migrations/"+name,import.meta.url),"utf8")
const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0")
const start="2026-12-10T12:00:00Z",end="2026-12-10T15:00:00Z"
try {
 await db.exec(`
 create role anon; create role authenticated; create role service_role;
 create schema auth; create schema upt_private;
 create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('qa.actor',true),'')::uuid
 $$;
 create function public.upt_is_approved() returns boolean language sql stable as $$
  select current_setting('qa.approved',true)='true'
 $$;
 create function public.upt_is_admin(uid uuid) returns boolean language sql stable as $$
  select coalesce(uid='00000000-0000-4000-8000-000000000001' and auth.uid()=uid,false)
 $$;
 create table public.events(id uuid primary key,start_at timestamptz,end_at timestamptz);
 create table public.workplaces(id uuid primary key,event_id uuid,is_active boolean);
 create table public.profiles(id uuid primary key,role text,approved boolean,account_blocked boolean);
 create table public.event_availability(event_id uuid,user_id uuid,response text,setup_available boolean,breakdown_available boolean);
 create table public.event_members(event_id uuid,user_id uuid,event_role text,primary key(event_id,user_id));
 create table public.shifts(id uuid primary key default gen_random_uuid(),event_id uuid,workplace_id uuid,user_id uuid,role_name text,
  scheduled_start timestamptz,scheduled_end timestamptz,start_time timestamptz,end_time timestamptz,overlap_allowed boolean,status text,shift_kind text);
 create function upt_private.shift_capacity_would_exceed(uuid,uuid,timestamptz,timestamptz,uuid)
 returns boolean language sql stable as $$ select current_setting('qa.full',true)='true' $$;
 insert into public.events values ('${id(10)}','2026-12-10 10:00:00+00','2026-12-10 20:00:00+00');
 insert into public.workplaces values ('${id(11)}','${id(10)}',true);
 insert into public.profiles values ('${id(12)}','staff',true,false);
 insert into public.event_availability values ('${id(10)}','${id(12)}','can',true,true);
 `)
 const shift=await source("20260927014242_workplace_capacity_planning.sql")
 const from=shift.indexOf("create or replace function public.upt_create_shift(")
 const next=shift.indexOf("create or replace function public.upt_update_shift(",from)
 assert.ok(from>=0&&next>from)
 await db.exec(shift.slice(from,next))
 await db.exec(await source("20261204105800_atomic_available_crew_shift.sql"))
 const action=(options={})=>db.query(
  "select public.upt_assign_available_crew_shift($1::uuid,$2::uuid,$3::uuid,$4,$5::timestamptz,$6::timestamptz,$7,$8) as id",
  [options.event??id(10),id(11),id(12),"Crew",options.start??start,end,options.overlap??false,options.kind??"event"]
 )
 const count=async table=>(await db.query("select count(*)::int as n from public."+table)).rows[0].n
 const scope=(role="authenticated",who=id(1))=>db.exec(`set local role ${role}; select set_config('qa.actor','${who}',true); select set_config('qa.approved','true',true);`)
 let exercised=0
 for(const kind of ["event","setup","breakdown"]){
  for(const [name,prep,options,actor,allowed,prior] of [
   ["normal","",{},id(1),true,0],
   ["preserve-role",`insert into public.event_members values ('${id(10)}','${id(12)}','responsible_lead');`,{},id(1),true,1],
   ["full","select set_config('qa.full','true',true);",{},id(1),false,0],
   ["unavailable","update public.event_availability set response='cant',setup_available=false,breakdown_available=false;",{},id(1),false,0],
   ["blocked","update public.profiles set account_blocked=true;",{},id(1),false,0],
   ["wrong-event","",{event:id(99)},id(1),false,0],
   ["wrong-period","",{start:"2026-12-09T08:00:00Z"},id(1),kind==="setup",0],
   ["staff","",{},id(2),false,0],
   ["anon","",{},id(1),false,0],
   ["overlap",`insert into public.shifts(event_id,workplace_id,user_id,scheduled_start,scheduled_end,status) values ('${id(10)}','${id(11)}','${id(12)}','${start}','${end}','scheduled');`,{},id(1),false,0],
  ]){
   await db.exec("begin;"+prep)
   await scope(name==="anon"?"anon":"authenticated",actor)
   if(allowed){
    const result=await action({...options,kind})
    assert.match(result.rows[0].id,/^[a-f0-9-]{36}$/)
    await db.exec("reset role")
    assert.equal(await count("event_members"),1)
    if(prior)assert.equal((await db.query("select event_role from event_members")).rows[0].event_role,"responsible_lead")
   }else{
    // SAVEPOINT lets us read the same enclosing fixture after a real SQL error.
    await db.exec("savepoint before_assignment")
    await assert.rejects(action({...options,kind}),undefined,name+" "+kind)
    await db.exec("rollback to savepoint before_assignment; reset role")
    assert.equal(await count("event_members"),prior,name+" "+kind)
    assert.equal(await count("shifts"),name==="overlap"?1:0,name+" "+kind)
   }
   await db.exec("rollback")
   exercised++
  }
 }
 console.log("PASS "+exercised+" signed shift combinations across event/setup/breakdown; rejected shifts do not change event membership")
}finally{await db.close()}
