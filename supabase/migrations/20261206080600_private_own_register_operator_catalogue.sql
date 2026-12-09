-- Dormant operator data source. No exposed RPC, new grants, activation, or
-- changes to stock, tenders or receipts. Reuse the exact settlement scope
-- and its locks, so a transfer or clock-out cannot switch the source mid-read.
create function upt_private.own_register_operator_catalogue(
 p_station text,p_event uuid,p_workplace uuid,p_session uuid)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog
as $register$
declare rules jsonb; tiles jsonb; tile_count integer;
begin
 perform upt_private.own_register_lock_operator(p_station,p_event,p_workplace,p_session);

 if p_station in ('tokens','bar') then
  select case when p_station='tokens'
   then jsonb_build_object('voucherCents',t.voucher_cents,'vouchersPerStrip',t.vouchers_per_strip,
    'minimumCents',t.minimum_cents,'amounts',t.tile_amounts,'revision',t.revision)
   else jsonb_build_object('vouchersPerStrip',t.vouchers_per_strip,'allowHalf',t.allow_half) ||
    case when to_jsonb(t)->>'eco_cup_cents' is null then '{}'::jsonb
    else jsonb_build_object('ecoCup',jsonb_build_object('revision',t.revision,
      'unitHalfUnits',2::bigint*(to_jsonb(t)->>'eco_cup_cents')::integer/t.voucher_cents)) end
   end into rules
  from upt_private.paper_token_tariffs t where t.event_id=p_event;
  if not found then raise exception 'own_register_catalogue_unavailable' using errcode='22023';end if;
 end if;

 -- Return only this station's visible tiles. A stale stock association cannot
 -- spill names, counts or IDs from another workpost into the current register.
 if p_station in ('bar','merch') then
  with scoped as materialized (
   select c.* from (
    select b.id,b.inventory_item_id,b.menu,b.label,b.color,b.display_order,b.voucher_price as price
    from upt_private.paper_register_bar_tiles b
    where p_station='bar' and b.event_id=p_event and b.workplace_id=p_workplace and b.archived_at is null
    union all
    select m.id,m.inventory_item_id,m.menu,m.label,m.color,m.display_order,m.price_cents
    from upt_private.own_register_merch_tiles m
    where p_station='merch' and m.event_id=p_event and m.workplace_id=p_workplace and m.archived_at is null
   ) c order by c.display_order,c.id limit 101
  )
  select count(*)::integer,coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.label,'menu',c.menu,'color',c.color,
    'price',c.price,'available',case when i.available_quantity is null or i.total_quantity is null then 0
     else greatest(0,least(i.available_quantity,i.total_quantity)) end) order by c.display_order,c.id),'[]'::jsonb)
   into tile_count,tiles
  from scoped c left join public.inventory_items i on i.id=c.inventory_item_id and
   i.event_id=p_event and i.workplace_id=p_workplace and i.is_active;
  if tile_count>100 then raise exception 'own_register_catalogue_too_large' using errcode='22023';end if;
 end if;

 return jsonb_build_object('station',p_station,'eventId',p_event,'workplaceId',p_workplace,
  'workSessionId',p_session,'tariff',rules,'tiles',coalesce(tiles,'[]'::jsonb));
end
$register$;
revoke all on function upt_private.own_register_operator_catalogue(text,uuid,uuid,uuid)
 from public,anon,authenticated,service_role;

-- No route or app grant. Derive the register for the real signed operator,
-- not from a URL, a translated workplace name, or a stale planned shift.
create function upt_private.own_register_current_operator_scope()
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog
as $register$
declare actor uuid:=auth.uid(); sessions uuid[]; selected_session uuid; selected_event uuid;
 selected_workplace uuid; station_names text[]; selected_station text;
begin
 if actor is null or upt_private.own_register_signed_staff() is not true then return null;end if;
 select array_agg(d.id) into sessions from (
  select w.id from public.work_sessions w
  where w.user_id=actor and w.status='active' and w.ended_at is null limit 2
 ) d;
 if cardinality(sessions) is distinct from 1 then return null;end if;
 selected_session:=sessions[1];
 select w.event_id into selected_event from public.work_sessions w where w.id=selected_session and w.user_id=actor;
 selected_workplace:=upt_private.current_session_workplace(selected_session);
 if selected_event is null or selected_workplace is null then return null;end if;
 select array_agg(candidate.station) into station_names from (
  select 'tokens' station from upt_private.own_register_token_desks t
   where t.event_id=selected_event and t.workplace_id=selected_workplace
  union all select 'bar' from upt_private.paper_register_bars b
   where b.event_id=selected_event and b.workplace_id=selected_workplace
  union all select 'merch' from upt_private.own_register_merch_desks m
   where m.event_id=selected_event and m.workplace_id=selected_workplace
 ) candidate;
 if cardinality(station_names) is distinct from 1 then return null;end if;
 selected_station:=station_names[1];
 -- Recheck exact station, enablement, event, assignment and signed session
 -- under the same ordered locks as settlement. No lock is taken before this.
 perform upt_private.own_register_lock_operator(selected_station,selected_event,selected_workplace,selected_session);
 return jsonb_build_object('station',selected_station,'eventId',selected_event,
  'workplaceId',selected_workplace,'workSessionId',selected_session);
