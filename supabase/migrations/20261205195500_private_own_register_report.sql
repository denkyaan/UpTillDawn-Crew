-- Read model only; no application grant, endpoint, activation, or corrections.
-- A NULL workplace never turns a failed workplace/shift read into an event read.
create function upt_private.own_register_report(p_scope text,p_event uuid,p_workplace uuid,p_session uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog
as $register$
declare actor uuid:=auth.uid(); observed timestamptz:=statement_timestamp(); report jsonb;
 recorded_issued integer; legacy_collected integer; paper_balanced boolean; desks jsonb;
begin
 if actor is null or public.upt_is_approved() is not true or p_event is null
  or not coalesce(case p_scope
   when 'event' then p_workplace is null and p_session is null
   when 'workplace' then p_workplace is not null and p_session is null
   when 'shift' then p_workplace is not null and p_session is not null end,false) then
  raise exception 'own_register_scope_unavailable' using errcode='42501';
 end if;
 if p_scope in ('event','workplace') then
  perform upt_private.own_register_assert_admin_event(p_event);
 else
  -- Same snapshot for authorization and receipts; no locks or writes.
  -- An open work session at a different station is not a valid filter.
  if not exists(
   select 1 from public.work_sessions w
   join public.events e on e.id=w.event_id
   join public.workplaces p on p.event_id=e.id and p.id=p_workplace
   where w.id=p_session and w.user_id=actor and w.event_id=p_event
    and w.ended_at is null and w.status='active' and w.started_at<=observed
    and p.is_active and upt_private.current_session_workplace(w.id)=p_workplace
    and e.status in ('published','live','active') and e.start_at<=observed and e.end_at>observed
    and exists(select 1 from public.shifts s where s.event_id=e.id
     and s.user_id=actor and s.workplace_id=p.id and s.shift_kind='event'
     and s.status in ('scheduled','confirmed','active') and s.response_status is distinct from 'declined'
     and s.scheduled_start<=observed and s.scheduled_end>observed)
  ) or (select count(*)=1 from (select 1 from public.work_sessions
   where user_id=actor and ended_at is null and status='active' limit 2) sessions) is not true then
   raise exception 'own_register_scope_unavailable' using errcode='42501';
  end if;
 end if;

 -- Checkout mode applies only to current shift access. Booking history
 -- belongs to its original event/workplace, not today's register settings.
 if (not exists(select 1 from upt_private.paper_register_events r where r.event_id=p_event and r.mode='own')
  and (p_scope='shift' or not exists(select 1 from upt_private.own_register_receipts r
   where r.event_id=p_event and (p_workplace is null or r.workplace_id=p_workplace))))
  or (p_workplace is not null and (
   not exists(select 1 from public.workplaces p where p.id=p_workplace and p.event_id=p_event)
   or ((p_scope='shift' or not exists(select 1 from upt_private.own_register_receipts r
     where r.event_id=p_event and r.workplace_id=p_workplace))
    and (select count(*)=1 and (p_scope<>'shift' or bool_and(d.enabled)) from (
     select enabled from upt_private.own_register_token_desks where event_id=p_event and workplace_id=p_workplace
     union all select enabled from upt_private.paper_register_bars where event_id=p_event and workplace_id=p_workplace
     union all select enabled from upt_private.own_register_merch_desks where event_id=p_event and workplace_id=p_workplace
    ) d) is not true))) then
  raise exception 'own_register_scope_unavailable' using errcode='42501';
 end if;

 -- Aggregate only this ledger. Historical exports and EventPay are not added
 -- here. Physical cash counted at closing is not implied by booked cash.
 with per_station as (
  select r.station,count(*) orders,sum(r.original_cents) original,sum(r.cash_cents) cash,
   sum(r.issued_vouchers)::numeric*2 issued,sum(r.redeemed_half_units) redeemed
  from upt_private.own_register_receipts r
  where r.event_id=p_event and (p_workplace is null or r.workplace_id=p_workplace)
   and (p_session is null or (r.work_session_id=p_session and r.operator_id=actor))
  group by r.station
 ), station_totals as (
  select s.station,coalesce(r.orders,0) orders,coalesce(r.original,0) original,coalesce(r.cash,0) cash,
   coalesce(r.issued,0) issued,coalesce(r.redeemed,0) redeemed
  from (values('tokens'),('bar'),('merch')) s(station) left join per_station r using(station)
 )
 select jsonb_build_object('scope',p_scope,'eventId',p_event,'workplaceId',p_workplace,'workSessionId',p_session,
  'source','own-register-receipts','receiptCount',sum(orders),'originalCashSalesCents',sum(original),
  'bookedCashCents',sum(cash),'cashRoundingDeltaCents',sum(cash)-sum(original),
  'issuedHalfUnits',sum(issued),'redeemedHalfUnits',sum(redeemed),
  'outstandingHalfUnits',case when p_scope='event' then sum(issued)-sum(redeemed) else null end,
  'stations',jsonb_object_agg(station,jsonb_build_object('receiptCount',orders,'originalCashSalesCents',original,
    'bookedCashCents',cash,'issuedHalfUnits',issued,'redeemedHalfUnits',redeemed)))
 into report from station_totals;
 -- Only the authorized whole-event view can see historic paper counters.
 -- The cash and actual receipt totals remain independently usable.
 if p_scope='event' then
  -- Same signed statement snapshot as the event/station totals. Immutable
  -- receipt keys still identify drawers that are no longer active.
  select case when count(*)<=500 then coalesce(jsonb_agg(jsonb_build_object(
   'workplaceId',d.workplace_id,'station',d.station,'receiptCount',d.orders,
   'originalCashSalesCents',d.original,'bookedCashCents',d.cash,
   'issuedHalfUnits',d.issued,'redeemedHalfUnits',d.redeemed)
   order by d.workplace_id,d.station),'[]'::jsonb) else null end
  into desks from (
   select r.workplace_id,r.station,count(*) orders,sum(r.original_cents) original,sum(r.cash_cents) cash,
    sum(r.issued_vouchers)::numeric*2 issued,sum(r.redeemed_half_units) redeemed
   from upt_private.own_register_receipts r where r.event_id=p_event
   group by r.workplace_id,r.station order by r.workplace_id,r.station limit 501
  ) d;
  report:=report||jsonb_build_object('bookedWorkplaces',desks);
  select r.paper_issued,r.paper_collected into recorded_issued,legacy_collected
  from upt_private.paper_register_events r where r.event_id=p_event and r.mode='own';
  if found then
   paper_balanced:=legacy_collected=0
    and recorded_issued::bigint*2=(report->>'issuedHalfUnits')::bigint
    and (report->>'redeemedHalfUnits')::bigint<=(report->>'issuedHalfUnits')::bigint;
   report:=report||jsonb_build_object('paperBalance',jsonb_build_object(
    'state',case when paper_balanced then 'verified' else 'review' end,
    'recordedIssuedVouchers',recorded_issued,'legacyCollectedVouchers',legacy_collected));
   if not paper_balanced then report:=report||jsonb_build_object('outstandingHalfUnits',null);end if;
  end if;
 end if;
 return report;
end
$register$;
revoke all on function upt_private.own_register_report(text,uuid,uuid,uuid) from public,anon,authenticated,service_role;
