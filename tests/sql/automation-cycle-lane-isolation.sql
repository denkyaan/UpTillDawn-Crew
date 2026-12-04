-- Disposable database only. Replace downstream functions with synthetic
-- lanes in one transaction so no real reminders, data or credentials are used.
begin;

create temporary table automation_lane_fixture(effect text);
create or replace function upt_private.send_shift_reminders()
returns integer language plpgsql as $$
begin
  insert into pg_temp.automation_lane_fixture values ('shift_ok');
  return 3;
end $$;
create or replace function upt_private.notify_break_allowance()
returns void language plpgsql as $$
begin
  insert into pg_temp.automation_lane_fixture values ('break_must_rollback');
  raise exception using errcode='22023', message='private fixture detail must not be reported';
end $$;
create or replace function upt_private.refresh_operational_alerts()
returns integer language sql as $$ select 5 $$;
create or replace function upt_private.refresh_incident_escalations()
returns integer language sql as $$ select 6 $$;
create or replace function upt_private.refresh_platform_intelligence()
returns integer language plpgsql as $$
begin
  raise exception 'disabled lane was executed';
end $$;
create or replace function upt_private.refresh_data_anomalies()
returns integer language sql as $$ select 0 $$;
create or replace function upt_private.refresh_admin_workflow_automations()
returns integer language plpgsql as $$
begin
  insert into pg_temp.automation_lane_fixture values ('admin_ok');
  return 7;
end $$;

update public.automation_rules
set last_run_at='2000-01-01T00:00:00Z'::timestamptz,
 enabled=automation_key not in ('platform_intelligence','event_close_ready')
where automation_key in ('shift_reminders','break_reminders','operational_alerts',
 'incident_escalation','platform_intelligence','data_anomalies',
 'account_approval_reminder','event_readiness','event_close_ready',
 'open_task_shift_reminder','responsible_ops_watch','staff_ops_watch');

do $$
declare
  v_result jsonb:=upt_private.run_automation_cycle();
  v_checked text[];
begin
  if (v_result->>'shiftReminders')::integer is distinct from 3
   or (v_result->>'operationalAlerts')::integer is distinct from 5
   or (v_result->>'incidentEscalations')::integer is distinct from 6
   or (v_result->>'workflowNotifications')::integer is distinct from 7
   or (v_result->>'breakRemindersExecuted')::boolean is distinct from false then
    raise exception 'healthy lanes must succeed before and after the failed lane';
  end if;
  if v_result#>>'{laneResults,break_reminders,status}' is distinct from 'failed'
   or v_result#>>'{laneResults,break_reminders,code}' is distinct from '22023'
   or v_result#>>'{laneResults,platform_intelligence,status}' is distinct from 'disabled'
   or v_result#>>'{laneResults,data_anomalies,status}' is distinct from 'checked'
   or v_result::text like '%private fixture detail%' then
    raise exception 'lane status must distinguish checked, disabled, and failed without raw details';
  end if;
  if array(select effect from pg_temp.automation_lane_fixture order by effect)
    is distinct from array['admin_ok','shift_ok'] then
    raise exception 'only the failed lane should roll back';
  end if;
  select array_agg(automation_key order by automation_key) into v_checked
    from public.automation_rules where last_run_at=now();
  if v_checked is distinct from array['account_approval_reminder','data_anomalies',
    'event_readiness','incident_escalation','open_task_shift_reminder',
    'operational_alerts','shift_reminders'] then
    raise exception 'failed, disabled and independently scheduled lanes may not gain a heartbeat';
  end if;
  if has_function_privilege('authenticated','upt_private.run_automation_cycle()','execute') then
    raise exception 'authenticated users cannot execute the scheduler';
  end if;
end $$;

rollback;
