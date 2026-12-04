-- Dormant own register foundation. No existing event is enabled by migration.
create table upt_private.paper_register_events (
 event_id uuid primary key references public.events(id) on delete restrict,
 mode text not null check(mode in ('own','eventpay')),
 paper_issued integer not null default 0 check(paper_issued>=0),
 paper_collected integer not null default 0 check(paper_collected between 0 and paper_issued)
);
create table upt_private.paper_register_bars (
 event_id uuid not null references upt_private.paper_register_events(event_id) on delete restrict,
 workplace_id uuid not null references public.workplaces(id) on delete restrict,
 enabled boolean not null default false,
 primary key(event_id,workplace_id)
);
create table upt_private.paper_register_bar_tiles (
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null,
 workplace_id uuid not null,
 inventory_item_id uuid not null references public.inventory_items(id) on delete restrict,
 menu text not null check(menu in ('softs','strongs','food')),
 label text not null check(char_length(btrim(label)) between 1 and 80),
 description text not null default '' check(char_length(description)<=200),
 color text check(color ~ '^#[a-f0-9]{6}$'),
 display_order integer not null default 0 check(display_order>=0),
 voucher_price integer not null check(voucher_price between 1 and 9999),
 archived_at timestamptz,
 foreign key(event_id,workplace_id) references upt_private.paper_register_bars(event_id,workplace_id) on delete restrict
);
create unique index paper_bar_active_item_once on upt_private.paper_register_bar_tiles(event_id,workplace_id,inventory_item_id) where archived_at is null;
alter table upt_private.paper_register_events enable row level security;
alter table upt_private.paper_register_bars enable row level security;
alter table upt_private.paper_register_bar_tiles enable row level security;
revoke all on upt_private.paper_register_events,upt_private.paper_register_bars,upt_private.paper_register_bar_tiles from public,anon,authenticated;

-- Administrative catalogue for the own register only. No migration activation,
-- payment calls, stock mutation, storage upload, or existing-history deletion.
create table upt_private.own_register_merch_desks(
 event_id uuid not null references upt_private.paper_register_events(event_id) on delete restrict,
 workplace_id uuid not null references public.workplaces(id) on delete restrict,
 enabled boolean not null default false,
 primary key(event_id,workplace_id)
);
create table upt_private.own_register_merch_tiles(
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null,
 workplace_id uuid not null,
 inventory_item_id uuid not null references public.inventory_items(id) on delete restrict,
 menu text not null check(menu in('t-shirts','hoodies','accessories')),
 label text not null check(char_length(btrim(label)) between 1 and 80),
 description text not null default '' check(char_length(description)<=200),
 color text check(color ~ '^#[a-f0-9]{6}$'),
 price_cents integer not null check(price_cents between 1 and 9999999),
 display_order integer not null default 0 check(display_order>=0),
 archived_at timestamptz,
 foreign key(event_id,workplace_id) references upt_private.own_register_merch_desks(event_id,workplace_id) on delete restrict
);
create unique index own_merch_active_item_once on upt_private.own_register_merch_tiles(event_id,workplace_id,inventory_item_id) where archived_at is null;
alter table upt_private.own_register_merch_desks enable row level security;
alter table upt_private.own_register_merch_tiles enable row level security;
revoke all on upt_private.own_register_merch_desks,upt_private.own_register_merch_tiles from public,anon,authenticated;

create or replace function public.upt_own_register_configure(p_event uuid,p_workplace uuid,p_mode text,p_station text,p_enabled boolean)
returns void language plpgsql security definer set search_path = pg_catalog, public, upt_private
as $register$
declare v_existing text;
begin
 if auth.uid() is null or public.upt_is_approved() is not true or public.upt_is_admin() is not true then
  raise exception 'own_register_not_authorized' using errcode='42501';
 end if;
 if p_event is null or p_workplace is null or p_enabled is null or p_mode is null or p_mode not in('own','eventpay')
   or p_station is null or p_station not in('bar','merch') then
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
 -- This catalogue release never activates checkout; only dormant layouts may be prepared.
 if p_enabled is true then raise exception 'own_register_checkout_not_available' using errcode='22023'; end if;
 if p_mode='eventpay' then
  if p_enabled then raise exception 'own_register_disabled' using errcode='22023'; end if;
  return;
 end if;
 if p_station='bar' then
  if exists(select 1 from upt_private.own_register_merch_desks where event_id=p_event and workplace_id=p_workplace) then
   raise exception 'own_register_station_conflict' using errcode='22023'; end if;
  insert into upt_private.paper_register_bars(event_id,workplace_id,enabled) values(p_event,p_workplace,p_enabled)
  on conflict(event_id,workplace_id) do update set enabled=excluded.enabled;
 else
  if exists(select 1 from upt_private.paper_register_bars where event_id=p_event and workplace_id=p_workplace) then
   raise exception 'own_register_station_conflict' using errcode='22023'; end if;
  insert into upt_private.own_register_merch_desks(event_id,workplace_id,enabled) values(p_event,p_workplace,p_enabled)
  on conflict(event_id,workplace_id) do update set enabled=excluded.enabled;
 end if;
