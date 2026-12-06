-- Foundation only: no station is enabled, no public RPC is added, no checkout
-- route calls these routines, and no existing stock/sale rows are changed.
create table upt_private.own_register_token_desks(
 event_id uuid not null references upt_private.paper_register_events(event_id) on delete restrict,
 workplace_id uuid not null references public.workplaces(id) on delete restrict,
 enabled boolean not null default false,
 primary key(event_id,workplace_id)
);
alter table upt_private.own_register_token_desks enable row level security;
revoke all on table upt_private.own_register_token_desks from public,anon,authenticated,service_role;

create table upt_private.own_register_receipts(
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null references upt_private.paper_register_events(event_id) on delete restrict,
 workplace_id uuid not null references public.workplaces(id) on delete restrict,
 -- Immutable identifiers, not retention-blocking foreign keys to work logs or profiles.
 work_session_id uuid not null,
 operator_id uuid not null,
 station text not null check(station in ('tokens','bar','merch')),
 request_id uuid not null,
 original_cents integer not null check(original_cents between 0 and 5000000),
 cash_cents integer not null check(cash_cents between 0 and 5000000),
 issued_vouchers integer not null check(issued_vouchers between 0 and 1000),
 redeemed_half_units integer not null check(redeemed_half_units between 0 and 200000),
 operation_lines jsonb not null
  check(jsonb_typeof(operation_lines)='array' and jsonb_array_length(operation_lines) between 1 and 100
    and pg_column_size(operation_lines)<=32768),
 recorded_at timestamptz not null default clock_timestamp(),
 unique(event_id,station,request_id),
 check(case station
  when 'tokens' then original_cents>0 and issued_vouchers>0 and redeemed_half_units=0
  when 'bar' then original_cents=0 and cash_cents=0 and issued_vouchers=0 and redeemed_half_units>0
  when 'merch' then original_cents>0 and issued_vouchers=0 and redeemed_half_units=0 end),
 check(cash_cents=case when original_cents>5 then ((original_cents+2)/5)*5 else original_cents end)
);
create index own_register_receipts_exact_shift
 on upt_private.own_register_receipts(event_id,workplace_id,work_session_id,station);
alter table upt_private.own_register_receipts enable row level security;
revoke all on table upt_private.own_register_receipts from public,anon,authenticated,service_role;

-- The caller is the verified database actor, not a passed identity or an
-- administrator override. Acquiring the session lock serializes with both
-- clock-out and upt_confirm_workplace_transition's FOR UPDATE; only then
-- resolve the actual post and verify a valid destination shift.
create function upt_private.own_register_signed_staff()
returns boolean language sql stable security definer set search_path=pg_catalog
as $register_staff$
 select auth.uid() is not null
   and upt_private.is_app_owner(auth.uid()) is false
   and exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='staff'
      and p.approved is true and coalesce(p.account_blocked,false) is false);
$register_staff$;
revoke all on function upt_private.own_register_signed_staff() from public,anon,authenticated,service_role;

