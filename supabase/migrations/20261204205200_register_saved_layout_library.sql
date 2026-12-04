-- Saved register layouts are independent of inventory and of events. No checkout.
create table upt_private.saved_register_layouts(
 id uuid primary key default gen_random_uuid(),
 station text not null check(station in('bar','merch')),
 name text not null check(length(btrim(name)) between 1 and 80),
 revision integer not null default 1 check(revision>=1),
 is_default boolean not null default false,
 updated_by uuid not null,
 updated_at timestamptz not null default clock_timestamp()
);
create unique index saved_register_layout_names on upt_private.saved_register_layouts(station,lower(btrim(name)));
create unique index saved_register_layout_default on upt_private.saved_register_layouts(station) where is_default;
create table upt_private.saved_register_layout_tiles(
 layout_id uuid not null references upt_private.saved_register_layouts(id) on delete cascade,
 id uuid not null,
 menu text not null,
 label text not null check(length(btrim(label)) between 1 and 80),
 stock_name text check(length(btrim(stock_name)) between 1 and 120),
 description text not null default '' check(length(description)<=200),
 color text check(color~'^#[a-f0-9]{6}$'),
 price integer not null check(price between 1 and 9999999),
 display_order integer not null check(display_order>=0),
 catalog_item_id uuid,
 photo bytea check(octet_length(photo) between 5 and 65536),
 primary key(layout_id,id)
);
alter table upt_private.saved_register_layouts enable row level security;
alter table upt_private.saved_register_layout_tiles enable row level security;
revoke all on upt_private.saved_register_layouts,upt_private.saved_register_layout_tiles from public,anon,authenticated;

-- The existing default is copied, never replaced or removed.
with created as (
 insert into upt_private.saved_register_layouts(station,name,is_default,updated_by,updated_at)
 select station,'Standaard',true,updated_by,updated_at
 from upt_private.own_register_templates returning id,station
)
insert into upt_private.saved_register_layout_tiles(layout_id,id,menu,label,stock_name,description,color,price,display_order,catalog_item_id,photo)
select n.id,(entry.val->>'catalogItemId')::uuid,entry.val->>'menu',entry.val->>'label',null,
 coalesce(entry.val->>'description',''),entry.val->>'color',(entry.val->>'price')::integer,(entry.seq-1)::integer,
 (entry.val->>'catalogItemId')::uuid,photo.photo
from created n join upt_private.own_register_templates t using(station)
cross join lateral jsonb_array_elements(t.entries) with ordinality entry(val,seq)
left join upt_private.own_register_template_photos photo on photo.station=n.station and photo.catalog_item_id=(entry.val->>'catalogItemId')::uuid;

create or replace function upt_private.register_stock_key(input text)
returns text language sql immutable strict set search_path=''
as $register$ select lower(btrim(regexp_replace(input,'[[:space:]]+',' ','g'))) $register$;
revoke all on function upt_private.register_stock_key(text) from public,anon,authenticated;

create or replace function public.upt_register_layout_library_list(p_station text)
returns jsonb language plpgsql stable security definer set search_path='pg_catalog'
as $register$
begin
 perform upt_private.own_register_assert_template_access(p_station);
 return coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'name',l.name,'revision',l.revision,'isDefault',l.is_default)
    order by l.is_default desc,lower(l.name),l.id) from upt_private.saved_register_layouts l where l.station=p_station),'[]'::jsonb);
end
$register$;