end
$register$;
revoke all on function public.upt_own_register_configure(uuid,uuid,text,text,boolean) from public,anon,authenticated;
grant execute on function public.upt_own_register_configure(uuid,uuid,text,text,boolean) to authenticated;

-- Route editors validate the same role and lock the event's register before
-- any change, including reorder/archive calls. The station must already exist.
create or replace function upt_private.own_register_lock_catalogue(p_event uuid,p_workplace uuid,p_station text)
returns void language plpgsql security definer set search_path = pg_catalog, public, upt_private
as $register$
begin
 if auth.uid() is null or public.upt_is_approved() is not true or public.upt_can_manage_administration() is not true then
  raise exception 'own_register_not_authorized' using errcode='42501';
 end if;
 if p_station is null or p_station not in('bar','merch') then
  raise exception 'own_register_bad_configuration' using errcode='22023';
 end if;
 perform 1 from upt_private.paper_register_events x join public.workplaces w on w.event_id=x.event_id
 join public.events e on e.id=x.event_id
 where x.event_id=p_event and x.mode='own' and w.id=p_workplace and w.is_active and e.status not in('closed','archived','completed')
  for update of x;
 if not found or (p_station='bar' and not exists(
  select 1 from upt_private.paper_register_bars where event_id=p_event and workplace_id=p_workplace
 )) or (p_station='merch' and not exists(
  select 1 from upt_private.own_register_merch_desks where event_id=p_event and workplace_id=p_workplace
 )) then raise exception 'own_register_disabled' using errcode='22023'; end if;
end
$register$;
revoke all on function upt_private.own_register_lock_catalogue(uuid,uuid,text) from public,anon,authenticated;

create or replace function public.upt_own_register_save_tile(
 p_event uuid,p_workplace uuid,p_station text,p_tile uuid,p_inventory uuid,
 p_menu text,p_label text,p_description text,p_color text,p_price integer)
returns uuid language plpgsql security definer set search_path = pg_catalog, public, upt_private
as $register$
declare v_id uuid;
begin
 if auth.uid() is null or public.upt_is_approved() is not true then raise exception 'own_register_not_authorized' using errcode='42501'; end if;
 perform upt_private.own_register_lock_catalogue(p_event,p_workplace,p_station);
 if p_label is null or char_length(btrim(p_label)) not between 1 and 80 or char_length(coalesce(p_description,''))>200
  or (p_color is not null and p_color !~ '^#[a-f0-9]{6}$') or p_price is null or p_menu is null
  or (p_station='bar' and (p_menu not in('softs','strongs','food') or p_price not between 1 and 9999))
  or (p_station='merch' and (p_menu not in('t-shirts','hoodies','accessories') or p_price not between 1 and 9999999))
 then raise exception 'own_register_bad_tile' using errcode='22023'; end if;
 if not exists(
  select 1 from public.inventory_items where id=p_inventory and event_id=p_event and workplace_id=p_workplace and is_active
 ) then raise exception 'own_register_stock_scope' using errcode='22023'; end if;
 if p_station='bar' then
  if p_tile is null then
   insert into upt_private.paper_register_bar_tiles(event_id,workplace_id,inventory_item_id,menu,label,description,color,voucher_price,display_order)
   select p_event,p_workplace,p_inventory,p_menu,btrim(p_label),coalesce(p_description,''),p_color,p_price,coalesce(max(display_order)+1,0)
   from upt_private.paper_register_bar_tiles where event_id=p_event and workplace_id=p_workplace and menu=p_menu and archived_at is null
   returning id into v_id;
  else
   update upt_private.paper_register_bar_tiles set inventory_item_id=p_inventory,menu=p_menu,label=btrim(p_label),
    description=coalesce(p_description,''),color=p_color,voucher_price=p_price
   where id=p_tile and event_id=p_event and workplace_id=p_workplace and archived_at is null returning id into v_id;
  end if;
 else
  if p_tile is null then
   insert into upt_private.own_register_merch_tiles(event_id,workplace_id,inventory_item_id,menu,label,description,color,price_cents,display_order)
   select p_event,p_workplace,p_inventory,p_menu,btrim(p_label),coalesce(p_description,''),p_color,p_price,coalesce(max(display_order)+1,0)
   from upt_private.own_register_merch_tiles where event_id=p_event and workplace_id=p_workplace and menu=p_menu and archived_at is null
   returning id into v_id;
  else
   update upt_private.own_register_merch_tiles set inventory_item_id=p_inventory,menu=p_menu,label=btrim(p_label),
    description=coalesce(p_description,''),color=p_color,price_cents=p_price
   where id=p_tile and event_id=p_event and workplace_id=p_workplace and archived_at is null returning id into v_id;
  end if;
 end if;
 if v_id is null then raise exception 'own_register_bad_tile' using errcode='22023'; end if;
 return v_id;
