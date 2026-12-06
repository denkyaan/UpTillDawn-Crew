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
   else jsonb_build_object('vouchersPerStrip',t.vouchers_per_strip,'allowHalf',t.allow_half)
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