create or replace function public.upt_register_layout_library_load(p_layout uuid)
returns jsonb language plpgsql stable security definer set search_path='pg_catalog'
as $register$
declare layout upt_private.saved_register_layouts%rowtype;
begin
 -- Do not reveal whether the requested layout exists to unentitled callers.
 perform upt_private.own_register_assert_template_access('bar');
 select * into layout from upt_private.saved_register_layouts where id=p_layout;
 if not found then return null;end if;
 return jsonb_build_object('id',layout.id,'name',layout.name,'station',layout.station,'revision',layout.revision,'isDefault',layout.is_default,
  'tiles',coalesce((
   select jsonb_agg(jsonb_build_object('id',tile.id,'name',tile.label,'stockName',tile.stock_name,'description',tile.description,
    'color',tile.color,'price',tile.price,'menu',tile.menu,'hasPhoto',tile.photo is not null,
    'matchState',case hits.count when 0 then 'pending' when 1 then 'matched' else 'ambiguous' end)
    order by tile.display_order,tile.id)
   from upt_private.saved_register_layout_tiles tile
   cross join lateral (select count(*)::int as count from (
    select i.id from public.workplace_catalog_items i join public.workplace_catalog w on w.id=i.catalog_workplace_id
    where i.is_active and w.is_active and (case when tile.catalog_item_id is not null then i.id=tile.catalog_item_id else
      upt_private.register_stock_key(i.name)=upt_private.register_stock_key(coalesce(tile.stock_name,tile.label)) end)
    limit 2
   ) evidence) hits where tile.layout_id=p_layout
  ),'[]'::jsonb));
end
$register$;

create or replace function public.upt_register_layout_library_photos(p_layout uuid,p_items uuid[])
returns jsonb language plpgsql stable security definer set search_path='pg_catalog'
as $register$
begin
 perform upt_private.own_register_assert_template_access('bar');
 if cardinality(p_items) is null or cardinality(p_items) not between 1 and 16 or array_ndims(p_items)<>1 then
  raise exception 'own_register_bad_photo_selection' using errcode='22023';
 end if;
 return coalesce((select jsonb_object_agg(id,replace(encode(photo,'base64'),chr(10),''))
  from upt_private.saved_register_layout_tiles where layout_id=p_layout and id=any(p_items) and photo is not null),'{}'::jsonb);
end
$register$;

create or replace function public.upt_register_layout_library_save(
 p_station text,p_layout uuid,p_name text,p_revision integer,p_tiles jsonb
)
returns jsonb language plpgsql security definer set search_path='pg_catalog'
as $register$
declare layout upt_private.saved_register_layouts%rowtype; entry jsonb; tile_id uuid;
 keys uuid[]:='{}'; sequence integer:=0; label_text text; stock_text text; menu_text text;
 detail text; color_text text; amount integer; photo_string text; decoded bytea;
