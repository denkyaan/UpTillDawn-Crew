-- Configuration only. No settlement procedures, provider calls, token
-- issuance, inventory mutation or change to the register's activation guard.
create table upt_private.paper_token_tariffs(
 event_id uuid primary key references public.events(id) on delete restrict,
 voucher_cents integer not null check(voucher_cents between 1 and 500000),
 vouchers_per_strip integer not null check(vouchers_per_strip between 1 and 1000),
 allow_half boolean not null default false,
 minimum_cents integer not null check(minimum_cents between 1 and 500000),
 tile_amounts integer[] not null check(cardinality(tile_amounts) between 1 and 12),
 revision integer not null check(revision>=1),
 changed_by uuid not null,
 changed_at timestamptz not null default now()
);
alter table upt_private.paper_token_tariffs enable row level security;
revoke all on table upt_private.paper_token_tariffs from public,anon,authenticated;

create or replace function public.upt_admin_paper_token_tariff_get(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog
as $paper$
begin
 perform upt_private.own_register_assert_admin_event(p_event);
 return (select jsonb_build_object('settings',case when t.event_id is null or g.mode='eventpay' then null
  else jsonb_build_object('voucherCents',t.voucher_cents,'vouchersPerStrip',t.vouchers_per_strip,'allowHalf',t.allow_half,'minimumCents',t.minimum_cents,'amounts',t.tile_amounts) end,
  'revision',coalesce(t.revision,0), 'locked',e.start_at<=statement_timestamp()
   or e.status not in('draft','planning','published','setup') or coalesce(g.paper_issued,0)<>0 or coalesce(g.mode='eventpay',false),
  'reason',case when g.mode='eventpay' then 'eventpay' else null end)
 from public.events e left join upt_private.paper_token_tariffs t on t.event_id=e.id
 left join upt_private.paper_register_events g on g.event_id=e.id
 where e.id=p_event);
end
$paper$;

create or replace function public.upt_admin_paper_token_tariff_save(p_event uuid,p_voucher integer,p_strip integer,p_half boolean,p_minimum integer,p_tiles integer[],p_revision integer)
returns jsonb language plpgsql security definer set search_path=pg_catalog
as $paper$
declare
 g upt_private.paper_register_events%rowtype;
 existing_rev integer;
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
 select revision into existing_rev from upt_private.paper_token_tariffs where event_id=p_event;
 if coalesce(existing_rev,0)<>p_revision then raise exception 'paper_tokens_tariff_conflict' using errcode='40001';end if;
 insert into upt_private.paper_token_tariffs(event_id,voucher_cents,vouchers_per_strip,allow_half,minimum_cents,tile_amounts,revision,changed_by)
  values(p_event,p_voucher,p_strip,p_half,p_minimum,p_tiles,p_revision+1,auth.uid())
 on conflict(event_id) do update set voucher_cents=excluded.voucher_cents,vouchers_per_strip=excluded.vouchers_per_strip,allow_half=excluded.allow_half,minimum_cents=excluded.minimum_cents,
  tile_amounts=excluded.tile_amounts,revision=excluded.revision,changed_by=excluded.changed_by,changed_at=clock_timestamp();
 return public.upt_admin_paper_token_tariff_get(p_event);
end
$paper$;
revoke all on function public.upt_admin_paper_token_tariff_get(uuid),public.upt_admin_paper_token_tariff_save(uuid,integer,integer,boolean,integer,integer[],integer) from public,anon,authenticated;
grant execute on function public.upt_admin_paper_token_tariff_get(uuid),public.upt_admin_paper_token_tariff_save(uuid,integer,integer,boolean,integer,integer[],integer) to authenticated;
