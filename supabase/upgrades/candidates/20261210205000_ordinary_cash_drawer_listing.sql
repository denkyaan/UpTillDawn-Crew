-- Signed read catalogue and advance planning. No release grants here.
alter table upt_private.own_register_drawer_windows add column planned_by uuid;

create function upt_private.own_register_plannable_drawers(p_event uuid,p_workplace uuid)
returns table(workplace_id uuid,station text) language sql stable set search_path=pg_catalog
as $register$
 select p.id,min(d.station) from public.workplaces p
 join public.events e on e.id=p.event_id and e.status not in ('archived','cancelled','closed','completed')
  and e.end_at>statement_timestamp() and isfinite(e.start_at) and isfinite(e.end_at)
 join (
  select workplace_id,'tokens'::text station,enabled from upt_private.own_register_token_desks where event_id=p_event
  union all select workplace_id,'merch',enabled from upt_private.own_register_merch_desks where event_id=p_event
  union all select workplace_id,'bar',enabled from upt_private.paper_register_bars where event_id=p_event
 ) d on d.workplace_id=p.id
 where p.event_id=p_event and p.is_active and (p_workplace is null or p.id=p_workplace)
 group by p.id having count(*)=1 and bool_and(d.enabled) and min(d.station) in ('tokens','merch')
$register$;
revoke all on function upt_private.own_register_plannable_drawers(uuid,uuid) from public,anon,authenticated,service_role;

create function public.upt_own_register_admin_drawer_windows(p_event uuid,p_workplace uuid default null)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog
as $register$
declare
 actor uuid:=auth.uid();
 windows jsonb;
 has_orphans boolean;
 desks jsonb;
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
 select coalesce(jsonb_agg(jsonb_build_object('workplaceId',d.workplace_id,'station',d.station)
  order by d.workplace_id),'[]'::jsonb) into desks
 from (select * from upt_private.own_register_plannable_drawers(p_event,p_workplace) limit 501) d;
 if jsonb_array_length(desks)>500 then
  return jsonb_build_object('status','limit-exceeded','eventId',p_event,'workplaceId',p_workplace);
 end if;
 return jsonb_build_object('status','listed','eventId',p_event,'workplaceId',p_workplace,
  'windows',windows,'hasOrphans',has_orphans,'desks',desks);
end
$register$;
revoke all on function public.upt_own_register_admin_drawer_windows(uuid,uuid) from public,anon,authenticated,service_role;

create function public.upt_own_register_admin_plan_drawer(
 p_event uuid,p_workplace uuid,p_station text,p_window uuid,p_start timestamptz,p_end timestamptz)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog
as $register$
declare
 actor uuid:=auth.uid();
 event_start timestamptz;
 event_end timestamptz;
 saved upt_private.own_register_drawer_windows%rowtype;
begin
 if actor is null or public.upt_is_admin() is not true or upt_private.is_app_owner(actor) is not false
  or p_event is null or p_workplace is null or p_window is null or p_station is null
  or p_station not in ('tokens','merch') then raise exception 'own_register_drawer_unavailable' using errcode='42501';end if;
 perform upt_private.own_register_assert_admin_event(p_event);
 if current_setting('transaction_isolation')<>'read committed' then
  raise exception 'own_register_drawer_retry' using errcode='40001'; end if;
 -- Use the same event lock order as standard register configuration and settlement.
 perform 1 from upt_private.paper_register_events c where c.event_id=p_event and c.mode='own' for update;
 if not found then raise exception 'own_register_drawer_unavailable' using errcode='42501';end if;
 perform upt_private.own_register_assert_admin_event(p_event);
 if public.upt_is_admin() is not true or upt_private.is_app_owner(actor) is not false then
  raise exception 'own_register_drawer_unavailable' using errcode='42501';end if;
 select e.start_at,e.end_at into event_start,event_end from public.events e
  join public.workplaces p on p.event_id=e.id and p.id=p_workplace
  where e.id=p_event and e.name not like 'UPT-QA-REGISTER-%' for share of e,p;
 if not found then raise exception 'own_register_drawer_unavailable' using errcode='42501';end if;

 -- Exact replay returns the original schedule even if the request arrived near its start.
 select * into saved from upt_private.own_register_drawer_windows d
  where d.id=p_window and d.workplace_id=p_workplace;
 if found then
  if (saved.planned_by,saved.station,saved.starts_at,saved.ends_at) is distinct from (actor,p_station,p_start,p_end)
   then raise exception 'own_register_drawer_conflict' using errcode='23505';end if;
 else
  if not exists(select 1 from upt_private.own_register_plannable_drawers(p_event,p_workplace) d where d.station=p_station)
   then raise exception 'own_register_drawer_unavailable' using errcode='42501';end if;
  if p_start is null or p_end is null or not isfinite(p_start) or not isfinite(p_end)
   or p_start<=clock_timestamp() or p_start<event_start or p_end>event_end or p_end<=p_start then
    raise exception 'own_register_drawer_invalid_period' using errcode='22023';end if;
  insert into upt_private.own_register_drawer_windows(id,workplace_id,station,starts_at,ends_at,planned_by)
  values(p_window,p_workplace,p_station,p_start,p_end,actor) returning * into saved;
 end if;
 return jsonb_build_object('status','planned','eventId',p_event,'workplaceId',saved.workplace_id,
  'station',saved.station,'startsAt',saved.starts_at,'endsAt',saved.ends_at,'id',saved.id);
end
$register$;
revoke all on function public.upt_own_register_admin_plan_drawer(uuid,uuid,text,uuid,timestamptz,timestamptz)
 from public,anon,authenticated,service_role;
