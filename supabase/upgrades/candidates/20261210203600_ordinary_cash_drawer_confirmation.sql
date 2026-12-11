-- Draft ordinary drawer confirmation (after ordinary_cash_drawer_windows).
-- No application grants or changes to the former isolated rehearsal.
create table upt_private.own_register_drawer_counts(
 drawer_window_id uuid primary key references upt_private.own_register_drawer_windows(id) on delete restrict,
 request_id uuid not null unique,
 confirmed_by uuid not null,
 confirmed_at timestamptz not null default clock_timestamp(),
 fingerprint text not null check(fingerprint ~ '^[0-9a-f]{64}$'),
 receipt_count integer not null check(receipt_count between 0 and 10000),
 booked_cents bigint not null check(booked_cents>=0),
 opening_cents integer not null check(opening_cents between 0 and 999999999),
 counted_cents integer not null check(counted_cents between 0 and 999999999)
);
alter table upt_private.own_register_drawer_counts enable row level security;
revoke all on table upt_private.own_register_drawer_counts from public,anon,authenticated,service_role;
create index own_register_receipts_unattributed_drawer_period
 on upt_private.own_register_receipts(event_id,workplace_id,station,recorded_at)
 where drawer_window_id is null and station in ('tokens','merch') and cash_cents>0;

create function upt_private.own_register_reject_closed_drawer_receipt()
returns trigger language plpgsql volatile security definer set search_path=pg_catalog
as $register$
begin
 if new.drawer_window_id is null then return new; end if;
 if current_setting('transaction_isolation')<>'read committed' then
  raise exception 'own_register_drawer_retry' using errcode='40001';
 end if;
 -- Same lock as ordinary settlement and drawer confirmation. The assignment
 -- trigger has already executed; PostgreSQL fires these triggers by name.
 perform 1 from upt_private.paper_register_events e where e.event_id=new.event_id for update;
 if not found or exists(select 1 from upt_private.own_register_drawer_counts c
  where c.drawer_window_id=new.drawer_window_id) then
  raise exception 'own_register_drawer_already_closed' using errcode='55000';
 end if;
 return new;
end
$register$;
revoke all on function upt_private.own_register_reject_closed_drawer_receipt() from public,anon,authenticated,service_role;
create trigger own_register_receipt_drawer_window_closed
 before insert on upt_private.own_register_receipts
 for each row execute function upt_private.own_register_reject_closed_drawer_receipt();

create function upt_private.own_register_drawer_snapshot(
 p_event uuid,p_workplace uuid,p_station text,p_window uuid,p_start timestamptz,p_end timestamptz)
returns jsonb language sql stable set search_path=pg_catalog
as $register$
 with bounded as materialized (
  select r.id,r.cash_cents from upt_private.own_register_receipts r
   where r.drawer_window_id=p_window and r.event_id=p_event and r.workplace_id=p_workplace and r.station=p_station and r.cash_cents>0
   order by r.id limit 10001
 ), tally as (
  select count(*) n,coalesce(sum(cash_cents),0) booked,
   encode(sha256(convert_to(concat_ws('|','own-register-drawer-v1',p_event,p_workplace,p_station,p_window,
    coalesce(string_agg(id::text||':'||cash_cents::text,',' order by id),'')),'UTF8')),'hex') fingerprint
   from bounded
 ), verdict as (
  select *,case when n>10000 then 'limit-exceeded' when exists(
   select 1 from upt_private.own_register_receipts r where r.drawer_window_id is null
    and r.event_id=p_event and r.workplace_id=p_workplace and r.station=p_station
    and r.cash_cents>0 and r.recorded_at>=p_start and r.recorded_at<p_end
  ) then 'unattributed-history' else 'ready' end status from tally
 )
 select jsonb_strip_nulls(jsonb_build_object('status',status,'drawerWindowId',p_window,
  'eventId',p_event,'workplaceId',p_workplace,'station',p_station,
  'receiptCount',case when status='ready' then n end,
  'bookedCents',case when status='ready' then booked end,
  'fingerprint',case when status='ready' then fingerprint end)) from verdict;
$register$;
revoke all on function upt_private.own_register_drawer_snapshot(uuid,uuid,text,uuid,timestamptz,timestamptz)
 from public,anon,authenticated,service_role;

create function public.upt_own_register_admin_drawer_count(
 p_command text,p_event uuid,p_workplace uuid,p_station text,p_window uuid,
 p_request uuid default null,p_fingerprint text default null,
 p_opening integer default null,p_counted integer default null,p_confirmed boolean default null)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog
