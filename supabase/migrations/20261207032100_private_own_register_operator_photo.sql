-- Does not activate the dispatcher, create new app grants or expose full photos
-- in the initial catalogue. Each payload is tied to one signed active desk.
create function upt_private.own_register_operator_photo(
 p_station text,p_event uuid,p_workplace uuid,p_session uuid,p_tile uuid)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog
as $register_photo$
declare photo bytea;
begin
 if p_station not in ('bar','merch') or p_station is null or p_tile is null then
  raise exception 'own_register_bad_photo_selection' using errcode='22023';
 end if;
 perform upt_private.own_register_lock_operator(p_station,p_event,p_workplace,p_session);
 if p_station='bar' then
  select b.admin_photo into photo from upt_private.paper_register_bar_tiles b
  where b.id=p_tile and b.event_id=p_event and b.workplace_id=p_workplace and b.archived_at is null;
 else
  select m.admin_photo into photo from upt_private.own_register_merch_tiles m
  where m.id=p_tile and m.event_id=p_event and m.workplace_id=p_workplace and m.archived_at is null;
 end if;
 if photo is null then return null;end if;
 if octet_length(photo) not between 5 and 65536
  or substring(photo from 1 for 3)<>decode('ffd8ff','hex')
  or substring(photo from octet_length(photo)-1 for 2)<>decode('ffd9','hex') then
  raise exception 'own_register_bad_photo' using errcode='22023';
 end if;
 return jsonb_build_object('station',p_station,'eventId',p_event,'workplaceId',p_workplace,
  'workSessionId',p_session,'tileId',p_tile,'jpeg',replace(encode(photo,'base64'),chr(10),''));
end
$register_photo$;
revoke all on function upt_private.own_register_operator_photo(text,uuid,uuid,uuid,uuid)
 from public,anon,authenticated,service_role;

create or replace function upt_private.own_register_operator_catalogue(
 p_station text,p_event uuid,p_workplace uuid,p_session uuid)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog
as $register$
declare rules jsonb; tiles jsonb; tile_count integer;
begin
 perform upt_private.own_register_lock_operator(p_station,p_event,p_workplace,p_session);

 if p_station in ('tokens','bar') then
  perform upt_private.own_register_assert_paper_balance(p_event);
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
    select b.id,b.inventory_item_id,b.menu,b.label,b.color,b.display_order,b.voucher_price as price,b.admin_photo is not null as has_photo
    from upt_private.paper_register_bar_tiles b
    where p_station='bar' and b.event_id=p_event and b.workplace_id=p_workplace and b.archived_at is null
    union all
    select m.id,m.inventory_item_id,m.menu,m.label,m.color,m.display_order,m.price_cents,m.admin_photo is not null
    from upt_private.own_register_merch_tiles m
    where p_station='merch' and m.event_id=p_event and m.workplace_id=p_workplace and m.archived_at is null
   ) c order by c.display_order,c.id limit 101
  )
  select count(*)::integer,coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.label,'menu',c.menu,'color',c.color,
    'price',c.price,'hasPhoto',c.has_photo,'available',case when i.available_quantity is null or i.total_quantity is null then 0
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

create or replace function public.upt_own_register_staff_transport(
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
    if p_command='tile-photo' and p_tender_clear is null and p_station in ('bar','merch') then
     return upt_private.own_register_operator_photo(p_station,p_event,p_workplace,p_session,p_request);
    end if;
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