end
$register$;
revoke all on function public.upt_own_register_save_tile(uuid,uuid,text,uuid,uuid,text,text,text,text,integer) from public,anon,authenticated;
grant execute on function public.upt_own_register_save_tile(uuid,uuid,text,uuid,uuid,text,text,text,text,integer) to authenticated;

create or replace function public.upt_own_register_reorder(p_event uuid,p_workplace uuid,p_station text,p_menu text,p_order uuid[])
returns void language plpgsql security definer set search_path = pg_catalog, public, upt_private
as $register$
declare actual uuid[];
begin
 if auth.uid() is null or public.upt_is_approved() is not true then raise exception 'own_register_not_authorized' using errcode='42501'; end if;
 perform upt_private.own_register_lock_catalogue(p_event,p_workplace,p_station);
 if cardinality(p_order) is null or cardinality(p_order) not between 1 and 150
    or array_ndims(p_order)<>1 or array_position(p_order,null) is not null
 then raise exception 'own_register_bad_order' using errcode='22023'; end if;
 if p_station='bar' then
  select array_agg(id order by id) into actual from upt_private.paper_register_bar_tiles
  where event_id=p_event and workplace_id=p_workplace and menu=p_menu and archived_at is null;
 else
  select array_agg(id order by id) into actual from upt_private.own_register_merch_tiles
  where event_id=p_event and workplace_id=p_workplace and menu=p_menu and archived_at is null;
 end if;
 if actual is distinct from (select array_agg(id order by id) from unnest(p_order) id) then
  raise exception 'own_register_bad_order' using errcode='22023';
 end if;
 if p_station='bar' then
  update upt_private.paper_register_bar_tiles tile set display_order=(desired.pos-1)::integer
  from unnest(p_order) with ordinality desired(id,pos) where tile.id=desired.id;
 else
  update upt_private.own_register_merch_tiles tile set display_order=(desired.pos-1)::integer
  from unnest(p_order) with ordinality desired(id,pos) where tile.id=desired.id;
 end if;
end
$register$;
revoke all on function public.upt_own_register_reorder(uuid,uuid,text,text,uuid[]) from public,anon,authenticated;
grant execute on function public.upt_own_register_reorder(uuid,uuid,text,text,uuid[]) to authenticated;

