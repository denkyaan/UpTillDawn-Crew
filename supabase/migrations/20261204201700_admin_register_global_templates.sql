-- A shared standard layout is independent of every event and stock quantity.
-- Use the existing template rows so the existing per-event menu applies the
-- exact same standard. Photos are private bounded thumbnails, keyed by product.
create table upt_private.own_register_template_photos(
 station text not null references upt_private.own_register_templates(station) on delete cascade,
 catalog_item_id uuid not null,
 photo bytea not null check(octet_length(photo) between 5 and 65536),
 primary key(station,catalog_item_id)
);
alter table upt_private.own_register_template_photos enable row level security;
revoke all on upt_private.own_register_template_photos from public,anon,authenticated;

create or replace function upt_private.own_register_assert_template_access(p_station text)
returns void language plpgsql stable security definer set search_path=pg_catalog,public,upt_private
as $register$
begin
 if auth.uid() is null or public.upt_is_approved() is not true or public.upt_can_manage_administration() is not true then
  raise exception 'own_register_not_authorized' using errcode='42501';
 end if;
 if p_station is null or p_station not in('bar','merch') then
  raise exception 'own_register_bad_configuration' using errcode='22023';
 end if;
end
$register$;
revoke all on function upt_private.own_register_assert_template_access(text) from public,anon,authenticated;

create or replace function public.upt_own_register_template_snapshot(p_station text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,upt_private
as $register$
declare saved jsonb; revision text;
begin
 perform upt_private.own_register_assert_template_access(p_station);
 select entries,updated_at::text into saved,revision from upt_private.own_register_templates where station=p_station;
 return jsonb_build_object('revision',revision,'canArchive',public.upt_is_admin() is true,
  'stockLimited',exists(select 1 from public.workplace_catalog_items i
   join public.workplace_catalog w on w.id=i.catalog_workplace_id where i.is_active and w.is_active offset 1000 limit 1),
  'stock',coalesce((
   select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'catalogItemId',p.id) order by p.name,p.id)
   from (
    select i.id,w.name||' · '||i.name as name
    from public.workplace_catalog_items i join public.workplace_catalog w on w.id=i.catalog_workplace_id
    where i.is_active and w.is_active order by w.name,i.name,i.id limit 1000
   ) p
  ),'[]'::jsonb),
  'tiles',coalesce((
   select jsonb_agg(x.entry||jsonb_build_object('hasPhoto',p.photo is not null) order by x.seq)
   from jsonb_array_elements(saved) with ordinality x(entry,seq)
   left join upt_private.own_register_template_photos p on p.station=p_station and p.catalog_item_id=(x.entry->>'catalogItemId')::uuid
  ),'[]'::jsonb)
 );
end
$register$;
revoke all on function public.upt_own_register_template_snapshot(text) from public,anon,authenticated;
grant execute on function public.upt_own_register_template_snapshot(text) to authenticated;

create or replace function public.upt_own_register_template_photos(p_station text,p_items uuid[])
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,upt_private
as $register$
begin
 perform upt_private.own_register_assert_template_access(p_station);
 if cardinality(p_items) is null or cardinality(p_items) not between 1 and 16 or array_ndims(p_items)<>1 then
  raise exception 'own_register_bad_photo_selection' using errcode='22023';
 end if;
 return coalesce((select jsonb_object_agg(catalog_item_id,replace(encode(photo,'base64'),chr(10),''))
  from upt_private.own_register_template_photos where station=p_station and catalog_item_id=any(p_items)),'{}'::jsonb);
end
$register$;
revoke all on function public.upt_own_register_template_photos(text,uuid[]) from public,anon,authenticated;
grant execute on function public.upt_own_register_template_photos(text,uuid[]) to authenticated;

create or replace function public.upt_own_register_template_edit(p_station text,p_revision text,p_action text,p_change jsonb)
returns void language plpgsql security definer set search_path=pg_catalog,public,upt_private
as $register$
declare items jsonb; old_revision text; old_id uuid; new_id uuid; menu text; label text; description text; color text;
 price integer; image_text text; image bytea; entry jsonb; proposed uuid[]; actual uuid[];
