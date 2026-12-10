-- Ordinary Staff cashier. Existing own-register event and desk settings stay
-- the source of truth; no event, grant to private helpers, or provider is enabled.
-- Current-session checks and idempotent checkout still use the same locked
-- functions. The old fixture RPC stays closed, separately, without edits.
create function public.upt_own_register_staff_operational(
 p_command text,p_station text default null,p_event uuid default null,
 p_workplace uuid default null,p_session uuid default null,p_request uuid default null,
 p_received integer default null,p_tiles jsonb default null,p_tariff integer default null,
 p_half_pieces integer default null,p_tender_clear boolean default null)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog
as $register_transport$
declare discovered jsonb;
begin
 if upt_private.own_register_signed_staff() is not true then
  raise exception 'own_register_transport_unavailable' using errcode='42501';
 end if;
 if p_command='discover' and p_station is null and p_event is null and p_workplace is null
  and p_session is null and p_request is null and p_received is null and p_tiles is null
  and p_tariff is null and p_half_pieces is null and p_tender_clear is null then
  discovered:=upt_private.own_register_current_operator_scope();
  if exists(select 1 from public.events e where e.id=(discovered->>'eventId')::uuid
    and e.name not like 'UPT-QA-REGISTER-%') then return discovered;end if;
  return null;
 end if;

 if not exists(select 1 from public.events e where e.id=p_event and e.name not like 'UPT-QA-REGISTER-%') then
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
revoke all on function public.upt_own_register_staff_operational(text,text,uuid,uuid,uuid,uuid,integer,jsonb,integer,integer,boolean)
 from public,anon,authenticated,service_role;

grant execute on function public.upt_own_register_staff_operational(text,text,uuid,uuid,uuid,uuid,integer,jsonb,integer,integer,boolean) to authenticated;

-- Only the build gate reads this non-sensitive schema existence probe. It
-- takes no identifiers, accesses no records, and cannot grant cashier use.
create function public.upt_ordinary_staff_cashier_ready()
returns boolean language sql stable security invoker set search_path=pg_catalog
as $$
 select
 has_function_privilege('authenticated','public.upt_own_register_staff_operational(text,text,uuid,uuid,uuid,uuid,integer,jsonb,integer,integer,boolean)','execute')
 and not has_function_privilege('anon','public.upt_own_register_staff_operational(text,text,uuid,uuid,uuid,uuid,integer,jsonb,integer,integer,boolean)','execute')
 and not has_function_privilege('service_role','public.upt_own_register_staff_operational(text,text,uuid,uuid,uuid,uuid,integer,jsonb,integer,integer,boolean)','execute')
$$;
revoke all on function public.upt_ordinary_staff_cashier_ready() from public,anon,authenticated,service_role;
grant execute on function public.upt_ordinary_staff_cashier_ready() to anon,authenticated;
-- Normal pre-event administrator setup. Existing desks stay unchanged.
create or replace function public.upt_own_register_configure(p_event uuid,p_workplace uuid,p_mode text,p_station text,p_enabled boolean)
returns void language plpgsql security definer set search_path = pg_catalog, public, upt_private
as $register$
declare v_existing text;
begin
 if auth.uid() is null or public.upt_is_approved() is not true or public.upt_is_admin() is not true then
  raise exception 'own_register_not_authorized' using errcode='42501';
 end if;
 if p_event is null or p_workplace is null or p_enabled is null or p_mode is null or p_mode not in('own','eventpay')
   or p_station is null or p_station not in('tokens','bar','merch') then
  raise exception 'own_register_bad_configuration' using errcode='22023';
 end if;
 -- Setup is serialized even before a register row exists. Existing rows
 -- lock before the event, matching checkout's row-lock order.
 perform pg_advisory_xact_lock(hashtextextended('own-register-config:'||p_event::text,0));
 select mode into v_existing from upt_private.paper_register_events where event_id=p_event for update;
 perform 1 from public.events e join public.workplaces w on w.event_id=e.id
 where e.id=p_event and w.id=p_workplace and w.is_active and e.status in('draft','planning','published','setup')
  and e.start_at>clock_timestamp() for share of e,w;
 if not found then raise exception 'own_register_closed_configuration' using errcode='22023'; end if;
 if v_existing is not null and v_existing<>p_mode then
  -- Conservative: if a mode is already configured, never repurpose its rows.
  raise exception 'own_register_mode_already_selected' using errcode='22023';
 end if;
 if v_existing is null then insert into upt_private.paper_register_events(event_id,mode) values(p_event,p_mode); end if;
 if p_mode='eventpay' then
  if p_enabled then raise exception 'own_register_disabled' using errcode='22023'; end if;
  return;
 end if;
 if exists(
  select 1 from (
   select 'tokens' station from upt_private.own_register_token_desks where event_id=p_event and workplace_id=p_workplace
   union all select 'bar' from upt_private.paper_register_bars where event_id=p_event and workplace_id=p_workplace
   union all select 'merch' from upt_private.own_register_merch_desks where event_id=p_event and workplace_id=p_workplace
  ) desks where desks.station<>p_station
 ) then raise exception 'own_register_station_conflict' using errcode='22023'; end if;
 if p_enabled and not exists(select 1 from upt_private.paper_token_tariffs where event_id=p_event) then
  raise exception 'own_register_tariff_required' using errcode='22023';
 end if;
 if p_enabled and (
   (p_station='bar' and not exists(select 1 from upt_private.paper_register_bar_tiles where event_id=p_event and workplace_id=p_workplace and archived_at is null))
   or (p_station='merch' and not exists(select 1 from upt_private.own_register_merch_tiles where event_id=p_event and workplace_id=p_workplace and archived_at is null))
 ) then raise exception 'own_register_tiles_required' using errcode='22023'; end if;
 if p_station='tokens' then
  insert into upt_private.own_register_token_desks(event_id,workplace_id,enabled) values(p_event,p_workplace,p_enabled)
  on conflict(event_id,workplace_id) do update set enabled=excluded.enabled;
 elsif p_station='bar' then
  insert into upt_private.paper_register_bars(event_id,workplace_id,enabled) values(p_event,p_workplace,p_enabled)
  on conflict(event_id,workplace_id) do update set enabled=excluded.enabled;
 else
  insert into upt_private.own_register_merch_desks(event_id,workplace_id,enabled) values(p_event,p_workplace,p_enabled)
  on conflict(event_id,workplace_id) do update set enabled=excluded.enabled;
 end if;