create or replace function public.upt_own_register_archive_tile(p_event uuid,p_workplace uuid,p_station text,p_tile uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public, upt_private
as $register$
begin
 if auth.uid() is null or public.upt_is_approved() is not true or public.upt_is_admin() is not true then
  raise exception 'own_register_not_authorized' using errcode='42501';
 end if;
 perform upt_private.own_register_lock_catalogue(p_event,p_workplace,p_station);
 if p_station='bar' then
  update upt_private.paper_register_bar_tiles set archived_at=statement_timestamp()
  where id=p_tile and event_id=p_event and workplace_id=p_workplace and archived_at is null;
 else
  update upt_private.own_register_merch_tiles set archived_at=statement_timestamp()
  where id=p_tile and event_id=p_event and workplace_id=p_workplace and archived_at is null;
 end if;
 if not found then raise exception 'own_register_bad_tile' using errcode='22023'; end if;
end
$register$;
revoke all on function public.upt_own_register_archive_tile(uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.upt_own_register_archive_tile(uuid,uuid,text,uuid) to authenticated;

-- Templates contain stable product identities and appearance, never live
-- inventory row IDs, paid orders, stock counts, or signed photo URLs.
create table upt_private.own_register_templates(
 station text primary key check(station in('bar','merch')),
 entries jsonb not null check(jsonb_typeof(entries)='array' and jsonb_array_length(entries) between 1 and 150),
 updated_by uuid not null,
 updated_at timestamptz not null default now()
);
alter table upt_private.own_register_templates enable row level security;
revoke all on upt_private.own_register_templates from public,anon,authenticated;

create or replace function public.upt_own_register_save_template(p_event uuid,p_workplace uuid,p_station text)
returns integer language plpgsql security definer set search_path = pg_catalog, public, upt_private
as $register$
declare saved jsonb; total integer; stock_keys integer;
begin
 if auth.uid() is null or public.upt_is_approved() is not true then raise exception 'own_register_not_authorized' using errcode='42501'; end if;
 perform upt_private.own_register_lock_catalogue(p_event,p_workplace,p_station);
 with tiles as (
  select id,inventory_item_id,menu,label,description,color,voucher_price as price,display_order
  from upt_private.paper_register_bar_tiles where p_station='bar' and event_id=p_event and workplace_id=p_workplace and archived_at is null
  union all
  select id,inventory_item_id,menu,label,description,color,price_cents as price,display_order
  from upt_private.own_register_merch_tiles where p_station='merch' and event_id=p_event and workplace_id=p_workplace and archived_at is null
 )
 select jsonb_agg(jsonb_build_object('catalogItemId',i.catalog_item_id,'menu',t.menu,'label',t.label,
  'description',t.description,'color',t.color,'price',t.price) order by t.menu,t.display_order,t.id),
  count(*),count(distinct i.catalog_item_id) into saved,total,stock_keys
 from tiles t left join public.inventory_items i on i.id=t.inventory_item_id and i.event_id=p_event
  and i.workplace_id=p_workplace and i.is_active;
 if total not between 1 and 150 or stock_keys<>total then
  raise exception 'own_register_template_stock_scope' using errcode='22023';
 end if;
 insert into upt_private.own_register_templates(station,entries,updated_by)
 values(p_station,saved,auth.uid())
 on conflict(station) do update set entries=excluded.entries,updated_by=excluded.updated_by,updated_at=now();
 return total;
end
$register$;
revoke all on function public.upt_own_register_save_template(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.upt_own_register_save_template(uuid,uuid,text) to authenticated;

create or replace function public.upt_own_register_apply_template(p_event uuid,p_workplace uuid,p_station text)
returns integer language plpgsql security definer set search_path = pg_catalog, public, upt_private
as $register$
declare saved jsonb; entry jsonb; target_ids uuid[];
begin
 if auth.uid() is null or public.upt_is_approved() is not true then raise exception 'own_register_not_authorized' using errcode='42501'; end if;
 perform upt_private.own_register_lock_catalogue(p_event,p_workplace,p_station);
 if (p_station='bar' and exists(
  select 1 from upt_private.paper_register_bar_tiles where event_id=p_event and workplace_id=p_workplace and archived_at is null
 )) or (p_station='merch' and exists(
  select 1 from upt_private.own_register_merch_tiles where event_id=p_event and workplace_id=p_workplace and archived_at is null
 )) then raise exception 'own_register_template_target_not_empty' using errcode='22023'; end if;
 select entries into saved from upt_private.own_register_templates where station=p_station for share;
 if not found then raise exception 'own_register_template_missing' using errcode='22023'; end if;
 for entry in select value from jsonb_array_elements(saved) loop
  select array_agg(id) into target_ids from public.inventory_items
  where event_id=p_event and workplace_id=p_workplace and is_active and catalog_item_id=(entry->>'catalogItemId')::uuid;
  if cardinality(target_ids) is distinct from 1 then
   raise exception 'own_register_template_stock_scope' using errcode='22023';
  end if;
  perform public.upt_own_register_save_tile(p_event,p_workplace,p_station,null,target_ids[1],
   entry->>'menu',entry->>'label',entry->>'description',entry->>'color',(entry->>'price')::integer);
 end loop;
 return jsonb_array_length(saved);
end
$register$;
revoke all on function public.upt_own_register_apply_template(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.upt_own_register_apply_template(uuid,uuid,text) to authenticated;

-- Signed read model for the actual Administration Sales workspace.
-- Catalogue editing must not read or change bookings, stock quantities or provider settings.
alter table upt_private.paper_register_bar_tiles add column admin_photo bytea check(octet_length(admin_photo)<=65536);
alter table upt_private.own_register_merch_tiles add column admin_photo bytea check(octet_length(admin_photo)<=65536);


create or replace function upt_private.own_register_assert_admin_event(p_event uuid)
returns void language plpgsql stable security definer set search_path=pg_catalog,public,upt_private
as $register$
begin
 if auth.uid() is null or public.upt_is_approved() is not true or public.upt_can_manage_administration() is not true then
  raise exception 'own_register_not_authorized' using errcode='42501';
 end if;
 if not exists(
  select 1 from public.events e where e.id=p_event and e.status<>'archived'
  and (public.upt_is_admin() is true
   or exists(select 1 from public.event_members m where m.event_id=e.id and m.user_id=auth.uid())
   or exists(select 1 from public.shifts s where s.event_id=e.id and s.user_id=auth.uid() and s.status<>'cancelled'))
 ) then raise exception 'own_register_event_scope' using errcode='42501'; end if;
end
$register$;
revoke all on function upt_private.own_register_assert_admin_event(uuid) from public,anon,authenticated;

create or replace function public.upt_own_register_admin_snapshot(p_event uuid,p_workplace uuid default null)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,upt_private
as $register$
declare v_result jsonb; v_station text; v_mode text;
begin
 perform upt_private.own_register_assert_admin_event(p_event);
 if p_workplace is not null and not exists(
  select 1 from public.workplaces w where w.id=p_workplace and w.event_id=p_event and w.is_active
 ) then raise exception 'own_register_bad_workplace' using errcode='22023'; end if;
 select mode into v_mode from upt_private.paper_register_events where event_id=p_event;
 if v_mode='own' and p_workplace is not null then
  if exists(select from upt_private.paper_register_bars where event_id=p_event and workplace_id=p_workplace) then v_station:='bar';
  elsif exists(select from upt_private.own_register_merch_desks where event_id=p_event and workplace_id=p_workplace) then v_station:='merch'; end if;
 end if;
 select jsonb_build_object(
  'mode',v_mode,'station',v_station,
  'canConfigure',public.upt_is_admin() is true and e.start_at>statement_timestamp()
     and e.status in('draft','planning','published','setup') and v_mode is distinct from 'eventpay',
  'canArchive',public.upt_is_admin() is true,
  'canEdit',v_station is not null and e.status not in('closed','archived','completed'),
  'hasDefault',exists(select 1 from upt_private.own_register_templates where station=v_station),
  'workplaces',coalesce((select jsonb_agg(jsonb_build_object('id',w.id,'name',w.name) order by w.name,w.id)
    from public.workplaces w where w.is_active and w.event_id=e.id),'[]'::jsonb),
  'stock',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'catalogItemId',i.catalog_item_id) order by i.name,i.id)
    from public.inventory_items i where v_station is not null and i.is_active and i.event_id=e.id and i.workplace_id=p_workplace),'[]'::jsonb),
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
revoke all on function public.upt_own_register_admin_snapshot(uuid,uuid) from public,anon,authenticated;
grant execute on function public.upt_own_register_admin_snapshot(uuid,uuid) to authenticated;

-- Apply the exact same event scope on writes, including direct authenticated SQL RPC by clients.
-- Keep the existing event-wide lock and validate both event and workplace before editing.
create or replace function upt_private.own_register_lock_catalogue(p_event uuid,p_workplace uuid,p_station text)
returns void language plpgsql security definer set search_path=pg_catalog,public,upt_private
as $register$
begin
 perform upt_private.own_register_assert_admin_event(p_event);
 if p_station is null or p_station not in('bar','merch') then
  raise exception 'own_register_bad_configuration' using errcode='22023';
 end if;
 perform 1 from upt_private.paper_register_events x join public.workplaces w on w.event_id=x.event_id
 join public.events e on e.id=x.event_id
 where x.event_id=p_event and x.mode='own' and w.id=p_workplace and w.is_active and e.status not in('closed','archived','completed')
 for update of x;
 if not found or (p_station='bar' and not exists(
  select 1 from upt_private.paper_register_bars where event_id=p_event and workplace_id=p_workplace
 )) or (p_station='merch' and not exists(
  select 1 from upt_private.own_register_merch_desks where event_id=p_event and workplace_id=p_workplace
 )) then raise exception 'own_register_disabled' using errcode='22023'; end if;
end
$register$;
revoke all on function upt_private.own_register_lock_catalogue(uuid,uuid,text) from public,anon,authenticated;

-- Private, bounded 64 KiB raster thumbnails (not original uploads). No bucket or public URL.
-- Persist a tile's settings and thumbnail in the same DB transaction.
create or replace function public.upt_own_register_admin_save_tile(
 p_event uuid,p_workplace uuid,p_station text,p_tile uuid,p_inventory uuid,p_menu text,
 p_label text,p_description text,p_color text,p_price integer,p_photo_jpeg text default null)
returns uuid language plpgsql security definer set search_path=pg_catalog,public,upt_private
as $register$
declare v_id uuid; v_photo bytea;
begin
 perform upt_private.own_register_assert_admin_event(p_event);
 if p_photo_jpeg is not null then
  if length(p_photo_jpeg) not between 8 and 87384 or p_photo_jpeg !~ '^[A-Za-z0-9+/]+={0,2}$' then
   raise exception 'own_register_bad_photo' using errcode='22023';
  end if;
  v_photo:=decode(p_photo_jpeg,'base64');
  if octet_length(v_photo) not between 5 and 65536 or substring(v_photo from 1 for 3)<>decode('ffd8ff','hex')
    or substring(v_photo from octet_length(v_photo)-1 for 2)<>decode('ffd9','hex') then
   raise exception 'own_register_bad_photo' using errcode='22023';
  end if;
 end if;
 v_id:=public.upt_own_register_save_tile(p_event,p_workplace,p_station,p_tile,p_inventory,p_menu,p_label,p_description,p_color,p_price);
 if v_photo is not null and p_station='bar' then
  update upt_private.paper_register_bar_tiles set admin_photo=v_photo where id=v_id and event_id=p_event and workplace_id=p_workplace;
 elsif v_photo is not null and p_station='merch' then
  update upt_private.own_register_merch_tiles set admin_photo=v_photo where id=v_id and event_id=p_event and workplace_id=p_workplace;
 end if;
 return v_id;
end
$register$;
revoke all on function public.upt_own_register_admin_save_tile(uuid,uuid,text,uuid,uuid,text,text,text,text,integer,text)
 from public,anon,authenticated;
grant execute on function public.upt_own_register_admin_save_tile(uuid,uuid,text,uuid,uuid,text,text,text,text,integer,text)
 to authenticated;

-- Fetch only the requested page of images, not the catalogue's entire photo collection.
create or replace function public.upt_own_register_admin_photos(p_event uuid,p_workplace uuid,p_tiles uuid[])
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,upt_private
as $register$
declare v_photos jsonb;
begin
 perform upt_private.own_register_assert_admin_event(p_event);
 if cardinality(p_tiles) is null or cardinality(p_tiles) not between 1 and 16 or array_ndims(p_tiles)<>1 then
  raise exception 'own_register_bad_photo_selection' using errcode='22023';
 end if;
 if not exists(select from upt_private.paper_register_events e join public.workplaces w on w.event_id=e.event_id
  where e.event_id=p_event and e.mode='own' and w.id=p_workplace and w.is_active) then
  raise exception 'own_register_bad_workplace' using errcode='22023';
 end if;
 select jsonb_object_agg(id,replace(encode(admin_photo,'base64'),chr(10),'')) into v_photos from (
  select id,admin_photo from upt_private.paper_register_bar_tiles
  where id=any(p_tiles) and event_id=p_event and workplace_id=p_workplace and archived_at is null and admin_photo is not null
  union all
  select id,admin_photo from upt_private.own_register_merch_tiles
  where id=any(p_tiles) and event_id=p_event and workplace_id=p_workplace and archived_at is null and admin_photo is not null
 ) t;
 return coalesce(v_photos,'{}'::jsonb);
end
$register$;
revoke all on function public.upt_own_register_admin_photos(uuid,uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.upt_own_register_admin_photos(uuid,uuid,uuid[]) to authenticated;
