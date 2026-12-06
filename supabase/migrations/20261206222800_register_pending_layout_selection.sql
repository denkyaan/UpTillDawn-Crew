-- Compare the exact frozen selection before cancelling or replacing it.
-- The catalogue lock is shared with the automatic stock projection.
alter table upt_private.event_register_layout_selections
 add column generation uuid not null default gen_random_uuid();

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
 return jsonb_build_object('id',selection.layout_id,'generation',selection.generation,'name',selection.layout_name,'state',selection.state,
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
 -- An ordinary apply cannot replace somebody else's newer waiting choice.
 if existing='pending' then raise exception 'own_register_layout_changed' using errcode='40001';end if;
 insert into upt_private.event_register_layout_selections(event_id,workplace_id,station,layout_id,revision,layout_name,selected_by)
 values(p_event,p_workplace,p_station,layout.id,layout.revision,layout.name,auth.uid())
 on conflict(event_id,workplace_id,station) do update set layout_id=excluded.layout_id,revision=excluded.revision,layout_name=excluded.layout_name,
  selected_by=excluded.selected_by,state='pending',copied_at=null,generation=excluded.generation;
 delete from upt_private.event_register_layout_tiles where event_id=p_event and workplace_id=p_workplace and station=p_station;
 insert into upt_private.event_register_layout_tiles(event_id,workplace_id,station,id,menu,label,stock_name,description,color,price,display_order,catalog_item_id,photo)
 select p_event,p_workplace,p_station,t.id,t.menu,t.label,t.stock_name,t.description,t.color,t.price,t.display_order,t.catalog_item_id,t.photo
  from upt_private.saved_register_layout_tiles t where t.layout_id=layout.id;
 perform upt_private.reconcile_event_register_layout(p_event,p_workplace,p_station);
 return public.upt_register_layout_event_status(p_event,p_workplace,p_station);
end
$register$;
create function public.upt_register_layout_event_change_pending(
 p_event uuid,p_workplace uuid,p_station text,p_generation uuid,p_layout uuid)
returns jsonb language plpgsql security definer set search_path='pg_catalog'
as $register$
declare locked upt_private.event_register_layout_selections%rowtype;
begin
 if auth.uid() is null then raise exception 'own_register_unauthenticated' using errcode='42501';end if;
 perform upt_private.own_register_lock_catalogue(p_event,p_workplace,p_station);
 if not exists(select 1 from public.events where id=p_event and end_at>clock_timestamp()
    and status not in('closed','archived','completed','cancelled'))
  or (p_station='bar' and not exists(select 1 from upt_private.paper_register_bars where event_id=p_event and workplace_id=p_workplace and not enabled))
  or (p_station='merch' and not exists(select 1 from upt_private.own_register_merch_desks where event_id=p_event and workplace_id=p_workplace and not enabled))
 then raise exception 'own_register_disabled' using errcode='22023';end if;

 select * into locked from upt_private.event_register_layout_selections
 where event_id=p_event and workplace_id=p_workplace and station=p_station for update;
 if not found or locked.state<>'pending' or p_generation is null or locked.generation<>p_generation then
  raise exception 'own_register_layout_changed' using errcode='40001';
 end if;

 -- Only the frozen staging rows cascade; the library, stock, and live tiles are untouched.
 -- An invalid replacement rolls back the cancellation in the same transaction.
 delete from upt_private.event_register_layout_selections
 where event_id=p_event and workplace_id=p_workplace and station=p_station and generation=p_generation;
 if p_layout is null then return null;end if;
 return public.upt_register_layout_event_assign(p_event,p_workplace,p_station,p_layout);
end
$register$;
revoke all on function public.upt_register_layout_event_change_pending(uuid,uuid,text,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.upt_register_layout_event_change_pending(uuid,uuid,text,uuid,uuid) to authenticated;