exception when insufficient_privilege then
 if sqlerrm='own_register_scope_unavailable' then return null;end if;
 raise;
end
$register$;
revoke all on function upt_private.own_register_current_operator_scope() from public,anon,authenticated,service_role;

-- Future signed PostgREST transport. Direct grants remain absent and a
-- database-owned switch (no row by default) pins a Main rehearsal to one
-- dedicated event and one synthetic operator with an expiring test window.
-- No activation, provider integration, or application role grant.
create table upt_private.own_register_transport_release(
 singleton boolean primary key check(singleton),
 enabled boolean not null default false,
 test_event_id uuid references public.events(id) on delete restrict,
 test_operator_id uuid references public.profiles(id) on delete restrict,
 starts_at timestamptz not null default statement_timestamp(),
 expires_at timestamptz,
 constraint own_register_rehearsal_requires_scope check (
  not enabled or (test_event_id is not null and test_operator_id is not null and expires_at is not null
   and isfinite(starts_at) and isfinite(expires_at) and expires_at>starts_at and expires_at<=starts_at+interval '8 hours'))
);
alter table upt_private.own_register_transport_release enable row level security;
revoke all on table upt_private.own_register_transport_release from public,anon,authenticated,service_role;

create function public.upt_own_register_staff_transport(
 p_command text,p_station text default null,p_event uuid default null,
 p_workplace uuid default null,p_session uuid default null,p_request uuid default null,
 p_received integer default null,p_tiles jsonb default null,p_tariff integer default null,
 p_half_pieces integer default null,p_tender_clear boolean default null)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog
as $register_transport$
declare scoped_event uuid; discovered jsonb;
begin
 if upt_private.own_register_signed_staff() is not true then
  raise exception 'own_register_transport_unavailable' using errcode='42501';
 end if;
 select r.test_event_id into scoped_event from upt_private.own_register_transport_release r
 where r.singleton and r.enabled and r.test_operator_id=auth.uid()
  and r.starts_at<=statement_timestamp() and statement_timestamp()<r.expires_at
  and exists(select 1 from public.events e where e.id=r.test_event_id
   and e.name='UPT-QA-REGISTER-'||e.id::text) for share;
 if not found or scoped_event is null then raise exception 'own_register_transport_unavailable' using errcode='42501';end if;

 if p_command='discover' and p_station is null and p_event is null and p_workplace is null
  and p_session is null and p_request is null and p_received is null and p_tiles is null
  and p_tariff is null and p_half_pieces is null and p_tender_clear is null then
  discovered:=upt_private.own_register_current_operator_scope();
  if discovered->>'eventId'=scoped_event::text then return discovered;end if;
  return null;
 end if;

 if p_event is distinct from scoped_event then
  raise exception 'own_register_transport_unavailable' using errcode='42501';
 end if;
 if p_station in ('tokens','bar','merch') and p_event is not null and p_workplace is not null
  and p_session is not null then
  if p_command='checkout' and p_request is not null and p_received is not null and p_tiles is not null
   and pg_column_size(p_tiles)<=16000 and p_tender_clear is null and
   (case p_station when 'tokens' then p_tariff is not null and p_half_pieces is null
                   when 'bar' then p_tariff is null and p_half_pieces is not null
                   else p_tariff is null and p_half_pieces is null end) then
   return upt_private.settle_own_register_checkout(p_station,p_event,p_workplace,p_session,p_request,
     p_received,p_tiles,p_tariff,p_half_pieces);
  end if;
  if p_received is null and p_tiles is null and p_tariff is null and p_half_pieces is null then
   if p_command='catalogue' and p_request is null and p_tender_clear is null then
    return upt_private.own_register_operator_catalogue(p_station,p_event,p_workplace,p_session);
   end if;
   if p_command='shift-summary' and p_request is null and p_tender_clear is null then
    -- Authorize this exact active station with the same locks as settlement.
    -- A desk may have had a different station in the same shift: return
    -- only the currently verified station's receipts, not an event total.
    perform upt_private.own_register_lock_operator(p_station,p_event,p_workplace,p_session);
    return jsonb_build_object('station',p_station,'eventId',p_event,'workplaceId',p_workplace,
     'workSessionId',p_session,'totals',
     upt_private.own_register_report('shift',p_event,p_workplace,p_session)->'stations'->p_station);
   end if;
   if p_request is not null then
    if p_command='receipt' and p_tender_clear is null then
     return jsonb_build_object('receipt',
      upt_private.own_register_receipt_for_operator(p_station,p_event,p_workplace,p_session,p_request),
      'closure',upt_private.own_register_unbooked_for_operator(p_station,p_event,p_workplace,p_session,p_request));
    end if;
    if p_command='close' and p_tender_clear is true then
     return upt_private.close_own_register_unbooked_request(p_station,p_event,p_workplace,p_session,p_request,true);
    end if;
   end if;
  end if;
 end if;
 raise exception 'own_register_transport_invalid' using errcode='22023';
end
$register_transport$;
revoke all on function public.upt_own_register_staff_transport(text,text,uuid,uuid,uuid,uuid,integer,jsonb,integer,integer,boolean)
 from public,anon,authenticated,service_role;
