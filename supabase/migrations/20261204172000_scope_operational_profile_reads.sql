-- Profiles remain inaccessible directly (private personnel data). Bind the
-- administrator predicate to the current signed actor, not a supplied ID.
create or replace function upt_private.can_read_portal_role_directory()
returns boolean language sql stable security definer
set search_path = ''
as $$
 select exists(
   select 1 from public.profiles actor
   where actor.id=(select auth.uid())
     and actor.role='admin' and actor.approved=true and actor.account_blocked=false
 );
$$;
revoke all on function upt_private.can_read_portal_role_directory() from public, anon, authenticated;
grant execute on function upt_private.can_read_portal_role_directory() to authenticated;

-- Preserve the existing self policy and the exact real-Admin predicate.
-- A direct reference to the closed profiles table caused SQLSTATE 42501.
alter policy portal_role_admin_read on public.portal_role_assignments
using ((select upt_private.can_read_portal_role_directory()));

create or replace function public.upt_visible_operational_profiles()
returns table(
 id uuid, full_name text, phone_number text, profile_photo_url text,
 role text, approved boolean, account_blocked boolean, preferred_workplace_id uuid
)
language sql stable security definer
set search_path = ''
as $$
 with actor as (
   select auth.uid() as id, public.upt_is_admin() as can_manage
 )
 select p.id,p.full_name,p.phone_number,p.profile_photo_url,p.role::text,
        p.approved,p.account_blocked,p.preferred_workplace_id
 from public.profiles p cross join actor a
 where a.id is not null
   and not upt_private.is_app_owner(p.id)
   and ((p.id=a.id and not coalesce(p.account_blocked,false)) or a.can_manage);
$$;
revoke all on function public.upt_visible_operational_profiles() from public, anon, authenticated;
grant execute on function public.upt_visible_operational_profiles() to authenticated;

-- Use the already-authorized live sessions as the only input. Never turn
-- an arbitrary list of user IDs into a directory for a Responsible.
create or replace function public.upt_manager_live_sessions_with_names()
returns table(session_id uuid,user_id uuid,event_id uuid,shift_id uuid,
 workplace_id uuid,workplace_name text,started_at timestamptz,full_name text)
language sql stable security definer set search_path = ''
as $$
 select s.session_id,s.user_id,s.event_id,s.shift_id,s.workplace_id,
        s.workplace_name,s.started_at,p.full_name
 from public.upt_manager_live_sessions() s
 left join public.profiles p on p.id=s.user_id and p.approved
 where auth.uid() is not null
   and public.upt_is_approved()
   and not upt_private.is_app_owner(s.user_id)
 order by s.workplace_name,s.started_at,s.session_id;
$$;
revoke all on function public.upt_manager_live_sessions_with_names() from public, anon, authenticated;
grant execute on function public.upt_manager_live_sessions_with_names() to authenticated;

-- Keep the existing same-workplace Staff scope and hide the Maker identity.
create or replace function public.upt_staff_workplace_live_status_visible()
returns table(session_id uuid,user_id uuid,full_name text,workplace_id uuid,
 workplace_name text,status text)
language sql stable security definer set search_path = ''
as $$
 select s.session_id,s.user_id,s.full_name,s.workplace_id,s.workplace_name,s.status
 from public.upt_staff_workplace_live_status() s
 where auth.uid() is not null
   and public.upt_is_approved()
   and not upt_private.is_app_owner(s.user_id)
 order by s.workplace_name,s.full_name,s.session_id;
$$;
revoke all on function public.upt_staff_workplace_live_status_visible() from public, anon, authenticated;
grant execute on function public.upt_staff_workplace_live_status_visible() to authenticated;