begin
 perform upt_private.own_register_assert_template_access(p_station);
 if p_action='remove' and public.upt_is_admin() is not true then
  raise exception 'own_register_not_authorized' using errcode='42501';
 end if;
 if p_action is null or p_action not in('save','remove','reorder') or jsonb_typeof(p_change) is distinct from 'object'
    or octet_length(p_change::text)>92000 then
  raise exception 'own_register_bad_tile' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('own-register-template:'||p_station,0));
 select entries,updated_at::text into items,old_revision from upt_private.own_register_templates where station=p_station for update;
 if old_revision is distinct from p_revision then
  raise exception 'own_register_template_conflict' using errcode='40001';
 end if;
 items:=coalesce(items,'[]'::jsonb);
 if p_action in('save','remove') then
  old_id:=(p_change->>'id')::uuid;
  if (p_action='remove' and old_id is null) or (old_id is not null and not exists(
   select 1 from jsonb_array_elements(items) i where i->>'catalogItemId'=old_id::text
  )) then raise exception 'own_register_bad_tile' using errcode='22023'; end if;
 end if;
 if p_action='save' then
  new_id:=(p_change->>'catalogItemId')::uuid;
  menu:=p_change->>'menu'; label:=btrim(p_change->>'label');
  description:=coalesce(p_change->>'description','');color:=p_change->>'color';
  price:=(p_change->>'price')::integer;image_text:=p_change->>'photo';
  if not exists(
   select 1 from public.workplace_catalog_items i join public.workplace_catalog w on w.id=i.catalog_workplace_id
   where i.id=new_id and i.is_active and w.is_active
  ) or (old_id is distinct from new_id and exists(
   select 1 from jsonb_array_elements(items) i where i->>'catalogItemId'=new_id::text
  )) then raise exception 'own_register_template_stock_scope' using errcode='22023'; end if;
  if label is null or char_length(label) not between 1 and 80 or char_length(description)>200
   or (color is not null and color !~ '^#[a-f0-9]{6}$') or price is null or menu is null
   or (p_station='bar' and (menu not in('softs','strongs','food') or price not between 1 and 9999))
   or (p_station='merch' and (menu not in('t-shirts','hoodies','accessories') or price not between 1 and 9999999))
  then raise exception 'own_register_bad_tile' using errcode='22023'; end if;
  if image_text is not null then
   if length(image_text) not between 8 and 87384 or image_text !~ '^[A-Za-z0-9+/]+={0,2}$' then
    raise exception 'own_register_bad_photo' using errcode='22023';
   end if;
   image:=decode(image_text,'base64');
   if octet_length(image) not between 5 and 65536 or substring(image from 1 for 3)<>decode('ffd8ff','hex')
     or substring(image from octet_length(image)-1 for 2)<>decode('ffd9','hex') then
    raise exception 'own_register_bad_photo' using errcode='22023';
   end if;
  elsif old_id is not null and old_id<>new_id then
   select photo into image from upt_private.own_register_template_photos where station=p_station and catalog_item_id=old_id;
  end if;
  entry:=jsonb_build_object('catalogItemId',new_id,'menu',menu,'label',label,'description',description,'color',color,'price',price);
  if old_id is null then items:=items||jsonb_build_array(entry);
  else
   select jsonb_agg(case when x.item->>'catalogItemId'=old_id::text then entry else x.item end order by x.seq)
   into items from jsonb_array_elements(items) with ordinality x(item,seq);
  end if;
  if jsonb_array_length(items)>150 then raise exception 'own_register_bad_tile' using errcode='22023'; end if;
 elsif p_action='remove' then
  select coalesce(jsonb_agg(x.item order by x.seq),'[]'::jsonb) into items
  from jsonb_array_elements(items) with ordinality x(item,seq) where x.item->>'catalogItemId'<>old_id::text;
 else
  menu:=p_change->>'menu';
  if jsonb_typeof(p_change->'ids') is distinct from 'array' or jsonb_array_length(p_change->'ids') not between 1 and 150 then
   raise exception 'own_register_bad_order' using errcode='22023';
  end if;
  select array_agg(value::uuid order by seq) into proposed from jsonb_array_elements_text(p_change->'ids') with ordinality x(value,seq);
  select array_agg((i->>'catalogItemId')::uuid order by (i->>'catalogItemId')::uuid) into actual
  from jsonb_array_elements(items) i where i->>'menu'=menu;
  if actual is distinct from (select array_agg(id order by id) from unnest(proposed) id) then
   raise exception 'own_register_bad_order' using errcode='22023';
  end if;
  with positions as (
   select x.item,x.seq,case when x.item->>'menu'=menu then row_number() over(partition by x.item->>'menu' order by x.seq) end as within_menu
   from jsonb_array_elements(items) with ordinality x(item,seq)
  )
  select jsonb_agg(coalesce(ordered.item,original.item) order by original.seq) into items
  from positions original left join positions ordered on original.within_menu is not null
   and ordered.item->>'catalogItemId'=proposed[original.within_menu::integer]::text;
 end if;
 if jsonb_array_length(items)=0 then delete from upt_private.own_register_templates where station=p_station;
 else
  insert into upt_private.own_register_templates(station,entries,updated_by,updated_at) values(p_station,items,auth.uid(),clock_timestamp())
  on conflict(station) do update set entries=excluded.entries,updated_by=excluded.updated_by,updated_at=excluded.updated_at;
 end if;
 if old_id is not null and (p_action='remove' or old_id is distinct from new_id) then
  delete from upt_private.own_register_template_photos where station=p_station and catalog_item_id=old_id;
 end if;
 if image is not null then
  insert into upt_private.own_register_template_photos(station,catalog_item_id,photo) values(p_station,new_id,image)
  on conflict(station,catalog_item_id) do update set photo=excluded.photo;
 end if;
