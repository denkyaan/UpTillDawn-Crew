-- Preserve the scheduled shift validated during the same locked checkout.
-- Old receipts stay unattributed: edited schedules cannot establish historic custody.
-- No foreign key: receipt evidence survives lawful roster/retention changes.
alter table upt_private.own_register_receipts add column scheduled_shift_id uuid;
comment on column upt_private.own_register_receipts.scheduled_shift_id is
 'Scheduled shift verified by the booking transaction; NULL means historical attribution unknown.';

create function upt_private.own_register_lock_operator_evidence(p_station text,p_event uuid,p_workplace uuid,p_session uuid)
returns table(operator_id uuid,scheduled_shift_id uuid) language plpgsql volatile security definer set search_path=pg_catalog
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
 return query select actor,current_shift;
end
$register$;
revoke all on function upt_private.own_register_lock_operator_evidence(text,uuid,uuid,uuid) from public,anon,authenticated,service_role;

-- One immutable physical count for an explicitly confirmed cash drawer shift.
-- This ledger stores evidence only; it has no refund or stock side effects.
create table upt_private.own_register_cash_shift_closeouts(
 event_id uuid not null,
 workplace_id uuid not null,
 station text not null check(station in ('tokens','merch')),
 scheduled_shift_id uuid not null,
 request_id uuid not null unique,
 confirmed_by uuid not null,
 confirmed_at timestamptz not null default clock_timestamp(),
 fingerprint text not null check(fingerprint ~ '^[0-9a-f]{64}$'),
 receipt_count integer not null check(receipt_count between 0 and 10000),
 booked_cash_cents bigint not null check(booked_cash_cents between 0 and 50000000000),
 opening_cents integer not null check(opening_cents between 0 and 999999999),
 counted_cents integer not null check(counted_cents between 0 and 999999999),
 primary key(event_id,workplace_id,station,scheduled_shift_id)
);
alter table upt_private.own_register_cash_shift_closeouts enable row level security;
revoke all on table upt_private.own_register_cash_shift_closeouts from public,anon,authenticated,service_role;

-- Keep existing catalog, discovery and reconciliation callers on the same contract.
create or replace function upt_private.own_register_lock_operator(p_station text,p_event uuid,p_workplace uuid,p_session uuid)
returns uuid language sql volatile security definer set search_path=pg_catalog
as $register$
 select evidence.operator_id
 from upt_private.own_register_lock_operator_evidence(p_station,p_event,p_workplace,p_session) evidence;
$register$;
revoke all on function upt_private.own_register_lock_operator(text,uuid,uuid,uuid) from public,anon,authenticated,service_role;

create or replace function upt_private.settle_own_register_checkout(
 p_station text,p_event uuid,p_workplace uuid,p_session uuid,p_request uuid,p_received integer,p_tiles jsonb,
 p_revision integer default null,p_half_pieces integer default null)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog
as $settle$
declare
 actor uuid;
 booked_shift_id uuid;
 prior upt_private.own_register_receipts%rowtype;
 tariff upt_private.paper_token_tariffs%rowtype;
 stock public.inventory_items%rowtype;
 element jsonb;
 items jsonb:=p_tiles;
 eco jsonb;
 eco_receipt jsonb;
 cup_cents integer;
 cup_half_units bigint;
 eligible_cups bigint:=0;
 returned_cups integer;
 canonical jsonb;
 intent jsonb;
 booked_lines jsonb:='[]'::jsonb;
 tile record;
 units integer;
 seen bigint;
 gross bigint:=0;
 rounded bigint:=0;
 used bigint:=0;
 issued bigint:=0;
 already_issued bigint;
 already_used bigint;
 receipt_id uuid:=gen_random_uuid();
