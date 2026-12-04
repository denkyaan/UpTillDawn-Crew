-- An event explicitly selects a saved layout; its layout is then frozen.
-- Only catalogue rows are created, after every linked stock article exists.
-- This never creates stock, changes quantities, starts sales or overwrites tiles.
create table upt_private.event_register_layout_selections(
 event_id uuid not null references public.events(id) on delete restrict,
 workplace_id uuid not null references public.workplaces(id) on delete restrict,
 station text not null check(station in('bar','merch')),
 layout_id uuid not null references upt_private.saved_register_layouts(id) on delete restrict,
 revision integer not null,
 layout_name text not null,
 selected_by uuid not null,
 state text not null default 'pending' check(state in('pending','copied','conflict')),
 copied_at timestamptz,
 primary key(event_id,workplace_id,station)
);
create table upt_private.event_register_layout_tiles(
 event_id uuid not null,workplace_id uuid not null,station text not null,id uuid not null,
 menu text not null,label text not null,stock_name text,description text not null,color text,price integer not null,
 display_order integer not null,catalog_item_id uuid,photo bytea,
 primary key(event_id,workplace_id,station,id),
 foreign key(event_id,workplace_id,station)
  references upt_private.event_register_layout_selections(event_id,workplace_id,station) on delete cascade
);
alter table upt_private.event_register_layout_selections enable row level security;
alter table upt_private.event_register_layout_tiles enable row level security;
revoke all on upt_private.event_register_layout_selections,upt_private.event_register_layout_tiles from public,anon,authenticated;

create or replace function upt_private.event_register_layout_stock(p_event uuid,p_workplace uuid,p_station text)
returns table(tile_id uuid,stock_id uuid,match_state text) language sql stable security definer set search_path='pg_catalog'
as $register$
 with candidates as (
  select t.id,hit.ids
  from upt_private.event_register_layout_tiles t
  left join lateral (
   select array_agg(found.id order by found.id) ids from (
    select i.id from public.inventory_items i
     where i.event_id=p_event and i.workplace_id=p_workplace and i.is_active
     and (case when t.catalog_item_id is not null then i.catalog_item_id=t.catalog_item_id else
       upt_private.register_stock_key(i.name)=upt_private.register_stock_key(coalesce(t.stock_name,t.label)) end)
     order by i.id limit 2
   ) found
  ) hit on true
  where t.event_id=p_event and t.workplace_id=p_workplace and t.station=p_station
 ), unique_matches as (
  select c.id,c.ids,count(*) filter(where cardinality(c.ids)=1) over(partition by c.ids[1]) competing
  from candidates c
 )
 select id,case when cardinality(ids)=1 and competing=1 then ids[1] end,
  case when coalesce(cardinality(ids),0)=0 then 'pending'
    when cardinality(ids)=1 and competing=1 then 'matched' else 'ambiguous' end
 from unique_matches
$register$;
revoke all on function upt_private.event_register_layout_stock(uuid,uuid,text) from public,anon,authenticated;

create or replace function upt_private.reconcile_event_register_layout(p_event uuid,p_workplace uuid,p_station text)
returns void language plpgsql security definer set search_path='pg_catalog'
as $register$
declare v_state text;
begin
 -- This serializes with edits from the existing event catalogue.
 perform 1 from upt_private.paper_register_events x join public.events e on e.id=x.event_id
 join public.workplaces w on w.event_id=e.id and w.id=p_workplace and w.is_active
 where x.event_id=p_event and x.mode='own' and e.status not in('closed','archived','completed','cancelled') and e.end_at>clock_timestamp()
 for update of x;
 if not found then return;end if;
 select state into v_state from upt_private.event_register_layout_selections s
 where s.event_id=p_event and s.workplace_id=p_workplace and s.station=p_station for update;
 if v_state is distinct from 'pending' then return;end if;
 if (p_station='bar' and not exists(select 1 from upt_private.paper_register_bars where event_id=p_event and workplace_id=p_workplace and not enabled))
  or (p_station='merch' and not exists(select 1 from upt_private.own_register_merch_desks where event_id=p_event and workplace_id=p_workplace and not enabled))
  or p_station not in('bar','merch') then return;end if;
 if (p_station='bar' and exists(select 1 from upt_private.paper_register_bar_tiles where event_id=p_event and workplace_id=p_workplace and archived_at is null))
 or (p_station='merch' and exists(select 1 from upt_private.own_register_merch_tiles where event_id=p_event and workplace_id=p_workplace and archived_at is null)) then
  update upt_private.event_register_layout_selections set state='conflict'
  where event_id=p_event and workplace_id=p_workplace and station=p_station;
  return;
 end if;
 if not exists(select 1 from upt_private.event_register_layout_tiles where event_id=p_event and workplace_id=p_workplace and station=p_station)
  or exists(select 1 from upt_private.event_register_layout_stock(p_event,p_workplace,p_station) where match_state<>'matched') then return;end if;
 if p_station='bar' then
  insert into upt_private.paper_register_bar_tiles(event_id,workplace_id,inventory_item_id,menu,label,description,color,voucher_price,display_order,admin_photo)
  select p_event,p_workplace,m.stock_id,t.menu,t.label,t.description,t.color,t.price,t.display_order,t.photo
   from upt_private.event_register_layout_tiles t join upt_private.event_register_layout_stock(p_event,p_workplace,p_station) m on t.id=m.tile_id
   where t.event_id=p_event and t.workplace_id=p_workplace and t.station=p_station;
 else
  insert into upt_private.own_register_merch_tiles(event_id,workplace_id,inventory_item_id,menu,label,description,color,price_cents,display_order,admin_photo)
  select p_event,p_workplace,m.stock_id,t.menu,t.label,t.description,t.color,t.price,t.display_order,t.photo
   from upt_private.event_register_layout_tiles t join upt_private.event_register_layout_stock(p_event,p_workplace,p_station) m on t.id=m.tile_id
   where t.event_id=p_event and t.workplace_id=p_workplace and t.station=p_station;
 end if;
 update upt_private.event_register_layout_selections set state='copied',copied_at=clock_timestamp()
  where event_id=p_event and workplace_id=p_workplace and station=p_station;
