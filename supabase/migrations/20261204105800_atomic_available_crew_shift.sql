-- Assign the already-available person and their shift in one transaction.
-- Keep the existing authoritative time-window, capacity and overlap checks.
create function public.upt_assign_available_crew_shift(
 p_event uuid,p_workplace uuid,p_user uuid,p_role_name text,p_start timestamptz,p_end timestamptz,
 p_overlap_allowed boolean default false,p_shift_kind text default 'event'
) returns uuid language plpgsql security definer
set search_path = 'pg_catalog','public' as $fn$
declare
 v_actor uuid:=auth.uid();
 v_role text;
 v_available boolean;
begin
 if v_actor is null or not coalesce(public.upt_is_approved(),false)
    or not coalesce(public.upt_is_admin(v_actor),false) then
  raise exception 'Bevoegde beheerder vereist.' using errcode='42501';
 end if;
 if p_shift_kind is null or p_shift_kind not in ('event','setup','breakdown') then
  raise exception 'Ongeldig diensttype.' using errcode='22023';
 end if;
 perform 1 from public.workplaces w where w.id=p_workplace and w.event_id=p_event and w.is_active for update;
 if not found then raise exception 'Selecteer een actieve werkplek van dit evenement.'; end if;
 select p.role into v_role from public.profiles p
 where p.id=p_user and p.approved=true and not coalesce(p.account_blocked,false) for share;
 if not found then raise exception 'Dit account is niet actief of goedgekeurd.'; end if;
 select case p_shift_kind when 'event' then a.response='can'
  when 'setup' then a.setup_available else a.breakdown_available end into v_available
 from public.event_availability a where a.event_id=p_event and a.user_id=p_user for share;
 if v_available is not true then raise exception 'Deze persoon heeft voor dit shift-type geen beschikbaarheid bevestigd.'; end if;
 insert into public.event_members(event_id,user_id,event_role)
 values(p_event,p_user,case v_role when 'responsible_lead' then 'responsible_lead' when 'admin' then 'admin' else 'employee' end)
 on conflict (event_id,user_id) do nothing;
 return public.upt_create_shift(p_workplace,p_user,p_role_name,p_start,p_end,p_overlap_allowed,p_shift_kind);
end $fn$;
revoke all on function public.upt_assign_available_crew_shift(uuid,uuid,uuid,text,timestamptz,timestamptz,boolean,text) from public,anon,service_role;
grant execute on function public.upt_assign_available_crew_shift(uuid,uuid,uuid,text,timestamptz,timestamptz,boolean,text) to authenticated;
notify pgrst,'reload schema';
