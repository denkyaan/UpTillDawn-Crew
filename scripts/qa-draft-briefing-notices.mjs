import assert from "node:assert/strict"
import {readFile} from "node:fs/promises"
import {pathToFileURL} from "node:url"
const modulePath=process.argv[2]
assert.ok(modulePath?.startsWith("/"))
const {PGlite}=await import(pathToFileURL(modulePath).href)
const db=new PGlite()
try{
 await db.exec(`
 create table public.events(id uuid primary key,status text not null);
 create table public.profiles(id uuid primary key,approved boolean,role text);
 create function public.upt_is_admin(uid uuid) returns boolean language sql as $$ select exists(select 1 from public.profiles where id=uid and role='admin') $$;
 create table public.event_members(event_id uuid,user_id uuid);
 create table public.shifts(event_id uuid,workplace_id uuid,user_id uuid,status text);
 create table public.responsible_assignments(event_id uuid,workplace_id uuid,user_id uuid);
 create table public.crew_notifications(user_id uuid,title text,body text,kind text,link text);
 create table public.briefings(id integer generated always as identity,event_id uuid,workplace_id uuid,title text);
 insert into public.events values ('00000000-0000-4000-8000-000000000001','draft'),('00000000-0000-4000-8000-000000000002','published');
 insert into public.profiles values ('00000000-0000-4000-8000-000000000003',true,'admin'),('00000000-0000-4000-8000-000000000004',true,'staff');
 insert into public.event_members values ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004'),('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000004');
 `)
 await db.exec(await readFile(new URL("../supabase/migrations/20261204104500_skip_draft_briefing_notices.sql",import.meta.url),"utf8"))
 await db.exec("create trigger upt_briefing_notify after insert or update of title on public.briefings for each row execute function public.upt_notify_briefing_change()")
 await db.exec("insert into public.briefings(event_id,title) values ('00000000-0000-4000-8000-000000000001','Private draft'); update public.briefings set title='Private changed' where id=1")
 assert.equal((await db.query("select count(*)::int as n from crew_notifications")).rows[0].n,0)
 await db.exec("insert into public.briefings(event_id,title) values ('00000000-0000-4000-8000-000000000002','Published briefing'); update public.briefings set title='Published changed' where id=2")
 assert.deepEqual((await db.query("select body,count(*)::int as n from crew_notifications group by body order by body")).rows,[{body:"Published briefing",n:2},{body:"Published changed",n:2}])
 assert.equal((await db.query("select count(*)::int as n from briefings")).rows[0].n,2)
 console.log("PASS published notices unchanged; draft insert and update create no notices and keep briefings")
}finally{await db.close()}
