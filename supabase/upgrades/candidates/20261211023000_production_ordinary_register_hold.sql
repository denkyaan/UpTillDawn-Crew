-- Productie only. Install in the same transaction as the ordinary register
-- and old-ledger guard; do not unlock until the exact Worker is verified.
-- A hold leaves earlier receipts and reports readable and cannot enable legacy
-- booking on a previously enabled own-register workplace.
create table upt_private.production_ordinary_register_release(
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false,
  release_sha text check(release_sha ~ '^[0-9a-f]{40}$'),
  check (not enabled or release_sha is not null)
);
alter table upt_private.production_ordinary_register_release enable row level security;
revoke all on table upt_private.production_ordinary_register_release from public,anon,authenticated,service_role;
insert into upt_private.production_ordinary_register_release(singleton) values(true);

create function upt_private.check_production_ordinary_register_hold()
returns trigger language plpgsql volatile security definer set search_path=pg_catalog
as $register$
declare allowed boolean;
begin
  if tg_table_name<>'own_register_receipts' then
    if not new.enabled then return new; end if;
  end if;
  select r.enabled into allowed from upt_private.production_ordinary_register_release r where singleton for share;
  if allowed is distinct from true then
    raise exception 'production_ordinary_register_on_hold' using errcode='55000';
  end if;
  return new;
end
$register$;
revoke all on function upt_private.check_production_ordinary_register_hold() from public,anon,authenticated,service_role;

create trigger own_register_gate_prod_enable before insert or update of enabled on upt_private.own_register_token_desks
 for each row execute function upt_private.check_production_ordinary_register_hold();
create trigger own_register_gate_prod_enable before insert or update of enabled on upt_private.paper_register_bars
 for each row execute function upt_private.check_production_ordinary_register_hold();
create trigger own_register_gate_prod_enable before insert or update of enabled on upt_private.own_register_merch_desks
 for each row execute function upt_private.check_production_ordinary_register_hold();
create trigger own_register_gate_prod_receipt before insert on upt_private.own_register_receipts
 for each row execute function upt_private.check_production_ordinary_register_hold();