end
$register$;

create or replace function public.upt_own_register_admin_snapshot(p_event uuid,p_workplace uuid default null)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,upt_private
as $register$
declare v_result jsonb; v_station text; v_mode text; v_enabled boolean;
begin
 perform upt_private.own_register_assert_admin_event(p_event);
 if p_workplace is not null and not exists(
  select 1 from public.workplaces w where w.id=p_workplace and w.event_id=p_event and w.is_active
 ) then raise exception 'own_register_bad_workplace' using errcode='22023'; end if;
 select mode into v_mode from upt_private.paper_register_events where event_id=p_event;
 if v_mode='own' and p_workplace is not null then
  select desk.station,desk.enabled into v_station,v_enabled from (
   select 'bar' station,b.enabled from upt_private.paper_register_bars b where event_id=p_event and workplace_id=p_workplace
   union all select 'merch',m.enabled from upt_private.own_register_merch_desks m where event_id=p_event and workplace_id=p_workplace
   union all select 'tokens',t.enabled from upt_private.own_register_token_desks t where event_id=p_event and workplace_id=p_workplace
  ) desk order by desk.station limit 1;
 end if;
 select jsonb_build_object(
  'mode',v_mode,'station',v_station,'checkoutEnabled',v_enabled,
  'tariffReady',exists(select 1 from upt_private.paper_token_tariffs where event_id=p_event),
  'canConfigure',public.upt_is_admin() is true and e.start_at>statement_timestamp()
     and e.status in('draft','planning','published','setup') and v_mode is distinct from 'eventpay',
  'canArchive',public.upt_is_admin() is true,
  'canEdit',v_station in ('bar','merch') and e.status not in('closed','archived','completed'),
  'hasDefault',exists(select 1 from upt_private.own_register_templates where station=v_station),
  'workplaces',coalesce((select jsonb_agg(jsonb_build_object('id',w.id,'name',w.name) order by w.name,w.id)
    from public.workplaces w where w.is_active and w.event_id=e.id),'[]'::jsonb),
  'stock',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'catalogItemId',i.catalog_item_id) order by i.name,i.id)
    from public.inventory_items i where v_station in ('bar','merch') and i.is_active and i.event_id=e.id and i.workplace_id=p_workplace),'[]'::jsonb),
  'tiles',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'menu',t.menu,'name',t.label,'description',t.description,
       'inventoryItemId',t.inventory_item_id,'color',t.color,'price',t.price,'hasPhoto',t.has_photo) order by t.menu,t.display_order,t.id)
    from (
      select b.id,b.menu,b.label,b.description,b.inventory_item_id,b.color,b.voucher_price as price,b.display_order,(b.admin_photo is not null) as has_photo
       from upt_private.paper_register_bar_tiles b
       where v_station='bar' and b.event_id=e.id and b.workplace_id=p_workplace and b.archived_at is null
      union all
      select m.id,m.menu,m.label,m.description,m.inventory_item_id,m.color,m.price_cents,m.display_order,(m.admin_photo is not null)
       from upt_private.own_register_merch_tiles m
       where v_station='merch' and m.event_id=e.id and m.workplace_id=p_workplace and m.archived_at is null
    ) t),'[]'::jsonb)
 ) into v_result from public.events e where e.id=p_event;
 return v_result;
end
$register$;

notify pgrst,'reload schema';
