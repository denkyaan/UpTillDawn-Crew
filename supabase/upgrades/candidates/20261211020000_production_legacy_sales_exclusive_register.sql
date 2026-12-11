-- Candidate only: deploy with the Production ordinary register and only
-- against the reviewed legacy writer. Existing legacy refunds are unchanged.
-- No desk is enabled and no historical entries are moved or changed.
do $guard$
begin
 if md5(pg_get_functiondef(to_regprocedure('public.upt_sales_record(uuid,integer,text)')))
      is distinct from '8811e883fc3ab9773463e1a8f11f30cf'
 or md5(pg_get_functiondef(to_regprocedure('public.upt_sales_refund(uuid,integer,text)')))
      is distinct from '1149074a3ebccefbd763579afae84415'
 or md5(pg_get_functiondef(to_regprocedure('public.upt_own_register_configure(uuid,uuid,text,text,boolean)')))
      is distinct from '04aac9e45403388ded1f6e374c646591' then
  raise exception 'production_register_unreviewed_function_baseline';
 end if;
end
$guard$;

create or replace function public.upt_sales_record(
  p_item uuid,
  p_quantity integer,
  p_payment_method text
) returns uuid
language plpgsql
security definer
set search_path='pg_catalog','public','upt_private'
as $fn$
declare
  v_actor uuid:=auth.uid();
  v_item public.inventory_items%rowtype;
  v_sale uuid;
  v_event uuid;
  v_workplace uuid;
begin
  if v_actor is null or not public.upt_is_approved() then raise exception 'Aanmelden vereist.'; end if;
  if p_quantity not between 1 and 10000 then raise exception 'Ongeldig verkoopaantal.'; end if;
  if p_payment_method not in('cash','card') then raise exception 'Kies cash of kaart.'; end if;

  -- Share the configuration lock BEFORE taking the inventory row lock. Own
  -- checkout uses those rows too. Do not put this gate in an INSERT trigger
  -- after the older writer has already locked or changed stock.
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'sales_scope_snapshot_unavailable' using errcode='40001';
  end if;
  select event_id,workplace_id into v_event,v_workplace
    from public.inventory_items where id=p_item and is_active=true;
  if not found then raise exception 'Inventarisitem niet gevonden.'; end if;
  if not upt_private.sales_can_transact(v_event,v_workplace,v_actor) then
    raise exception 'Geen toegang om op deze werkplek te verkopen.';
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('own-register-config:'||v_event::text,0));

  select * into v_item
  from public.inventory_items
  where id=p_item and is_active=true
  for update;

  if not found then raise exception 'Inventarisitem niet gevonden.'; end if;
  if not v_item.sale_enabled or v_item.sale_category not in('merch','token') or v_item.sale_price_cents is null then
    raise exception 'Dit inventarisitem is niet ingesteld voor verkoop.';
  end if;
  if not upt_private.sales_can_transact(v_item.event_id,v_item.workplace_id,v_actor) then
    raise exception 'Geen toegang om op deze werkplek te verkopen.';
  end if;
  -- After the advisory wait, the fresh, locked item must still belong to
  -- the same workplace. Do not book if it moved across scopes.
  if v_item.event_id is distinct from v_event or v_item.workplace_id is distinct from v_workplace then
    raise exception 'sales_scope_changed' using errcode='40001';
  end if;
  if exists (
    select 1 from upt_private.paper_register_events e where e.event_id=v_event and e.mode='own'
    and (exists (select 1 from upt_private.own_register_token_desks d
      where d.event_id=v_event and d.workplace_id=v_workplace and d.enabled)
    or exists (select 1 from upt_private.own_register_merch_desks d
      where d.event_id=v_event and d.workplace_id=v_workplace and d.enabled)
    or exists (select 1 from upt_private.paper_register_bars d
      where d.event_id=v_event and d.workplace_id=v_workplace and d.enabled))
  ) then raise exception 'sales_use_own_register' using errcode='55000'; end if;
  if v_item.available_quantity<p_quantity then
    raise exception 'Onvoldoende voorraad voor deze verkoop.';
  end if;

  update public.inventory_items
  set available_quantity=available_quantity-p_quantity,
      total_quantity=total_quantity-p_quantity,
      updated_at=now()
  where id=v_item.id;

  insert into public.sales_transactions(
    event_id,workplace_id,inventory_item_id,seller_id,transaction_type,
    product_name,sale_category,quantity,unit_price_cents,payment_method
  ) values(
    v_item.event_id,v_item.workplace_id,v_item.id,v_actor,'sale',
    v_item.name,v_item.sale_category,p_quantity,v_item.sale_price_cents,p_payment_method
  ) returning id into v_sale;

  insert into public.inventory_movements(
    item_id,event_id,workplace_id,actor_id,movement_type,quantity,notes
  ) values(
    v_item.id,v_item.event_id,v_item.workplace_id,v_actor,'sold',p_quantity,
    'Verkoop · '||case when p_payment_method='cash' then 'cash' else 'kaart' end
  );

  return v_sale;
end
$fn$;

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
 if p_mode='own' and p_enabled and current_setting('transaction_isolation') <> 'read committed' then
  raise exception 'sales_scope_snapshot_unavailable' using errcode='40001';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('own-register-config:'||p_event::text,0));
 -- The new drawer must never inherit cash from an existing legacy ledger at
 -- this desk/event. Preserve that ledger, including any historical refunds.
 if p_mode='own' and p_enabled and exists(
  select 1 from public.sales_transactions tx where tx.event_id=p_event
   and tx.workplace_id=p_workplace and tx.transaction_type='sale'
 ) then raise exception 'own_register_legacy_activity_at_desk' using errcode='55000'; end if;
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