as $register$
declare
 actor uuid:=auth.uid();
 drawer upt_private.own_register_drawer_windows%rowtype;
 saved upt_private.own_register_drawer_counts%rowtype;
 snapshot jsonb;
 dry_run boolean:=p_command in ('preview','read');
begin
 if actor is null or public.upt_is_admin() is not true or upt_private.is_app_owner(actor) is not false
  or p_event is null or p_workplace is null or p_window is null
  or p_station is null or p_station not in ('tokens','merch') then
  raise exception 'own_register_drawer_unavailable' using errcode='42501';
 end if;
 perform upt_private.own_register_assert_admin_event(p_event);
 if dry_run is true then
  if num_nonnulls(p_request,p_fingerprint,p_opening,p_counted,p_confirmed)<>0 then
   raise exception 'own_register_drawer_invalid' using errcode='22023';
  end if;
 elsif p_command='confirm' then
  if p_confirmed is not true or p_request is null or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$'
   or p_opening is null or p_opening not between 0 and 999999999
   or p_counted is null or p_counted not between 0 and 999999999 then
   raise exception 'own_register_drawer_invalid' using errcode='22023';
  end if;
  if current_setting('transaction_isolation')<>'read committed' then
   raise exception 'own_register_drawer_retry' using errcode='40001';
  end if;
  perform 1 from upt_private.paper_register_events e where e.event_id=p_event and e.mode='own' for update;
  if not found then raise exception 'own_register_drawer_unavailable' using errcode='42501';end if;
  perform upt_private.own_register_assert_admin_event(p_event);
  if public.upt_is_admin() is not true or upt_private.is_app_owner(actor) is not false then
   raise exception 'own_register_drawer_unavailable' using errcode='42501';end if;
 else
  raise exception 'own_register_drawer_invalid' using errcode='22023';
 end if;

 select w.* into drawer from upt_private.own_register_drawer_windows w
 join public.workplaces p on p.id=w.workplace_id and p.event_id=p_event
 join public.events e on e.id=p.event_id and e.name not like 'UPT-QA-REGISTER-%'
 join upt_private.paper_register_events c on c.event_id=e.id and c.mode='own'
 where w.id=p_window and w.workplace_id=p_workplace and w.station=p_station and w.cancelled_at is null;
 if not found then raise exception 'own_register_drawer_unavailable' using errcode='42501';end if;
 select * into saved from upt_private.own_register_drawer_counts c where c.drawer_window_id=drawer.id;

 if p_command='read' and saved.drawer_window_id is null then return null;end if;
 if saved.drawer_window_id is null then
  if drawer.ends_at>clock_timestamp() then
   if dry_run then return jsonb_build_object('status','window-open','drawerWindowId',drawer.id,'eventId',p_event,'workplaceId',p_workplace,'station',p_station);end if;
   raise exception 'own_register_drawer_not_ended' using errcode='22023';
  end if;
  snapshot:=upt_private.own_register_drawer_snapshot(p_event,p_workplace,p_station,drawer.id,drawer.starts_at,drawer.ends_at);
  if dry_run then return snapshot;end if;
  if snapshot->>'status' is distinct from 'ready' or snapshot->>'fingerprint' is distinct from p_fingerprint then
   raise exception 'own_register_drawer_preview_changed' using errcode='40001';
  end if;
  insert into upt_private.own_register_drawer_counts(drawer_window_id,request_id,confirmed_by,fingerprint,
    receipt_count,booked_cents,opening_cents,counted_cents)
  values(drawer.id,p_request,actor,p_fingerprint,(snapshot->>'receiptCount')::integer,
    (snapshot->>'bookedCents')::bigint,p_opening,p_counted) returning * into saved;
 elsif p_command='confirm' and
  (saved.request_id,saved.confirmed_by,saved.fingerprint,saved.opening_cents,saved.counted_cents)
   is distinct from (p_request,actor,p_fingerprint,p_opening,p_counted) then
  raise exception 'own_register_drawer_already_closed' using errcode='55000';
 end if;
 return jsonb_build_object('status','confirmed','drawerWindowId',drawer.id,
  'eventId',p_event,'workplaceId',p_workplace,'station',p_station,
  'requestId',saved.request_id,'confirmedAt',saved.confirmed_at,'receiptCount',saved.receipt_count,
  'bookedCents',saved.booked_cents,'openingCents',saved.opening_cents,'countedCents',saved.counted_cents,
  'differenceCents',saved.counted_cents-saved.opening_cents-saved.booked_cents);
end
$register$;
-- Foundation only: intentionally unusable by app accounts until the normal
-- administration screen and its gated operational release are complete.
revoke all on function public.upt_own_register_admin_drawer_count(text,uuid,uuid,text,uuid,uuid,text,integer,integer,boolean)
 from public,anon,authenticated,service_role;
