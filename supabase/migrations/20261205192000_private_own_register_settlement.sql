-- Dormant internal settlement. No public RPC, role grant, activation, real
-- payment integration, or changes to existing events during migration.
alter table upt_private.own_register_receipts
 add column checkout_intent jsonb check(checkout_intent is null or (jsonb_typeof(checkout_intent)='object' and pg_column_size(checkout_intent)<=32768)),
 add column token_strip_size integer check(token_strip_size is null or (station='tokens' and token_strip_size between 1 and 1000)),
 add column bar_eco_cup jsonb check(bar_eco_cup is null or
  (station='bar' and jsonb_typeof(bar_eco_cup)='object' and pg_column_size(bar_eco_cup)<=1024)),
 add column token_revision integer check(token_revision is null or (station='tokens' and token_revision>0));
comment on column upt_private.own_register_receipts.checkout_intent is
 'Immutable normalized request, for exact replay comparison. No payment account or customer details.';

-- The one outcome key is shared by booking and closing. The unique constraint
-- is a second fence even when a caller has an older transaction snapshot.
-- This is not a reversal or proof based merely on a missing receipt.
create table upt_private.own_register_request_outcomes(
 event_id uuid not null references upt_private.paper_register_events(event_id) on delete restrict,
 workplace_id uuid not null references public.workplaces(id) on delete restrict,
 work_session_id uuid not null,
 operator_id uuid not null,
 station text not null check(station in ('tokens','bar','merch')),
 request_id uuid not null,
 outcome text not null check(outcome in ('booked','closed-unbooked')),
 recorded_at timestamptz not null default clock_timestamp(),
 primary key(event_id,station,request_id)
);
alter table upt_private.own_register_request_outcomes enable row level security;
revoke all on table upt_private.own_register_request_outcomes from public,anon,authenticated,service_role;

-- Both callers already hold the same exact event row lock. This private
-- helper does not expose the event balance to staff or mutate any counter.
create function upt_private.own_register_assert_paper_balance(p_event uuid)
returns table(issued_vouchers bigint,redeemed_half_units bigint)
language plpgsql stable security invoker set search_path=pg_catalog
as $paper_balance$
declare legacy_issued integer;
begin
 select r.paper_issued into legacy_issued from upt_private.paper_register_events r
 where r.event_id=p_event and r.paper_collected=0;
 select coalesce(sum(r.issued_vouchers),0),coalesce(sum(r.redeemed_half_units),0)
 into issued_vouchers,redeemed_half_units from upt_private.own_register_receipts r where r.event_id=p_event;
 if legacy_issued is distinct from issued_vouchers or redeemed_half_units>2*issued_vouchers then
  raise exception 'own_register_ledger_needs_review' using errcode='22023';
 end if;
 return next;
end
$paper_balance$;
revoke all on function upt_private.own_register_assert_paper_balance(uuid) from public,anon,authenticated,service_role;

create function upt_private.settle_own_register_checkout(
 p_station text,p_event uuid,p_workplace uuid,p_session uuid,p_request uuid,p_received integer,p_tiles jsonb,
 p_revision integer default null,p_half_pieces integer default null)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog
as $settle$
declare
 actor uuid;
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
 actor:=upt_private.own_register_lock_operator(p_station,p_event,p_workplace,p_session);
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
  original_cents,cash_cents,issued_vouchers,redeemed_half_units,operation_lines,checkout_intent,token_strip_size,token_revision,bar_eco_cup)
 values (receipt_id,p_event,p_workplace,p_session,actor,p_station,p_request,gross::integer,rounded::integer,issued::integer,used::integer,booked_lines,intent,
  case when p_station='tokens' then tariff.vouchers_per_strip end,case when p_station='tokens' then tariff.revision end,eco_receipt);
 return upt_private.own_register_receipt_for_operator(p_station,p_event,p_workplace,p_session,p_request);
end
$settle$;
revoke all on function upt_private.settle_own_register_checkout(text,uuid,uuid,uuid,uuid,integer,jsonb,integer,integer)
 from public,anon,authenticated,service_role;

