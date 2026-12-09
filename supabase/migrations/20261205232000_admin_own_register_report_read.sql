-- Only a signed administrator for this exact event may read aggregated totals.
-- The private shift report and settlement functions are not exposed.
create function public.upt_own_register_admin_report(p_event uuid,p_workplace uuid default null)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog
as $register$
begin
 perform upt_private.own_register_assert_admin_event(p_event);
 if p_workplace is not null and not exists(
  select 1 from public.workplaces w where w.event_id=p_event and w.id=p_workplace
 ) then raise exception 'own_register_scope_unavailable' using errcode='42501';end if;

 -- Keep confirmed history when tills close or switch modes; current
 -- readiness only determines how to label a scope with no receipts.
 if not exists(select 1 from upt_private.own_register_receipts r
  where r.event_id=p_event and (p_workplace is null or r.workplace_id=p_workplace))
  and (not exists(select 1 from upt_private.paper_register_events e where e.event_id=p_event and e.mode='own')
   or not exists(select 1 from (
    select workplace_id,enabled from upt_private.own_register_token_desks where event_id=p_event
    union all select workplace_id,enabled from upt_private.paper_register_bars where event_id=p_event
    union all select workplace_id,enabled from upt_private.own_register_merch_desks where event_id=p_event
  ) d join public.workplaces w on w.event_id=p_event and w.id=d.workplace_id
    where d.enabled and w.is_active and (p_workplace is null or d.workplace_id=p_workplace))) then
  return jsonb_build_object('status','not_active');
 end if;
 return jsonb_build_object('status','confirmed','report',
  upt_private.own_register_report(case when p_workplace is null then 'event' else 'workplace' end,p_event,p_workplace,null));
end
$register$;
revoke all on function public.upt_own_register_admin_report(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.upt_own_register_admin_report(uuid,uuid) to authenticated;
