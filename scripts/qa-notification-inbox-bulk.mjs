import assert from "node:assert/strict"
import {readFile} from "node:fs/promises"
import {pathToFileURL} from "node:url"

const modulePath=process.argv[2]
assert.ok(modulePath?.startsWith("/"))
const {PGlite}=await import(pathToFileURL(modulePath).href)
const db=new PGlite()
try{
 await db.exec(`
 create role anon; create role authenticated; create role service_role;
 create schema auth; grant usage on schema auth to authenticated;
 create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('qa.actor',true),'')::uuid
 $$;
 create function public.upt_is_approved() returns boolean language sql stable as $$
  select current_setting('qa.approved',true)='true'
 $$;
 create table public.crew_notifications(id uuid primary key default gen_random_uuid(),user_id uuid not null,kind text,created_at timestamptz not null default now(),read_at timestamptz);
 alter table public.crew_notifications enable row level security;
 create policy own_notifications on public.crew_notifications for select to authenticated using(user_id=auth.uid());
 grant select on public.crew_notifications to authenticated;
 insert into public.crew_notifications(user_id,kind)
 select '00000000-0000-4000-8000-000000000001','briefing' from generate_series(1,120);
 insert into public.crew_notifications(user_id,kind) values
 ('00000000-0000-4000-8000-000000000001','error_report'),
 ('00000000-0000-4000-8000-000000000002','briefing');
 insert into public.crew_notifications(user_id,kind,created_at) values
 ('00000000-0000-4000-8000-000000000001','briefing',now()+interval '1 hour');
 `)
 await db.exec(await readFile(new URL("../supabase/migrations/20261204103500_notification_inbox_bulk_actions.sql",import.meta.url),"utf8"))
 const query=async sql=>(await db.query(sql)).rows[0]
 const target=(await query("select id from crew_notifications where user_id='00000000-0000-4000-8000-000000000002'")).id
 const single=(await query("select id from crew_notifications where user_id='00000000-0000-4000-8000-000000000001' and kind='briefing' and created_at<now() limit 1")).id
 await db.exec("set role anon")
 await assert.rejects(db.query("select public.upt_manage_own_notification_inbox('read_all')"),{code:"42501"})
 await db.exec("reset role; set role authenticated; select set_config('qa.actor','00000000-0000-4000-8000-000000000001',false); select set_config('qa.approved','false',false)")
 await assert.rejects(db.query("select public.upt_manage_own_notification_inbox('read_all')"),{code:"42501"})
 await db.exec("select set_config('qa.approved','true',false)")
 assert.equal((await query("select public.upt_manage_own_notification_inbox('read_all') as n")).n,121)
 assert.equal((await query("select public.upt_manage_own_notification_inbox('read_all') as n")).n,0)
 assert.equal((await db.query("select public.upt_manage_own_notification_inbox('dismiss_one',$1) as n",[target])).rows[0].n,0)
 assert.equal((await db.query("select public.upt_manage_own_notification_inbox('dismiss_one',$1) as n",[single])).rows[0].n,1)
 assert.equal((await query("select public.upt_manage_own_notification_inbox('dismiss_all') as n")).n,119)
 assert.equal((await query("select count(*)::int as n from crew_notifications")).n,2)
 await db.exec("reset role")
 assert.deepEqual(await query("select count(*)::int as total,count(*) filter(where dismissed_at is not null)::int as hidden,count(*) filter(where user_id='00000000-0000-4000-8000-000000000002' and read_at is null and dismissed_at is null)::int as other from crew_notifications"),{total:123,hidden:120,other:1})
 console.log("PASS inbox: 120 rows, actor and cutoff, archive not delete, protected error, single/bulk, anon/blocked")
}finally{await db.close()}
