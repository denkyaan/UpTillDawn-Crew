-- Owner-bound project-local RPC for server-managed Maker SQL diagnostics.
-- No management API token, arbitrary SQL input, row-reading, table changes,
-- migration execution, cross-project targeting, or production bypass.
create function public.upt_god_sql_diagnostics(p_token text,p_check text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog
as $diagnostics$
begin
 if auth.uid() is null or p_token is null or not coalesce(upt_private.god_session_valid(p_token),false) then
  raise exception 'maker_sql_diagnostics_denied' using errcode='42501';
 end if;
 if p_check='connection' then
  return jsonb_build_object('ok',true,'mode','managed-diagnostics','readOnly',true);
 elsif p_check='schema' then
  return (select jsonb_build_object('mode','managed-diagnostics','readOnly',true,'relations',
    jsonb_agg(jsonb_build_object('name',name,'exists',to_regclass('public.'||name) is not null) order by name))
    from unnest(array['events','work_sessions','inventory_items','portal_role_assignments','incidents','admin_financial_documents']) d(name));
 elsif p_check='migrations' then
  return jsonb_build_object('mode','managed-diagnostics','readOnly',true,'versions',coalesce(
   (select jsonb_agg(s.version order by s.version desc) from
    (select version from supabase_migrations.schema_migrations where version ~ '^[0-9]{14}$' order by version desc limit 20) s
   ),'[]'::jsonb));
 end if;
 raise exception 'maker_sql_diagnostics_unknown_check' using errcode='22023';
end
$diagnostics$;
revoke all on function public.upt_god_sql_diagnostics(text,text) from public,anon,authenticated;
grant execute on function public.upt_god_sql_diagnostics(text,text) to authenticated;