create function upt_private.own_register_lock_operator(p_station text,p_event uuid,p_workplace uuid,p_session uuid)
returns uuid language plpgsql volatile security definer set search_path=pg_catalog
as $register$
declare actor uuid:=auth.uid(); started timestamptz; observed timestamptz; register_mode text; current_shift uuid;
begin
 if actor is null or upt_private.own_register_signed_staff() is not true or p_event is null or p_workplace is null
  or p_session is null or p_station is null or p_station not in ('tokens','bar','merch') then
  raise exception 'own_register_scope_unavailable' using errcode='42501';
 end if;
 if not exists(select 1 from public.work_sessions w
  where w.id=p_session and w.user_id=actor and w.event_id=p_event and w.ended_at is null and w.status='active')
  or upt_private.current_session_workplace(p_session) is distinct from p_workplace then
  raise exception 'own_register_scope_unavailable' using errcode='42501';
 end if;
 select r.mode into register_mode from upt_private.paper_register_events r where r.event_id=p_event for update;
 if register_mode is distinct from 'own' then raise exception 'own_register_scope_unavailable' using errcode='42501';end if;
 select w.started_at into started from public.work_sessions w
  where w.id=p_session and w.user_id=actor and w.event_id=p_event and w.ended_at is null and w.status='active' for share;
 if not found or upt_private.current_session_workplace(p_session) is distinct from p_workplace then
  raise exception 'own_register_scope_unavailable' using errcode='42501';
 end if;
 perform 1 from public.events e join public.workplaces w on w.event_id=e.id
  where e.id=p_event and w.id=p_workplace and w.is_active for share of e,w;
 if not found then raise exception 'own_register_scope_unavailable' using errcode='42501';end if;

 -- Competing configuration has to use the same event lock. A reused or
 -- ambiguously configured workpost is never inferred from its name.
 if not exists(select 1 from upt_private.paper_token_tariffs t where t.event_id=p_event) or
  (select count(*)=1 and bool_and(s.station=p_station and s.enabled) from (
   select 'tokens' station,d.enabled from upt_private.own_register_token_desks d where d.event_id=p_event and d.workplace_id=p_workplace
   union all select 'bar',b.enabled from upt_private.paper_register_bars b where b.event_id=p_event and b.workplace_id=p_workplace
   union all select 'merch',m.enabled from upt_private.own_register_merch_desks m where m.event_id=p_event and m.workplace_id=p_workplace
  ) s) is not true then raise exception 'own_register_scope_unavailable' using errcode='42501';end if;

 observed:=clock_timestamp();
 if started is null or started>observed or
  (select count(*)=1 and bool_and(w.id=p_session) from (select ws.id from public.work_sessions ws
   where ws.user_id=actor and ws.ended_at is null and ws.status='active' limit 2) w) is not true then
  raise exception 'own_register_scope_unavailable' using errcode='42501';
 end if;
 select s.id into current_shift from public.shifts s join public.events e on e.id=s.event_id
  where e.id=p_event and s.user_id=actor and s.workplace_id=p_workplace and s.shift_kind='event'
   and s.status in ('scheduled','confirmed','active') and s.response_status is distinct from 'declined'
   and s.scheduled_start<=observed and s.scheduled_end>observed
   and e.status in ('published','live','active') and e.start_at<=observed and e.end_at>observed
  order by s.scheduled_end desc,s.id limit 1 for share of s;
 if not found then raise exception 'own_register_scope_unavailable' using errcode='42501';end if;
 -- Waiting for the shift row cannot revive an expired shift.
 observed:=clock_timestamp();
 if upt_private.own_register_signed_staff() is not true or not exists(select 1 from public.shifts s join public.events e on e.id=s.event_id
  where s.id=current_shift and e.id=p_event and s.user_id=actor and s.workplace_id=p_workplace and s.shift_kind='event'
   and s.status in ('scheduled','confirmed','active') and s.response_status is distinct from 'declined'
   and s.scheduled_start<=observed and s.scheduled_end>observed and e.end_at>observed) then
  raise exception 'own_register_scope_unavailable' using errcode='42501';
 end if;
 return actor;
end
$register$;
revoke all on function upt_private.own_register_lock_operator(text,uuid,uuid,uuid) from public,anon,authenticated,service_role;

-- Private receipt projection for the eventual read adapter. Uses only stored
-- values for the envelope, never echoes browser input, and keeps recovery
-- available after the original shift ends while the original operator remains approved staff.
create function upt_private.own_register_receipt_for_operator(p_station text,p_event uuid,p_workplace uuid,p_session uuid,p_request uuid)
returns jsonb language sql stable security definer set search_path=pg_catalog
as $receipt$
 select jsonb_build_object('receiptId',o.id,'station',o.station,'eventId',o.event_id,
  'workplaceId',o.workplace_id,'workSessionId',o.work_session_id,'requestId',o.request_id,
  'originalCents',o.original_cents,'cashCents',o.cash_cents,'issuedVouchers',o.issued_vouchers,
  'redeemedHalfUnits',o.redeemed_half_units,'recordedAt',o.recorded_at)
 from upt_private.own_register_receipts o
 where upt_private.own_register_signed_staff() is true and o.operator_id=auth.uid()
  and o.station=p_station and o.event_id=p_event and o.workplace_id=p_workplace
  and o.work_session_id=p_session and o.request_id=p_request;
$receipt$;
revoke all on function upt_private.own_register_receipt_for_operator(text,uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
