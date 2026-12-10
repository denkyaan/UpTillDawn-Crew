-- Read-only catalogue for the ordinary sales screen. No release grants here.
create function public.upt_own_register_admin_drawer_windows(p_event uuid,p_workplace uuid default null)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog
as $register$
declare
 actor uuid:=auth.uid();
 windows jsonb;
 has_orphans boolean;
begin
 if actor is null or public.upt_is_admin() is not true or upt_private.is_app_owner(actor) is not false
  or p_event is null then raise exception 'own_register_drawer_unavailable' using errcode='42501';end if;
 perform upt_private.own_register_assert_admin_event(p_event);
 if p_workplace is not null and not exists(select 1 from public.workplaces p where p.id=p_workplace and p.event_id=p_event)
  then raise exception 'own_register_drawer_unavailable' using errcode='42501';end if;
 if not exists(
  select 1 from public.events e join upt_private.paper_register_events c on c.event_id=e.id and c.mode='own'
   where e.id=p_event and e.name not like 'UPT-QA-REGISTER-%'
 ) then return jsonb_build_object('status','inactive','eventId',p_event,'workplaceId',p_workplace);end if;

 select coalesce(jsonb_agg(jsonb_build_object('id',w.id,'workplaceId',w.workplace_id,'station',w.station,
  'startsAt',w.starts_at,'endsAt',w.ends_at) order by w.starts_at desc,w.id),'[]'::jsonb) into windows
 from (select d.* from upt_private.own_register_drawer_windows d
   join public.workplaces p on p.id=d.workplace_id and p.event_id=p_event
   where p_workplace is null or d.workplace_id=p_workplace order by d.starts_at desc,d.id limit 501) w;
 if jsonb_array_length(windows)>500 then
  return jsonb_build_object('status','limit-exceeded','eventId',p_event,'workplaceId',p_workplace);
 end if;
 select exists(select 1 from upt_private.own_register_receipts r
   where r.event_id=p_event and (p_workplace is null or r.workplace_id=p_workplace)
    and r.station in ('tokens','merch') and r.drawer_window_id is null and r.cash_cents>0) into has_orphans;
 return jsonb_build_object('status','listed','eventId',p_event,'workplaceId',p_workplace,
  'windows',windows,'hasOrphans',has_orphans);
end
$register$;
revoke all on function public.upt_own_register_admin_drawer_windows(uuid,uuid) from public,anon,authenticated,service_role;