begin
 perform upt_private.own_register_assert_template_access(p_station);
 if length(btrim(coalesce(p_name,''))) not between 1 and 80
  or jsonb_typeof(p_tiles) is distinct from 'array' or octet_length(p_tiles::text)>2097152
  or jsonb_array_length(p_tiles)>150 then
  raise exception 'own_register_bad_layout' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('saved-register-layout:'||p_station,0));
 if p_layout is null then
  if p_revision is not null then raise exception 'own_register_template_conflict' using errcode='40001'; end if;
  if (select count(*) from upt_private.saved_register_layouts where station=p_station)>=50 then
   raise exception 'own_register_too_many_layouts' using errcode='22023';
  end if;
  insert into upt_private.saved_register_layouts(station,name,updated_by) values(p_station,btrim(p_name),auth.uid()) returning * into layout;
 else
  select * into layout from upt_private.saved_register_layouts where id=p_layout and station=p_station for update;
  if not found or p_revision is distinct from layout.revision then
   raise exception 'own_register_template_conflict' using errcode='40001';
  end if;
  update upt_private.saved_register_layouts
   set name=btrim(p_name),revision=revision+1,updated_by=auth.uid(),updated_at=clock_timestamp()
   where id=layout.id returning * into layout;
 end if;
 for entry in select value from jsonb_array_elements(p_tiles) loop
  if jsonb_typeof(entry) is distinct from 'object' or
    entry->>'id' is null or entry->>'id' !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
    or jsonb_typeof(entry->'price') is distinct from 'number' or entry->>'price' !~ '^[0-9]{1,7}$' then
   raise exception 'own_register_bad_tile' using errcode='22023';
  end if;
  tile_id:=(entry->>'id')::uuid;
  label_text:=btrim(coalesce(entry->>'name',''));
  stock_text:=nullif(btrim(coalesce(entry->>'stockName','')),'');
  menu_text:=entry->>'menu';
  amount:=(entry->>'price')::integer;
  detail:=coalesce(entry->>'description','');
  color_text:=entry->>'color';
  photo_string:=entry->>'photo';
  decoded:=null;
  if tile_id=any(keys) or length(label_text) not between 1 and 80 or length(stock_text)>120 or length(detail)>200
   or (color_text is not null and color_text !~ '^#[a-f0-9]{6}$') or menu_text is null
   or (p_station='bar' and (menu_text not in('softs','strongs','food') or amount not between 1 and 9999))
   or (p_station='merch' and (menu_text not in('t-shirts','hoodies','accessories') or amount not between 1 and 9999999)) then
   raise exception 'own_register_bad_tile' using errcode='22023';
  end if;
  if photo_string is not null then
   if length(photo_string) not between 8 and 87384 or photo_string !~ '^[A-Za-z0-9+/]+={0,2}$' then
    raise exception 'own_register_bad_photo' using errcode='22023';
   end if;
   decoded:=decode(photo_string,'base64');
   if octet_length(decoded) not between 5 and 65536 or substring(decoded from 1 for 3)<>decode('ffd8ff','hex')
     or substring(decoded from octet_length(decoded)-1 for 2)<>decode('ffd9','hex') then
    raise exception 'own_register_bad_photo' using errcode='22023';
   end if;
  end if;
  insert into upt_private.saved_register_layout_tiles as saved
    (layout_id,id,menu,label,stock_name,description,color,price,display_order,photo)
  values(layout.id,tile_id,menu_text,label_text,stock_text,detail,color_text,amount,sequence,decoded)
  on conflict(layout_id,id) do update set menu=excluded.menu,label=excluded.label,stock_name=excluded.stock_name,
    description=excluded.description,color=excluded.color,price=excluded.price,display_order=excluded.display_order,
    photo=coalesce(excluded.photo,saved.photo),
    catalog_item_id=case when saved.stock_name is distinct from excluded.stock_name then null else saved.catalog_item_id end;
  keys:=array_append(keys,tile_id);
  sequence:=sequence+1;
 end loop;
 -- Only authorized Head/Maker Admin may remove persisted tiles. Others can add,
 -- edit and arrange; stale revisions cannot accidentally remove a colleague's work.
 if exists(select 1 from upt_private.saved_register_layout_tiles where layout_id=layout.id and not(id=any(keys)))
   and public.upt_is_admin() is not true then raise exception 'own_register_not_authorized' using errcode='42501';end if;
 delete from upt_private.saved_register_layout_tiles where layout_id=layout.id and not(id=any(keys));
 return jsonb_build_object('id',layout.id,'name',layout.name,'revision',layout.revision,'isDefault',layout.is_default);
end
$register$;

create or replace function public.upt_register_layout_library_pick_default(p_station text,p_layout uuid)
returns void language plpgsql security definer set search_path='pg_catalog'
as $register$
begin
 perform upt_private.own_register_assert_template_access(p_station);
 perform pg_advisory_xact_lock(hashtextextended('saved-register-layout:'||p_station,0));
 perform 1 from upt_private.saved_register_layouts where id=p_layout and station=p_station for update;
 if not found then raise exception 'own_register_bad_layout' using errcode='22023';end if;
 update upt_private.saved_register_layouts set is_default=false where station=p_station and is_default and id<>p_layout;
 update upt_private.saved_register_layouts set is_default=true where id=p_layout and not is_default;
end
$register$;

revoke all on function public.upt_register_layout_library_list(text),public.upt_register_layout_library_load(uuid),
 public.upt_register_layout_library_photos(uuid,uuid[]),public.upt_register_layout_library_save(text,uuid,text,integer,jsonb),
 public.upt_register_layout_library_pick_default(text,uuid) from public,anon,authenticated;
grant execute on function public.upt_register_layout_library_list(text),public.upt_register_layout_library_load(uuid),
 public.upt_register_layout_library_photos(uuid,uuid[]),public.upt_register_layout_library_save(text,uuid,text,integer,jsonb),
 public.upt_register_layout_library_pick_default(text,uuid) to authenticated;