begin
 select evidence.operator_id,evidence.scheduled_shift_id into strict actor,booked_shift_id
 from upt_private.own_register_lock_operator_evidence(p_station,p_event,p_workplace,p_session) evidence;
 if p_request is null or p_received is null or p_received<1 or p_received>5000000
  or p_tiles is null or pg_column_size(p_tiles)>25000 then
  raise exception 'own_register_bad_order' using errcode='22023';
 end if;
 -- The optional exact envelope adds only a revision and a physical count;
 -- the client never supplies the amount or which products qualify.
 if p_station='bar' and jsonb_typeof(p_tiles)='object' then
  eco:=p_tiles->'ecoCup';
  items:=p_tiles->'items';
  if p_tiles-'items'-'ecoCup'<>'{}'::jsonb or jsonb_typeof(eco) is distinct from 'object'
   or eco-'revision'-'returned'<>'{}'::jsonb or jsonb_typeof(eco->'revision') is distinct from 'number'
   or coalesce(eco->>'revision','') !~ '^[1-9][0-9]{0,9}$' or (eco->>'revision')::bigint>2147483647
   or jsonb_typeof(eco->'returned') is distinct from 'number'
   or coalesce(eco->>'returned','') !~ '^(0|[1-9][0-9]{0,3})$' or (eco->>'returned')::integer>1000
   then raise exception 'own_register_bad_cup' using errcode='22023';end if;
  returned_cups:=(eco->>'returned')::integer;
 end if;
 if jsonb_typeof(items) is distinct from 'array' then raise exception 'own_register_bad_order' using errcode='22023';end if;
 if jsonb_array_length(items) not between 1 and (case when p_station='tokens' then 12 else 100 end) then
  raise exception 'own_register_bad_order' using errcode='22023';
 end if;
 if (p_station='tokens' and (p_revision is null or p_revision<1 or p_half_pieces is not null))
  or (p_station='bar' and (p_revision is not null or p_half_pieces is null or p_received>200000
      or p_half_pieces not between 0 and p_received or (p_received-p_half_pieces)%2<>0))
  or (p_station='merch' and (p_revision is not null or p_half_pieces is not null)) then
  raise exception 'own_register_bad_order' using errcode='22023';
 end if;
 for element in select value from jsonb_array_elements(items) loop
  if jsonb_typeof(element) is distinct from 'object' or jsonb_typeof(element->'quantity') is distinct from 'number'
    or coalesce(element->>'quantity','') !~ '^[1-9][0-9]{0,3}$' then
   raise exception 'own_register_bad_order_line' using errcode='22023';
  end if;
  if p_station='tokens' then
   if element-'quantity'-'amountCents'<>'{}'::jsonb or jsonb_typeof(element->'amountCents') is distinct from 'number'
    or coalesce(element->>'amountCents','') !~ '^[1-9][0-9]{0,5}$'
    or (element->>'quantity')::integer>999 then raise exception 'own_register_bad_order_line' using errcode='22023';end if;
  else
   if (case when p_station='merch' then element-'quantity'-'tileId'-'unitCents' else element-'quantity'-'tileId'-'unitVouchers' end)<>'{}'::jsonb
    or (p_station='merch' and (jsonb_typeof(element->'unitCents') is distinct from 'number'
     or coalesce(element->>'unitCents','') !~ '^[1-9][0-9]{0,6}$' or (element->>'unitCents')::integer>5000000))
    or (p_station='bar' and (jsonb_typeof(element->'unitVouchers') is distinct from 'number'
     or coalesce(element->>'unitVouchers','') !~ '^[1-9][0-9]{0,3}$'))
    or jsonb_typeof(element->'tileId') is distinct from 'string'
    or coalesce(element->>'tileId','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
    or (element->>'quantity')::integer>1000 then raise exception 'own_register_bad_order_line' using errcode='22023';end if;
  end if;
 end loop;
 if p_station='tokens' then
  select jsonb_agg(a order by (a->>'amountCents')::integer),count(distinct (a->>'amountCents')::integer)
   into canonical,seen from jsonb_array_elements(items) a;
 else
  select jsonb_agg(a order by (a->>'tileId')::uuid),count(distinct (a->>'tileId')::uuid)
   into canonical,seen from jsonb_array_elements(items) a;
 end if;
 if seen<>jsonb_array_length(items) then raise exception 'own_register_duplicate_tile' using errcode='22023';end if;
 intent:=jsonb_build_object('tiles',canonical,'received',p_received,'revision',p_revision,'halfPieces',p_half_pieces);
 if eco is not null then intent:=intent||jsonb_build_object('ecoCup',eco);end if;

 -- The same per-event lock guards register configuration and prior receipts.
 select * into prior from upt_private.own_register_receipts r where r.event_id=p_event and r.station=p_station and r.request_id=p_request;
 if found then
  if (prior.operator_id,prior.workplace_id,prior.work_session_id,prior.checkout_intent)
   is distinct from (actor,p_workplace,p_session,intent) then raise exception 'own_register_conflicting_request' using errcode='22023';end if;
  return upt_private.own_register_receipt_for_operator(p_station,p_event,p_workplace,p_session,p_request);
 end if;
 if exists(select 1 from upt_private.own_register_request_outcomes r
  where r.event_id=p_event and r.station=p_station and r.request_id=p_request and r.outcome='closed-unbooked') then
  raise exception 'own_register_attempt_closed_unbooked' using errcode='22023';
 end if;
 -- Check after original-receipt recovery, before a fresh sale or stock change.
 if exists(select 1 from upt_private.own_register_cash_shift_closeouts k
  where k.event_id=p_event and k.workplace_id=p_workplace and k.station=p_station
   and k.scheduled_shift_id=booked_shift_id) then
  raise exception 'own_register_cash_shift_closed' using errcode='22023';
 end if;
 if p_station in ('tokens','bar') then
  select t.* into tariff from upt_private.paper_token_tariffs t where t.event_id=p_event for share;
  if not found then raise exception 'own_register_tariff_unavailable' using errcode='22023';end if;
  select b.issued_vouchers,b.redeemed_half_units into already_issued,already_used
  from upt_private.own_register_assert_paper_balance(p_event) b;
 end if;

 if p_station='bar' then
  -- The optional configuration is installed by the later additive migration.
  cup_cents:=(to_jsonb(tariff)->>'eco_cup_cents')::integer;
  if (cup_cents is null)<>(eco is null) or (eco is not null and (eco->>'revision')::integer<>tariff.revision) then
   raise exception 'own_register_tariff_changed' using errcode='40001';
  end if;
  if cup_cents is not null then
   cup_half_units:=2::bigint*cup_cents/tariff.voucher_cents;
   if cup_half_units<1 or (2::bigint*cup_cents)%tariff.voucher_cents<>0 or
     (not tariff.allow_half and cup_half_units%2<>0) then
      raise exception 'own_register_bad_cup' using errcode='22023';
   end if;
  end if;
 end if;

 if p_station='tokens' then
  if tariff.revision<>p_revision then raise exception 'own_register_tariff_changed' using errcode='40001';end if;
  if exists(select 1 from jsonb_array_elements(canonical) a where not ((a->>'amountCents')::integer=any(tariff.tile_amounts))) then
   raise exception 'own_register_unknown_amount' using errcode='22023';
  end if;
  select sum((a->>'amountCents')::bigint*(a->>'quantity')::integer) into gross from jsonb_array_elements(canonical) a;
  if gross not between tariff.minimum_cents and 5000000 or gross%tariff.voucher_cents<>0 or gross/tariff.voucher_cents not between 1 and 1000 then
   raise exception 'own_register_whole_vouchers_required' using errcode='22023';
  end if;
  issued:=gross/tariff.voucher_cents;
  rounded:=case when gross>5 then ((gross+2)/5)*5 else gross end;
  if p_received<>rounded or already_issued+issued>2147483647 then raise exception 'own_register_tender_mismatch' using errcode='22023';end if;
  booked_lines:=canonical;
  update upt_private.paper_register_events set paper_issued=paper_issued+issued::integer where event_id=p_event;
 else
  if p_station='bar' and (not tariff.allow_half and p_half_pieces<>0 or already_used+p_received>2*already_issued) then
   raise exception 'own_register_vouchers_unavailable' using errcode='22023';
  end if;
  for element in select value from jsonb_array_elements(canonical) loop
   units:=(element->>'quantity')::integer;
   select c.item_id,c.label,c.price,c.menu into tile from (
    select b.inventory_item_id item_id,b.label,b.voucher_price price,b.menu from upt_private.paper_register_bar_tiles b
     where p_station='bar' and b.id=(element->>'tileId')::uuid and b.event_id=p_event and b.workplace_id=p_workplace and b.archived_at is null
    union all
    select m.inventory_item_id,m.label,m.price_cents,m.menu from upt_private.own_register_merch_tiles m
     where p_station='merch' and m.id=(element->>'tileId')::uuid and m.event_id=p_event and m.workplace_id=p_workplace and m.archived_at is null
   ) c;
   if not found then raise exception 'own_register_unknown_product' using errcode='22023';end if;
   -- Match the operator's confirmed price under the same event lock, before
   -- using authoritative prices. Equal tender totals do not prove equal line prices.
   if (p_station='merch' and tile.price<>(element->>'unitCents')::integer)
      or (p_station='bar' and tile.price<>(element->>'unitVouchers')::integer) then
    raise exception 'own_register_price_changed' using errcode='40001';
   end if;
   select i.* into stock from public.inventory_items i where i.id=tile.item_id and i.event_id=p_event
    and i.workplace_id=p_workplace and i.is_active for update;
   if not found or stock.available_quantity<units or stock.total_quantity<units then
    raise exception 'own_register_stock_unavailable' using errcode='22023';
   end if;
   if p_station='bar' then
    used:=used+2*units::bigint*tile.price;
    if eco is not null and tile.menu in ('softs','strongs') then eligible_cups:=eligible_cups+units;end if;
   else gross:=gross+units::bigint*tile.price;end if;
   booked_lines:=booked_lines||jsonb_build_array(jsonb_build_object('tileId',element->>'tileId','label',tile.label,'quantity',units,
    case when p_station='bar' then 'unitHalfUnits' else 'unitCents' end,
    case when p_station='bar' then 2*tile.price else tile.price end));
   update public.inventory_items set available_quantity=available_quantity-units,total_quantity=total_quantity-units,updated_at=clock_timestamp()
    where id=stock.id and event_id=p_event and workplace_id=p_workplace;
   insert into public.inventory_movements(item_id,event_id,workplace_id,actor_id,movement_type,quantity,notes)
    values (stock.id,p_event,p_workplace,actor,'sold',units,'Eigen kassa · '||receipt_id::text);
  end loop;
  if eco is not null then
   if eligible_cups>1000 or returned_cups>eligible_cups then
    raise exception 'own_register_bad_cup' using errcode='22023';
   end if;
   -- No discount on drinks or food. A return only cancels its own deposit.
   used:=used+(eligible_cups-returned_cups)*cup_half_units;
   eco_receipt:=jsonb_build_object('unitHalfUnits',cup_half_units,'eligible',eligible_cups,'returned',returned_cups);
  end if;
  if p_station='bar' and used<>p_received then raise exception 'own_register_tender_mismatch' using errcode='22023';end if;
  if p_station='merch' then
   rounded:=case when gross>5 then ((gross+2)/5)*5 else gross end;
   if gross not between 1 and 5000000 or p_received<>rounded then raise exception 'own_register_tender_mismatch' using errcode='22023';end if;
  end if;
 end if;

 -- No mirror write to legacy sales: it cannot represent non-monetary Bar or
 -- order-wide cash rounding. Reporting must reconcile these receipts separately.
 insert into upt_private.own_register_request_outcomes(event_id,workplace_id,work_session_id,operator_id,station,request_id,outcome)
 values(p_event,p_workplace,p_session,actor,p_station,p_request,'booked');
 insert into upt_private.own_register_receipts(id,event_id,workplace_id,work_session_id,operator_id,station,request_id,
  original_cents,cash_cents,issued_vouchers,redeemed_half_units,operation_lines,checkout_intent,token_strip_size,token_revision,bar_eco_cup,scheduled_shift_id)
 values (receipt_id,p_event,p_workplace,p_session,actor,p_station,p_request,gross::integer,rounded::integer,issued::integer,used::integer,booked_lines,intent,
  case when p_station='tokens' then tariff.vouchers_per_strip end,case when p_station='tokens' then tariff.revision end,eco_receipt,booked_shift_id);
 return upt_private.own_register_receipt_for_operator(p_station,p_event,p_workplace,p_session,p_request);
end
$settle$;
revoke all on function upt_private.settle_own_register_checkout(text,uuid,uuid,uuid,uuid,integer,jsonb,integer,integer)
 from public,anon,authenticated,service_role;

-- Scope the scan by the original drawer and recorded assignment. No roster
-- date inference and no lookup of legacy sales or other payment ledgers.
create index own_register_receipts_scheduled_shift
 on upt_private.own_register_receipts(event_id,workplace_id,station,scheduled_shift_id,id);

-- A read-only preview for a future, explicitly confirmed human count. This
-- function is not a public RPC and must not be used to approve a refund.
create function upt_private.own_register_cash_shift_evidence(
 p_event uuid,p_workplace uuid,p_station text,p_shift uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog
as $cash_snapshot$
declare
 receipt_count bigint;
 booked bigint;
 fingerprint text;
 has_unattributed boolean;
begin
 if p_event is null or p_workplace is null or p_shift is null
  or p_station is null or p_station not in ('tokens','merch') then
  raise exception 'own_register_scope_unavailable' using errcode='42501';
 end if;
 perform upt_private.own_register_assert_admin_event(p_event);
 if not exists(select 1 from public.workplaces w where w.id=p_workplace and w.event_id=p_event) then
  raise exception 'own_register_scope_unavailable' using errcode='42501';
 end if;

 with exact as materialized (
  select r.id,r.original_cents,r.cash_cents
  from upt_private.own_register_receipts r
  where r.event_id=p_event and r.workplace_id=p_workplace
   and r.station=p_station and r.scheduled_shift_id=p_shift
  order by r.id limit 10001
 )
 select count(*),coalesce(sum(cash_cents),0),
   encode(sha256(convert_to(concat_ws('|','own-register-shift-v1',p_event,p_workplace,p_station,p_shift,
     coalesce(string_agg(concat_ws(':',id,original_cents,cash_cents),',' order by id),'')),'UTF8')),'hex')
 into receipt_count,booked,fingerprint from exact;

 -- A historical assignment survives roster edits. For an empty result,
 -- require a known shift and exactly one enabled own-mode cash station.
 if receipt_count=0 and not (
  exists(select 1 from public.shifts s where s.id=p_shift and s.event_id=p_event
   and s.workplace_id=p_workplace and s.shift_kind='event')
  and exists(select 1 from upt_private.paper_register_events e where e.event_id=p_event and e.mode='own')
  and (select count(*)=1 and bool_and(d.station=p_station and d.enabled) from (
   select 'tokens' station,t.enabled from upt_private.own_register_token_desks t where t.event_id=p_event and t.workplace_id=p_workplace
   union all select 'merch',m.enabled from upt_private.own_register_merch_desks m where m.event_id=p_event and m.workplace_id=p_workplace
   union all select 'bar',b.enabled from upt_private.paper_register_bars b where b.event_id=p_event and b.workplace_id=p_workplace
  ) d) is true
 ) then raise exception 'own_register_scope_unavailable' using errcode='42501';end if;

 if receipt_count>10000 then
  return jsonb_build_object('status','limit-exceeded','eventId',p_event,'workplaceId',p_workplace,
   'station',p_station,'scheduledShiftId',p_shift);
 end if;
 select exists(select 1 from upt_private.own_register_receipts r where r.event_id=p_event
  and r.workplace_id=p_workplace and r.station=p_station and r.scheduled_shift_id is null)
 into has_unattributed;
 return jsonb_strip_nulls(jsonb_build_object(
  'status',case when has_unattributed then 'unattributed-history' else 'confirmed' end,
  'eventId',p_event,'workplaceId',p_workplace,'station',p_station,'scheduledShiftId',p_shift,
  'attributedReceiptCount',receipt_count,'attributedBookedCashCents',booked,
  'fingerprint',case when not has_unattributed then fingerprint end));
end
$cash_snapshot$;
revoke all on function upt_private.own_register_cash_shift_evidence(uuid,uuid,text,uuid)
 from public,anon,authenticated,service_role;

-- Both confirmation and recovery return amounts read from the same ledger row.
create function upt_private.own_register_cash_closeout_payload(saved upt_private.own_register_cash_shift_closeouts)
returns jsonb language sql stable strict set search_path=pg_catalog
as $payload$
 select jsonb_build_object('status','confirmed','eventId',saved.event_id,'workplaceId',saved.workplace_id,
  'station',saved.station,'scheduledShiftId',saved.scheduled_shift_id,'requestId',saved.request_id,
  'confirmedAt',saved.confirmed_at,'receiptCount',saved.receipt_count,'bookedCashCents',saved.booked_cash_cents,
  'openingCents',saved.opening_cents,'countedCents',saved.counted_cents,
  'differenceCents',saved.counted_cents-saved.opening_cents-saved.booked_cash_cents);
$payload$;
revoke all on function upt_private.own_register_cash_closeout_payload(upt_private.own_register_cash_shift_closeouts)
 from public,anon,authenticated,service_role;

create function upt_private.own_register_read_cash_shift_closeout(
 p_event uuid,p_workplace uuid,p_station text,p_shift uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog
as $read_cash_closeout$
declare saved upt_private.own_register_cash_shift_closeouts%rowtype;
begin
 if p_event is null or p_workplace is null or p_shift is null
  or p_station is null or p_station not in ('tokens','merch') then
  raise exception 'own_register_scope_unavailable' using errcode='42501';
 end if;
 perform upt_private.own_register_assert_admin_event(p_event);
 if public.upt_is_admin() is not true then
  raise exception 'own_register_not_authorized' using errcode='42501';
 end if;
 select * into saved from upt_private.own_register_cash_shift_closeouts k
 where k.event_id=p_event and k.workplace_id=p_workplace and k.station=p_station and k.scheduled_shift_id=p_shift;
 if not found then return null;end if;
 return upt_private.own_register_cash_closeout_payload(saved);
end
$read_cash_closeout$;
revoke all on function upt_private.own_register_read_cash_shift_closeout(uuid,uuid,text,uuid)
 from public,anon,authenticated,service_role;

-- The explicit confirmation means the drawer was separately and physically
-- counted for this shift without any movement outside these recorded sales.
create function upt_private.own_register_confirm_cash_shift_closeout(
 p_event uuid,p_workplace uuid,p_station text,p_shift uuid,p_request uuid,p_fingerprint text,
 p_opening integer,p_counted integer,p_confirmed boolean)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog
as $cash_closeout$
declare
 actor uuid:=auth.uid();
 saved upt_private.own_register_cash_shift_closeouts%rowtype;
 snapshot jsonb;
 closed_at timestamptz;
begin
 if p_confirmed is not true or p_event is null or p_workplace is null or p_shift is null
  or p_request is null or p_station is null or p_station not in ('tokens','merch')
  or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$'
  or p_opening is null or p_opening not between 0 and 999999999
  or p_counted is null or p_counted not between 0 and 999999999 then
  raise exception 'own_register_cash_closeout_invalid' using errcode='22023';
 end if;
 perform upt_private.own_register_assert_admin_event(p_event);
 if actor is null or public.upt_is_admin() is not true then
  raise exception 'own_register_not_authorized' using errcode='42501';
 end if;
 -- A repeatable-read outer snapshot might not see a checkout committed while
 -- it waits on this unchanged row. Require a fresh statement snapshot here.
 if current_setting('transaction_isolation')<>'read committed' then
  raise exception 'own_register_cash_closeout_retry' using errcode='40001';
 end if;
 perform 1 from upt_private.paper_register_events e where e.event_id=p_event for update;
 if not found then raise exception 'own_register_scope_unavailable' using errcode='42501';end if;
 perform upt_private.own_register_assert_admin_event(p_event);
 if public.upt_is_admin() is not true then
  raise exception 'own_register_not_authorized' using errcode='42501';
 end if;
 select * into saved from upt_private.own_register_cash_shift_closeouts k
 where k.event_id=p_event and k.workplace_id=p_workplace and k.station=p_station and k.scheduled_shift_id=p_shift;
 if found then
  if (saved.request_id,saved.confirmed_by,saved.fingerprint,saved.opening_cents,saved.counted_cents)
     is distinct from (p_request,actor,p_fingerprint,p_opening,p_counted) then
   raise exception 'own_register_cash_shift_closed' using errcode='22023';
  end if;
 else
  select s.scheduled_end into closed_at
   from public.shifts s where s.id=p_shift and s.event_id=p_event and s.workplace_id=p_workplace
    and s.shift_kind='event' and s.status is distinct from 'cancelled'
   for share;
  if not found or closed_at is null or closed_at>clock_timestamp() then
   raise exception 'own_register_cash_shift_not_ended' using errcode='22023';
  end if;
  snapshot:=upt_private.own_register_cash_shift_evidence(p_event,p_workplace,p_station,p_shift);
  if snapshot->>'status' is distinct from 'confirmed' or snapshot->>'fingerprint' is distinct from p_fingerprint then
   raise exception 'own_register_cash_snapshot_changed' using errcode='40001';
  end if;
  insert into upt_private.own_register_cash_shift_closeouts(event_id,workplace_id,station,scheduled_shift_id,
   request_id,confirmed_by,fingerprint,receipt_count,booked_cash_cents,opening_cents,counted_cents)
  values(p_event,p_workplace,p_station,p_shift,p_request,actor,p_fingerprint,(snapshot->>'attributedReceiptCount')::integer,
   (snapshot->>'attributedBookedCashCents')::bigint,p_opening,p_counted)
  returning * into saved;
 end if;
 return upt_private.own_register_cash_closeout_payload(saved);
end
$cash_closeout$;
revoke all on function upt_private.own_register_confirm_cash_shift_closeout(uuid,uuid,text,uuid,uuid,text,integer,integer,boolean)
 from public,anon,authenticated,service_role;

-- Disposable pilot scope only, empty and private by default. Application
-- users cannot arm or extend a pilot. This does not enable the Staff till.
create table upt_private.own_register_cash_closeout_candidate_scopes(
 event_id uuid not null,
 workplace_id uuid not null,
 station text not null check(station in ('tokens','merch')),
 scheduled_shift_id uuid not null,
 enabled_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null check(expires_at>enabled_at and expires_at<=enabled_at+interval '8 hours'),
 primary key(event_id,workplace_id)
);
alter table upt_private.own_register_cash_closeout_candidate_scopes enable row level security;
revoke all on table upt_private.own_register_cash_closeout_candidate_scopes from public,anon,authenticated,service_role;

create function public.upt_own_register_admin_closeout_candidate(
 p_command text,p_event uuid,p_workplace uuid,p_station text default null,p_shift uuid default null,
 p_request uuid default null,p_fingerprint text default null,p_opening integer default null,
 p_counted integer default null,p_confirmed boolean default null)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog
as $candidate$
declare setup upt_private.own_register_cash_closeout_candidate_scopes%rowtype;
begin
 perform upt_private.own_register_assert_admin_event(p_event);
 if public.upt_is_admin() is not true or upt_private.is_app_owner(auth.uid()) is not false then
  raise exception 'own_register_not_authorized' using errcode='42501';
 end if;
 select c.* into setup
 from upt_private.own_register_cash_closeout_candidate_scopes c
 join public.events e on e.id=c.event_id
 join public.workplaces w on w.event_id=e.id and w.id=c.workplace_id
 join public.shifts s on s.event_id=e.id and s.workplace_id=w.id and s.id=c.scheduled_shift_id
 where c.event_id=p_event and c.workplace_id=p_workplace
  and clock_timestamp()>=c.enabled_at and clock_timestamp()<c.expires_at
  and e.name like 'UPT-QA-REGISTER-%' and e.status='closed'
  and e.end_at<=clock_timestamp() and s.shift_kind='event' and s.scheduled_end<=clock_timestamp();
 if not found then raise exception 'own_register_scope_unavailable' using errcode='42501';end if;
 if p_command='scope' and p_station is null and p_shift is null
  and p_request is null and p_fingerprint is null and p_opening is null and p_counted is null and p_confirmed is null then
  return jsonb_build_object('eventId',setup.event_id,'workplaceId',setup.workplace_id,
   'station',setup.station,'scheduledShiftId',setup.scheduled_shift_id);
 end if;
 if (p_station,p_shift) is distinct from (setup.station,setup.scheduled_shift_id) then
  raise exception 'own_register_scope_unavailable' using errcode='42501';
 end if;
 if p_command in ('read','preview') and p_request is null and p_fingerprint is null
  and p_opening is null and p_counted is null and p_confirmed is null then
  if p_command='read' then
   return upt_private.own_register_read_cash_shift_closeout(p_event,p_workplace,p_station,p_shift);
  end if;
  return upt_private.own_register_cash_shift_evidence(p_event,p_workplace,p_station,p_shift);
 end if;
 if p_command='confirm' then
  -- Keep activation/expiry and physical confirmation in the same booking
  -- lock domain, including time spent waiting on an in-flight sale.
  perform 1 from upt_private.paper_register_events e where e.event_id=p_event for update;
  if not found or not exists(
   select 1 from upt_private.own_register_cash_closeout_candidate_scopes c
   join public.events e on e.id=c.event_id
   where c.event_id=p_event and c.workplace_id=p_workplace and c.station=p_station and c.scheduled_shift_id=p_shift
    and clock_timestamp()>=c.enabled_at and clock_timestamp()<c.expires_at
    and e.name like 'UPT-QA-REGISTER-%' and e.status='closed' and e.end_at<=clock_timestamp()
  ) then raise exception 'own_register_scope_unavailable' using errcode='42501';end if;
  return upt_private.own_register_confirm_cash_shift_closeout(
   p_event,p_workplace,p_station,p_shift,p_request,p_fingerprint,p_opening,p_counted,p_confirmed);
 end if;
 raise exception 'own_register_cash_closeout_invalid' using errcode='22023';
end
$candidate$;
-- Even schema installation does not open the signed transport. The local
-- fixture alone adds a temporary authenticated grant and removes it.
revoke all on function public.upt_own_register_admin_closeout_candidate(text,uuid,uuid,text,uuid,uuid,text,integer,integer,boolean)
 from public,anon,authenticated,service_role;
