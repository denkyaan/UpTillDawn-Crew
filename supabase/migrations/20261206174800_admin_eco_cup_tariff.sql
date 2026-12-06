-- Optional Beker configuration only. No default price, settlement or till activation.
alter table upt_private.paper_token_tariffs add column eco_cup_cents integer;
alter table upt_private.paper_token_tariffs add constraint paper_token_eco_cup_exact
 check (eco_cup_cents is null or (eco_cup_cents between 1 and 100000
   and (2::bigint*eco_cup_cents)%voucher_cents=0 and (allow_half or eco_cup_cents%voucher_cents=0)));

create or replace function public.upt_admin_paper_token_tariff_get(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog
as $paper$
begin
 perform upt_private.own_register_assert_admin_event(p_event);
 return (select jsonb_build_object('settings',case when t.event_id is null or g.mode='eventpay' then null
  else jsonb_build_object('voucherCents',t.voucher_cents,'vouchersPerStrip',t.vouchers_per_strip,'allowHalf',t.allow_half,'minimumCents',t.minimum_cents,'amounts',t.tile_amounts) ||
   case when t.eco_cup_cents is null then '{}'::jsonb else jsonb_build_object('ecoCupCents',t.eco_cup_cents) end end,
  'revision',coalesce(t.revision,0), 'locked',e.start_at<=statement_timestamp()
   or e.status not in('draft','planning','published','setup') or coalesce(g.paper_issued,0)<>0 or coalesce(g.mode='eventpay',false),
  'reason',case when g.mode='eventpay' then 'eventpay' else null end)
 from public.events e left join upt_private.paper_token_tariffs t on t.event_id=e.id
 left join upt_private.paper_register_events g on g.event_id=e.id
 where e.id=p_event);
end
$paper$;

create function upt_private.save_paper_token_tariff(p_event uuid,p_voucher integer,p_strip integer,p_half boolean,p_minimum integer,p_tiles integer[],p_revision integer,p_cup_cents integer,p_keep_cup boolean)
returns jsonb language plpgsql security definer set search_path=pg_catalog
as $paper$
declare
 g upt_private.paper_register_events%rowtype;
 existing_rev integer;
 existing_cup integer;
 next_cup integer;
begin
 perform upt_private.own_register_assert_admin_event(p_event);
 if p_voucher is null or p_voucher not between 1 and 500000 or p_half is null or p_strip is null or p_strip not between 1 and 1000 or p_minimum is null or p_minimum not between 1 and 500000
  or array_ndims(p_tiles) is distinct from 1 or cardinality(p_tiles) not between 1 and 12
  or (select count(distinct n) from unnest(p_tiles) as a(n) where n between 1 and 500000)<>cardinality(p_tiles)
  or p_revision is null or p_revision not between 0 and 2147483646 then
  raise exception 'paper_tokens_invalid_tariff' using errcode='22023';
 end if;
 -- Same lock order as register configuration; no requirement to have stock
 -- or a station set up first. Saving prices does not select a register mode.
 perform pg_advisory_xact_lock(hashtextextended('own-register-config:'||p_event::text,0));
 select * into g from upt_private.paper_register_events where event_id=p_event for update;
 if g.mode='eventpay' then raise exception 'paper_tokens_eventpay' using errcode='22023';end if;
 perform 1 from public.events e where e.id=p_event and e.status in('draft','planning','published','setup') and e.start_at>clock_timestamp() for share;
 if not found or coalesce(g.paper_issued,0)<>0 then raise exception 'paper_tokens_tariff_locked' using errcode='22023';end if;
 select revision,eco_cup_cents into existing_rev,existing_cup from upt_private.paper_token_tariffs where event_id=p_event;
 if coalesce(existing_rev,0)<>p_revision then raise exception 'paper_tokens_tariff_conflict' using errcode='40001';end if;
 next_cup:=case when p_keep_cup then existing_cup else p_cup_cents end;
 if next_cup is not null and (next_cup not between 1 and 100000
   or (2::bigint*next_cup)%p_voucher<>0 or (not p_half and next_cup%p_voucher<>0)) then
  raise exception 'paper_tokens_cup_inexact' using errcode='22023';
 end if;
 insert into upt_private.paper_token_tariffs(event_id,voucher_cents,vouchers_per_strip,allow_half,minimum_cents,tile_amounts,revision,changed_by,eco_cup_cents)
  values(p_event,p_voucher,p_strip,p_half,p_minimum,p_tiles,p_revision+1,auth.uid(),next_cup)
 on conflict(event_id) do update set voucher_cents=excluded.voucher_cents,vouchers_per_strip=excluded.vouchers_per_strip,allow_half=excluded.allow_half,minimum_cents=excluded.minimum_cents,
  tile_amounts=excluded.tile_amounts,revision=excluded.revision,changed_by=excluded.changed_by,changed_at=clock_timestamp(),eco_cup_cents=excluded.eco_cup_cents;
 return public.upt_admin_paper_token_tariff_get(p_event);
end
$paper$;

revoke all on function upt_private.save_paper_token_tariff(uuid,integer,integer,boolean,integer,integer[],integer,integer,boolean)
 from public,anon,authenticated,service_role;

-- The previous UI cannot clear a configured charge accidentally, even when it
-- edits the voucher tariff. Same revision, lock and permissions as the new UI.
create or replace function public.upt_admin_paper_token_tariff_save(p_event uuid,p_voucher integer,p_strip integer,p_half boolean,p_minimum integer,p_tiles integer[],p_revision integer)
returns jsonb language sql security definer set search_path=pg_catalog
as $paper$
 select upt_private.save_paper_token_tariff(p_event,p_voucher,p_strip,p_half,p_minimum,p_tiles,p_revision,null,true)
$paper$;

create function public.upt_admin_paper_token_tariff_eco_save(p_event uuid,p_voucher integer,p_strip integer,p_half boolean,p_minimum integer,p_tiles integer[],p_revision integer,p_cup_cents integer)
returns jsonb language sql security definer set search_path=pg_catalog
as $paper$
 select upt_private.save_paper_token_tariff(p_event,p_voucher,p_strip,p_half,p_minimum,p_tiles,p_revision,p_cup_cents,false)
$paper$;
revoke all on function public.upt_admin_paper_token_tariff_eco_save(uuid,integer,integer,boolean,integer,integer[],integer,integer)
 from public,anon,authenticated,service_role;
grant execute on function public.upt_admin_paper_token_tariff_eco_save(uuid,integer,integer,boolean,integer,integer[],integer,integer)
 to authenticated;
