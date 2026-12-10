-- Foundation for ordinary Main cash closeout. No operator can create or
-- close a window through this migration; no historic receipts are changed.
create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;

-- Make the operator class available regardless of whether a prior install
-- put the extension in extensions or another schema.
do $ddl$
declare extension_schema name;
begin
 select n.nspname into strict extension_schema from pg_extension e
 join pg_namespace n on n.oid=e.extnamespace where e.extname='btree_gist';
 execute format($sql$
  create table upt_private.own_register_drawer_windows(
   id uuid primary key default gen_random_uuid(),
   workplace_id uuid not null references public.workplaces(id) on delete restrict,
   station text not null check(station in ('tokens','merch')),
   starts_at timestamptz not null,
   ends_at timestamptz not null,
   registered_at timestamptz not null default clock_timestamp(),
   cancelled_at timestamptz,
   cancelled_by uuid,
   change_id uuid unique,
   has_replacement boolean,
   constraint own_register_drawer_cancellation_exact check(
     num_nonnulls(cancelled_at,cancelled_by,change_id,has_replacement) in (0,4)
     and (cancelled_at is null or (cancelled_at>=registered_at and cancelled_at<starts_at))
   ),
   constraint own_register_drawer_window_finite check(
    isfinite(starts_at) and isfinite(ends_at) and isfinite(registered_at)
    and starts_at<ends_at and registered_at<=starts_at
   ),
   unique(id,workplace_id,station),
   -- A workplace is the physical drawer identity under ordinary Main's
   -- single-station-per-workplace rule. An operator/roster ID is deliberately
   -- not part of this key; even differently labelled stations cannot overlap.
   constraint own_register_drawer_windows_no_overlap exclude using gist(
    workplace_id %I.gist_uuid_ops with =, tstzrange(starts_at,ends_at,'[)') with &&
   ) where (cancelled_at is null)
  )
 $sql$,extension_schema);
end
$ddl$;
alter table upt_private.own_register_drawer_windows enable row level security;
revoke all on table upt_private.own_register_drawer_windows from public,anon,authenticated,service_role;

alter table upt_private.own_register_receipts
 add column drawer_window_id uuid,
 add constraint own_register_receipts_exact_drawer_window
 foreign key(drawer_window_id,workplace_id,station)
 references upt_private.own_register_drawer_windows(id,workplace_id,station) on delete restrict;
create index own_register_receipts_drawer_window on upt_private.own_register_receipts(drawer_window_id)
 where drawer_window_id is not null;

create function upt_private.own_register_protect_drawer_window()
returns trigger language plpgsql security definer set search_path=pg_catalog
as $register$
begin
 -- Once a window starts, its business boundary is part of the receipt
 -- evidence; even a window with no known receipts cannot be retrofitted.
 if old.cancelled_at is not null or old.starts_at<=clock_timestamp() or exists(
  select 1 from upt_private.own_register_receipts r where r.drawer_window_id=old.id
 ) then raise exception 'own_register_drawer_window_immutable' using errcode='55000'; end if;
 if tg_op='DELETE' then return old; end if;
 if new.starts_at<=clock_timestamp() then
  raise exception 'own_register_drawer_window_immutable' using errcode='55000';
 end if;
 return new;
end
$register$;
revoke all on function upt_private.own_register_protect_drawer_window() from public,anon,authenticated,service_role;
create trigger own_register_drawer_window_immutable
 before update or delete on upt_private.own_register_drawer_windows
 for each row execute function upt_private.own_register_protect_drawer_window();

create function upt_private.own_register_assign_drawer_window()
returns trigger language plpgsql security definer set search_path=pg_catalog
as $register$
begin
 -- Ignore any passed attribution. One receipted cash sale follows the
 -- workplace's clock window, independent of which operator booked it.
 new.drawer_window_id:=null;
 if new.station in ('tokens','merch') then
  select w.id into new.drawer_window_id
  from upt_private.own_register_drawer_windows w
  join public.workplaces p on p.id=w.workplace_id and p.event_id=new.event_id
  where w.workplace_id=new.workplace_id and w.station=new.station and w.cancelled_at is null
   and tstzrange(w.starts_at,w.ends_at,'[)') @> new.recorded_at;
 end if;
 return new;
end
$register$;
revoke all on function upt_private.own_register_assign_drawer_window() from public,anon,authenticated,service_role;
create trigger own_register_receipt_drawer_window
 before insert on upt_private.own_register_receipts
 for each row execute function upt_private.own_register_assign_drawer_window();
