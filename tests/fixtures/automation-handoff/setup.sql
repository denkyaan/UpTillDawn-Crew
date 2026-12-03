-- Empty disposable PostgreSQL only. This must fail first on any app database.
create schema auth;
create role anon;
create role authenticated;
create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('app.fixture_actor',true),'')::uuid
$$;
create function public.upt_is_approved() returns boolean language sql stable as $$
 select auth.uid()='00000000-0000-4000-8000-000000000001'::uuid
$$;
create function public.upt_is_admin(uuid) returns boolean language sql stable as $$
 select $1='00000000-0000-4000-8000-000000000001'::uuid
$$;
create table public.profiles(id uuid primary key, full_name text, approved boolean,
 account_blocked boolean, role text, preferred_workplace_id uuid);
create table public.events(id uuid primary key,status text,start_at timestamptz,end_at timestamptz);
create table public.workplaces(id uuid primary key,event_id uuid,name text,target_staff int,
 catalog_workplace_id uuid,is_active boolean,sort_order int);
create table public.shifts(id uuid primary key,event_id uuid,workplace_id uuid,user_id uuid,
 status text,response_status text,scheduled_start timestamptz,scheduled_end timestamptz);
create table public.event_members(event_id uuid,user_id uuid,primary key(event_id,user_id));
create table public.event_availability(event_id uuid,user_id uuid, response text,
 available_from timestamptz,available_until timestamptz,queue_joined_at timestamptz,primary key(event_id,user_id));
create table public.planning_recommendations(
 event_id uuid,workplace_id uuid,recommended_user_id uuid,role_name text,
 scheduled_start timestamptz,scheduled_end timestamptz,score int,reasons jsonb,
 status text,created_by uuid,updated_at timestamptz
);
create table public.upt_audit_logs(actor_id uuid,action text,entity_type text,entity_id uuid,metadata jsonb);
create table public.portal_role_assignments(user_id uuid,portal text,role text,approved boolean,revoked_at timestamptz);
create table public.crew_notifications(user_id uuid,title text,body text,link text,kind text);
create table public.timesheets(id uuid primary key,event_id uuid,status text);

-- Private scheduler and reminder prerequisites for the disposable regression.
create schema upt_private;
create table auth.users(id uuid primary key, created_at timestamptz, email_confirmed_at timestamptz);
create table public.automation_rules(automation_key text primary key, enabled boolean, last_run_at timestamptz);
create table upt_private.automation_deliveries(id uuid primary key default gen_random_uuid(),
 automation_key text not null, dedupe_key text not null, user_id uuid not null, context jsonb,
 unique(automation_key,dedupe_key,user_id));
create function upt_private.automation_enabled(p_key text,p_default boolean)
returns boolean language sql stable as $$
 select coalesce((select enabled from public.automation_rules where automation_key=p_key),p_default)
$$;
create function upt_private.automation_int(text,text,integer)
returns integer language sql stable as $$ select $3 $$;
create table public.tasks(id uuid primary key,event_id uuid,workplace_id uuid,title text,status text);
create table public.task_assignments(id uuid primary key,task_id uuid,user_id uuid,status text);
create table public.briefings(id uuid primary key,event_id uuid,workplace_id uuid,required boolean,version int);
create table public.briefing_acknowledgements(briefing_id uuid,user_id uuid,version int);
