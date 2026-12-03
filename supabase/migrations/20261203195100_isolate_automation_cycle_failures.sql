-- Keep the existing scheduler, permissions, and delivery rules. A failed
-- lane must not undo healthy lanes or mark unrelated rules as checked.
create or replace function upt_private.run_automation_cycle()
returns jsonb
language plpgsql
security definer
set search_path='pg_catalog','public','upt_private'
as $$
declare
  v_lane text;
  v_rules text[];
  v_count integer;
  v_shift integer:=0;
  v_break boolean:=false;
  v_ops integer:=0;
  v_incidents integer:=0;
  v_platform integer:=0;
  v_anomalies integer:=0;
  v_workflows integer:=0;
  v_lanes jsonb:='{}'::jsonb;
begin
  foreach v_lane in array array['shift_reminders','break_reminders',
    'operational_alerts','incident_escalation','platform_intelligence',
    'data_anomalies','admin_workflows']
  loop
    v_count:=0;
    begin
      if v_lane='admin_workflows' then
        select coalesce(array_agg(k ORDER BY k),'{}'::text[]) into v_rules
        from unnest(array['account_approval_reminder','event_readiness',
          'event_close_ready','open_task_shift_reminder']) as keys(k)
        where upt_private.automation_enabled(k,true);
      elsif upt_private.automation_enabled(v_lane,true) then
        v_rules:=array[v_lane];
      else
        v_rules:='{}'::text[];
      end if;
      if cardinality(v_rules)=0 then
        v_lanes:=v_lanes || jsonb_build_object(v_lane,jsonb_build_object('status','disabled'));
        continue;
      end if;

      case v_lane
        when 'shift_reminders' then v_count:=upt_private.send_shift_reminders();
        when 'break_reminders' then perform upt_private.notify_break_allowance();
        when 'operational_alerts' then v_count:=upt_private.refresh_operational_alerts();
        when 'incident_escalation' then v_count:=upt_private.refresh_incident_escalations();
        when 'platform_intelligence' then v_count:=upt_private.refresh_platform_intelligence();
        when 'data_anomalies' then v_count:=upt_private.refresh_data_anomalies();
        when 'admin_workflows' then v_count:=upt_private.refresh_admin_workflow_automations();
      end case;

      -- Successful checks with nothing to deliver still count as checked.
      -- Role watchers and administration deadlines run on separate jobs.
      update public.automation_rules
      set last_run_at=now()
      where enabled and automation_key=any(v_rules);

      case v_lane
        when 'shift_reminders' then v_shift:=v_count;
        when 'break_reminders' then v_break:=true;
        when 'operational_alerts' then v_ops:=v_count;
        when 'incident_escalation' then v_incidents:=v_count;
        when 'platform_intelligence' then v_platform:=v_count;
        when 'data_anomalies' then v_anomalies:=v_count;
        when 'admin_workflows' then v_workflows:=v_count;
      end case;
      v_lanes:=v_lanes || jsonb_build_object(v_lane,jsonb_build_object('status','checked','count',v_count));
    exception when others then
      -- This lane's database changes roll back. Never emit source error text,
      -- user/record identifiers or credentials in cron results or warnings.
      raise warning 'Automation lane % failed (SQLSTATE %)', v_lane, sqlstate;
      v_lanes:=v_lanes || jsonb_build_object(v_lane,
        jsonb_build_object('status','failed','code',sqlstate));
    end;
  end loop;

  return jsonb_build_object(
    'shiftReminders',v_shift,'breakRemindersExecuted',v_break,
    'operationalAlerts',v_ops,'incidentEscalations',v_incidents,
    'platformIntelligence',v_platform,'dataAnomalies',v_anomalies,
    'workflowNotifications',v_workflows,'laneResults',v_lanes
  );
end;
$$;

revoke all on function upt_private.run_automation_cycle() from public,anon,authenticated;
