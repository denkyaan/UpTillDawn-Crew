-- Keep both existing jobs, cadence and enabled state. Record a successful
-- empty check the same way as other built-in lanes, not a notification delivery.
create or replace function upt_private.check_role_operational_automation(p_watcher text)
returns integer
language plpgsql
security definer
set search_path = pg_catalog
as $watch$
declare v_created integer;
begin
  if p_watcher is null or p_watcher not in ('staff_ops_watch','responsible_ops_watch') then
    raise exception 'unsupported_role_automation_watch' using errcode = '22023';
  end if;
  if not upt_private.automation_enabled(p_watcher,true) then
    return 0;
  end if;
  if p_watcher = 'staff_ops_watch' then
    v_created := upt_private.refresh_staff_operational_automations();
  else
    v_created := upt_private.refresh_responsible_operational_automations();
  end if;
  -- Every failure above still propagates. No false successful health mark.
  update public.automation_rules
  set last_run_at = clock_timestamp()
  where automation_key = p_watcher and enabled;
  return v_created;
end
$watch$;

revoke all on function upt_private.check_role_operational_automation(text) from public,anon,authenticated;

do $watch_schedule$
declare
  candidate record;
  existing record;
begin
  if to_regclass('cron.job') is null then return; end if;
  for candidate in select * from (values
    ('uptilldawn-staff-ops',
     'select upt_private.refresh_staff_operational_automations()',
     'select upt_private.check_role_operational_automation(''staff_ops_watch'')'),
    ('uptilldawn-responsible-ops',
     'select upt_private.refresh_responsible_operational_automations()',
     'select upt_private.check_role_operational_automation(''responsible_ops_watch'')')
  ) as c(name,original,replacement)
  loop
    for existing in select jobid,command from cron.job where jobname=candidate.name and database=current_database()
    loop
      -- Do not overwrite another hand-configured job or register a second job.
      if regexp_replace(lower(existing.command),'[[:space:];]','','g') =
         regexp_replace(lower(candidate.original),'[[:space:];]','','g') then
        perform cron.alter_job(existing.jobid,command := candidate.replacement);
      end if;
    end loop;
  end loop;
end
$watch_schedule$;
