-- Deliberate Main-only activation after the preceding three drawer candidates.
-- Never add this to automatic Production migration discovery.
-- No data/table grants. Each signed command rechecks actor and event scope.
grant execute on function public.upt_own_register_admin_drawer_windows(uuid,uuid) to authenticated;
grant execute on function public.upt_own_register_admin_drawer_count(text,uuid,uuid,text,uuid,uuid,text,integer,integer,boolean) to authenticated;
grant execute on function public.upt_own_register_admin_plan_drawer(uuid,uuid,text,uuid,timestamptz,timestamptz) to authenticated;
grant execute on function public.upt_own_register_admin_change_drawer(uuid,uuid,text,uuid,uuid,timestamptz,timestamptz,boolean) to authenticated;

-- An intentionally anonymous boolean: metadata only, no identifiers, data
-- access, schema details or operational privileges in the response.
create function public.upt_ordinary_drawer_closeout_ready()
returns boolean language sql stable security invoker set search_path=pg_catalog
as $register$
 with expected_api(function_id) as (values
  (to_regprocedure('public.upt_own_register_admin_drawer_windows(uuid,uuid)')),
  (to_regprocedure('public.upt_own_register_admin_drawer_count(text,uuid,uuid,text,uuid,uuid,text,integer,integer,boolean)')),
  (to_regprocedure('public.upt_own_register_admin_plan_drawer(uuid,uuid,text,uuid,timestamptz,timestamptz)')),
  (to_regprocedure('public.upt_own_register_admin_change_drawer(uuid,uuid,text,uuid,uuid,timestamptz,timestamptz,boolean)'))
 ), expected_private(name,relation_id) as (
  select candidates.name,c.oid
  from (values('own_register_drawer_windows'),('own_register_drawer_counts'),('own_register_receipts')) candidates(name)
  left join pg_class c on c.relname=candidates.name
   and c.relnamespace=(select n.oid from pg_namespace n where n.nspname='upt_private')
 ), api_state as (
  select coalesce(bool_and(coalesce(
   p.prosecdef and p.proconfig @> array['search_path=pg_catalog']
   and has_function_privilege('authenticated',p.oid,'execute')
   and not has_function_privilege('anon',p.oid,'execute')
   and not has_function_privilege('service_role',p.oid,'execute'),false)),false) ok
  from expected_api a left join pg_proc p on p.oid=a.function_id
 ), table_state as (
  select coalesce(bool_and(coalesce(c.relrowsecurity and not exists(
   select 1 from (values('anon'),('authenticated'),('service_role')) role(name)
   where has_table_privilege(role.name,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      or has_any_column_privilege(role.name,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
  ),false)),false) ok
  from expected_private a left join pg_class c on c.oid=a.relation_id
 )
 select api_state.ok and table_state.ok
  and exists(select from pg_constraint c
   where c.conrelid=(select relation_id from expected_private where name='own_register_drawer_windows')
    and c.conname='own_register_drawer_windows_no_overlap' and c.contype='x' and c.convalidated
    and pg_get_expr((select i.indpred from pg_index i where i.indexrelid=c.conindid),c.conrelid)='(cancelled_at IS NULL)')
  and exists(select from pg_constraint c
   where c.conrelid=(select relation_id from expected_private where name='own_register_receipts')
    and c.conname='own_register_receipts_exact_drawer_window' and c.contype='f' and c.convalidated)
  and (select count(*)=2 from pg_trigger t where t.tgrelid=(select relation_id from expected_private where name='own_register_receipts')
    and t.tgname in ('own_register_receipt_drawer_window','own_register_receipt_drawer_window_closed')
    and t.tgenabled in ('O','A') and not t.tgisinternal)
 from api_state cross join table_state;
$register$;
revoke all on function public.upt_ordinary_drawer_closeout_ready() from public,anon,authenticated,service_role;
grant execute on function public.upt_ordinary_drawer_closeout_ready() to anon,authenticated;
notify pgrst,'reload schema';