end
$register$;
revoke all on function upt_private.reconcile_event_register_layout(uuid,uuid,text) from public,anon,authenticated;

create or replace function public.upt_register_layout_event_status(p_event uuid,p_workplace uuid,p_station text)
returns jsonb language plpgsql stable security definer set search_path='pg_catalog'
as $register$
declare selection upt_private.event_register_layout_selections%rowtype;
begin
 perform upt_private.own_register_assert_admin_event(p_event);
 if not exists(select 1 from public.workplaces w where w.id=p_workplace and w.event_id=p_event and w.is_active)
  or p_station is null or p_station not in('bar','merch') then
  raise exception 'own_register_bad_workplace' using errcode='22023';
 end if;
 select * into selection from upt_private.event_register_layout_selections s
  where s.event_id=p_event and s.workplace_id=p_workplace and s.station=p_station;
 if not found then return null;end if;
 return jsonb_build_object('id',selection.layout_id,'name',selection.layout_name,'state',selection.state,
  'pending',coalesce((select jsonb_agg(jsonb_build_object('name',t.label,'stockName',coalesce(t.stock_name,t.label),'state',m.match_state) order by t.display_order)
    from upt_private.event_register_layout_tiles t join upt_private.event_register_layout_stock(p_event,p_workplace,p_station) m on m.tile_id=t.id
    where t.event_id=p_event and t.workplace_id=p_workplace and t.station=p_station and m.match_state<>'matched' and selection.state='pending'),'[]'::jsonb));
end
$register$;

create or replace function public.upt_register_layout_event_assign(p_event uuid,p_workplace uuid,p_station text,p_layout uuid)
returns jsonb language plpgsql security definer set search_path='pg_catalog'
as $register$
declare layout upt_private.saved_register_layouts%rowtype; existing text;
begin
 perform upt_private.own_register_lock_catalogue(p_event,p_workplace,p_station);
 if (p_station='bar' and not exists(select 1 from upt_private.paper_register_bars where event_id=p_event and workplace_id=p_workplace and not enabled))
    or (p_station='merch' and not exists(select 1 from upt_private.own_register_merch_desks where event_id=p_event and workplace_id=p_workplace and not enabled))
    or not exists(select 1 from public.events where id=p_event and end_at>clock_timestamp() and status not in('closed','archived','completed','cancelled'))
 then raise exception 'own_register_disabled' using errcode='22023';end if;
 if (p_station='bar' and exists(select 1 from upt_private.paper_register_bar_tiles where event_id=p_event and workplace_id=p_workplace and archived_at is null))
    or (p_station='merch' and exists(select 1 from upt_private.own_register_merch_tiles where event_id=p_event and workplace_id=p_workplace and archived_at is null))
 then raise exception 'own_register_template_target_not_empty' using errcode='22023';end if;
 select * into layout from upt_private.saved_register_layouts where id=p_layout and station=p_station for share;
 if not found or not exists(select 1 from upt_private.saved_register_layout_tiles where layout_id=p_layout)
 then raise exception 'own_register_template_missing' using errcode='22023';end if;
 select state into existing from upt_private.event_register_layout_selections where event_id=p_event and workplace_id=p_workplace and station=p_station;
 if existing='copied' then raise exception 'own_register_template_target_not_empty' using errcode='22023';end if;
 insert into upt_private.event_register_layout_selections(event_id,workplace_id,station,layout_id,revision,layout_name,selected_by)
 values(p_event,p_workplace,p_station,layout.id,layout.revision,layout.name,auth.uid())
 on conflict(event_id,workplace_id,station) do update set layout_id=excluded.layout_id,revision=excluded.revision,layout_name=excluded.layout_name,
  selected_by=excluded.selected_by,state='pending',copied_at=null;
 delete from upt_private.event_register_layout_tiles where event_id=p_event and workplace_id=p_workplace and station=p_station;
 insert into upt_private.event_register_layout_tiles(event_id,workplace_id,station,id,menu,label,stock_name,description,color,price,display_order,catalog_item_id,photo)
 select p_event,p_workplace,p_station,t.id,t.menu,t.label,t.stock_name,t.description,t.color,t.price,t.display_order,t.catalog_item_id,t.photo
  from upt_private.saved_register_layout_tiles t where t.layout_id=layout.id;
 perform upt_private.reconcile_event_register_layout(p_event,p_workplace,p_station);
 return public.upt_register_layout_event_status(p_event,p_workplace,p_station);