end
$register$;
revoke all on function public.upt_own_register_template_edit(text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.upt_own_register_template_edit(text,text,text,jsonb) to authenticated;

-- Keep the existing event save/apply entry points and add private photo copy.
create or replace function public.upt_own_register_save_template(p_event uuid,p_workplace uuid,p_station text)
returns integer language plpgsql security definer set search_path = pg_catalog, public, upt_private
as $register$
declare saved jsonb; total integer; stock_keys integer;
begin
 if auth.uid() is null or public.upt_is_approved() is not true then raise exception 'own_register_not_authorized' using errcode='42501'; end if;
 perform upt_private.own_register_lock_catalogue(p_event,p_workplace,p_station);
 perform pg_advisory_xact_lock(hashtextextended('own-register-template:'||p_station,0));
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
 on conflict(station) do update set entries=excluded.entries,updated_by=excluded.updated_by,updated_at=clock_timestamp();
 delete from upt_private.own_register_template_photos where station=p_station;
 insert into upt_private.own_register_template_photos(station,catalog_item_id,photo)
 select p_station,i.catalog_item_id,t.admin_photo from (
  select inventory_item_id,admin_photo from upt_private.paper_register_bar_tiles
  where p_station='bar' and event_id=p_event and workplace_id=p_workplace and archived_at is null
  union all
  select inventory_item_id,admin_photo from upt_private.own_register_merch_tiles
  where p_station='merch' and event_id=p_event and workplace_id=p_workplace and archived_at is null
 ) t join public.inventory_items i on i.id=t.inventory_item_id
 where t.admin_photo is not null;
 return total;
end
$register$;
revoke all on function public.upt_own_register_save_template(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.upt_own_register_save_template(uuid,uuid,text) to authenticated;

create or replace function public.upt_own_register_apply_template(p_event uuid,p_workplace uuid,p_station text)
returns integer language plpgsql security definer set search_path = pg_catalog, public, upt_private
as $register$
declare saved jsonb; entry jsonb; target_ids uuid[]; new_tile uuid;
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
  new_tile:=public.upt_own_register_save_tile(p_event,p_workplace,p_station,null,target_ids[1],
   entry->>'menu',entry->>'label',entry->>'description',entry->>'color',(entry->>'price')::integer);
  if p_station='bar' then
   update upt_private.paper_register_bar_tiles tile set admin_photo=p.photo
   from upt_private.own_register_template_photos p where p.station=p_station
    and p.catalog_item_id=(entry->>'catalogItemId')::uuid and tile.id=new_tile;
  else
   update upt_private.own_register_merch_tiles tile set admin_photo=p.photo
   from upt_private.own_register_template_photos p where p.station=p_station
    and p.catalog_item_id=(entry->>'catalogItemId')::uuid and tile.id=new_tile;
  end if;
 end loop;
 return jsonb_array_length(saved);
end
$register$;
revoke all on function public.upt_own_register_apply_template(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.upt_own_register_apply_template(uuid,uuid,text) to authenticated;