-- Historical receipt reconstruction never reads mutable names or prices from stock.
create or replace function upt_private.own_register_receipt_for_operator(p_station text,p_event uuid,p_workplace uuid,p_session uuid,p_request uuid)
returns jsonb language sql stable security definer set search_path=pg_catalog
as $receipt$
 select jsonb_strip_nulls(jsonb_build_object('receiptId',o.id,'station',o.station,'eventId',o.event_id,
  'workplaceId',o.workplace_id,'workSessionId',o.work_session_id,'requestId',o.request_id,
  'originalCents',o.original_cents,'cashCents',o.cash_cents,'issuedVouchers',o.issued_vouchers,
  'redeemedHalfUnits',o.redeemed_half_units,'recordedAt',o.recorded_at,'lines',o.operation_lines,
  'cupEligible',(o.bar_eco_cup->>'eligible')::integer,'cupReturned',(o.bar_eco_cup->>'returned')::integer,
  'cupUnitHalfUnits',(o.bar_eco_cup->>'unitHalfUnits')::integer,
  'receivedHalfPieces',case when o.station='bar' then o.checkout_intent->'halfPieces' end,
  'tariffRevision',o.token_revision,'vouchersPerStrip',o.token_strip_size,
  'strips',o.issued_vouchers/o.token_strip_size,'looseVouchers',o.issued_vouchers%o.token_strip_size))
 from upt_private.own_register_receipts o
 where upt_private.own_register_signed_staff() is true and o.operator_id=auth.uid()
  and o.station=p_station and o.event_id=p_event and o.workplace_id=p_workplace
  and o.work_session_id=p_session and o.request_id=p_request;
$receipt$;
revoke all on function upt_private.own_register_receipt_for_operator(text,uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;

-- Read-only lookup for the original signed actor. NULL is not cancellation proof.
create function upt_private.own_register_unbooked_for_operator(p_station text,p_event uuid,p_workplace uuid,p_session uuid,p_request uuid)
returns jsonb language sql stable security definer set search_path=pg_catalog
as $register$
 select jsonb_build_object('status','closed-unbooked','station',r.station,'eventId',r.event_id,'workplaceId',r.workplace_id,
  'workSessionId',r.work_session_id,'requestId',r.request_id)
 from upt_private.own_register_request_outcomes r
 where upt_private.own_register_signed_staff() is true and auth.uid()=r.operator_id
  and r.station=p_station and r.event_id=p_event and r.workplace_id=p_workplace
  and r.work_session_id=p_session and r.request_id=p_request and r.outcome='closed-unbooked';
$register$;
revoke all on function upt_private.own_register_unbooked_for_operator(text,uuid,uuid,uuid,uuid)
 from public,anon,authenticated,service_role;

-- Explicit attestation refers to the physical tender only. The DB checks
-- money/voucher/stock records independently and never reverses any record.
create function upt_private.close_own_register_unbooked_request(p_station text,p_event uuid,p_workplace uuid,p_session uuid,p_request uuid,p_tender_clear boolean)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog
as $register$
declare actor uuid; row_receipt upt_private.own_register_receipts%rowtype;
 row_marker upt_private.own_register_request_outcomes%rowtype;
 active_session uuid; active_started timestamptz;
begin
 if p_tender_clear is not true or p_request is null then
  raise exception 'own_register_reconciliation_required' using errcode='22023';
 end if;
 -- Derive the new shift from the signed employee, not from the browser.
 -- The common event lock serializes this decision with every settlement.
 select w.id,w.started_at into active_session,active_started from public.work_sessions w
 where w.user_id=auth.uid() and w.event_id=p_event and w.ended_at is null and w.status='active';
 actor:=upt_private.own_register_lock_operator(p_station,p_event,p_workplace,active_session);
 if p_session is distinct from active_session then
  perform 1 from public.work_sessions old
  where old.id=p_session and old.user_id=actor and old.event_id=p_event and old.status='completed'
   and old.ended_at between old.started_at and active_started
   and upt_private.current_session_workplace(old.id)=p_workplace for share;
  if not found then raise exception 'own_register_scope_unavailable' using errcode='42501';end if;
 end if;
 select * into row_receipt from upt_private.own_register_receipts r
 where r.event_id=p_event and r.station=p_station and r.request_id=p_request;
 if found then
  if (row_receipt.operator_id,row_receipt.workplace_id,row_receipt.work_session_id) is distinct from (actor,p_workplace,p_session)
   then raise exception 'own_register_scope_unavailable' using errcode='42501';end if;
  return jsonb_build_object('status','recorded','receipt',upt_private.own_register_receipt_for_operator(p_station,p_event,p_workplace,p_session,p_request));
 end if;
 select * into row_marker from upt_private.own_register_request_outcomes r
 where r.event_id=p_event and r.station=p_station and r.request_id=p_request;
 if found then
  if row_marker.outcome<>'closed-unbooked' or (row_marker.operator_id,row_marker.workplace_id,row_marker.work_session_id) is distinct from (actor,p_workplace,p_session)
   then raise exception 'own_register_scope_unavailable' using errcode='42501';end if;
 else
  insert into upt_private.own_register_request_outcomes(event_id,workplace_id,work_session_id,operator_id,station,request_id,outcome)
  values(p_event,p_workplace,p_session,actor,p_station,p_request,'closed-unbooked');
 end if;
 return upt_private.own_register_unbooked_for_operator(p_station,p_event,p_workplace,p_session,p_request);
end
$register$;
revoke all on function upt_private.close_own_register_unbooked_request(text,uuid,uuid,uuid,uuid,boolean)
 from public,anon,authenticated,service_role;