end
$register$;
revoke all on function public.upt_register_layout_event_status(uuid,uuid,text),public.upt_register_layout_event_assign(uuid,uuid,text,uuid)
 from public,anon,authenticated;
grant execute on function public.upt_register_layout_event_status(uuid,uuid,text),public.upt_register_layout_event_assign(uuid,uuid,text,uuid)
 to authenticated;

-- Explicit recovery for a transient failure or concurrently committed stock
-- update. Rechecks an already authorised selection; it cannot select a layout.
create or replace function public.upt_register_layout_event_recheck(p_event uuid,p_workplace uuid,p_station text)
returns jsonb language plpgsql security definer set search_path='pg_catalog'
as $register$
begin
 perform upt_private.own_register_assert_admin_event(p_event);
 if not exists(select 1 from public.workplaces w where w.id=p_workplace and w.event_id=p_event and w.is_active)
  or p_station is null or p_station not in('bar','merch') then
  raise exception 'own_register_bad_workplace' using errcode='22023';
 end if;
 if exists(select from upt_private.event_register_layout_selections
   where event_id=p_event and workplace_id=p_workplace and station=p_station and state='pending') then
  perform upt_private.reconcile_event_register_layout(p_event,p_workplace,p_station);
 end if;
 return public.upt_register_layout_event_status(p_event,p_workplace,p_station);
end
$register$;
revoke all on function public.upt_register_layout_event_recheck(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.upt_register_layout_event_recheck(uuid,uuid,text) to authenticated;

create or replace function upt_private.on_event_register_stock_match()
returns trigger language plpgsql security definer set search_path='pg_catalog'
as $register$
declare sel record; new_event uuid; new_workplace uuid; old_event uuid; old_workplace uuid;
begin
 if tg_op<>'DELETE' then new_event:=new.event_id;new_workplace:=new.workplace_id;end if;
 if tg_op<>'INSERT' then old_event:=old.event_id;old_workplace:=old.workplace_id;end if;
 if tg_op='UPDATE' and new_event is not distinct from old_event and new_workplace is not distinct from old_workplace
    and new.name is not distinct from old.name and new.catalog_item_id is not distinct from old.catalog_item_id
    and new.is_active is not distinct from old.is_active then return null;end if;
 for sel in select s.event_id,s.workplace_id,s.station from upt_private.event_register_layout_selections s
  where s.state='pending' and ((s.event_id=new_event and s.workplace_id=new_workplace)
    or (s.event_id=old_event and s.workplace_id=old_workplace)) order by s.event_id,s.workplace_id,s.station
 loop
  -- A catalogue failure must never roll back the inventory operation.
  begin
   perform upt_private.reconcile_event_register_layout(sel.event_id,sel.workplace_id,sel.station);
  exception when others then
   raise warning 'Event register layout remains pending (%).',sqlstate;
  end;
 end loop;
 return null;
end
$register$;
revoke all on function upt_private.on_event_register_stock_match() from public,anon,authenticated;
create trigger upt_event_register_stock_match
 after insert or delete or update of event_id,workplace_id,name,catalog_item_id,is_active on public.inventory_items
 for each row execute function upt_private.on_event_register_stock_match();
