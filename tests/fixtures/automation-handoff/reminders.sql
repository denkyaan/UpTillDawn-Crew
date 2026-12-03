begin;
insert into public.automation_rules values
 ('account_approval_reminder',true,null),('event_readiness',false,null),
 ('event_close_ready',false,null),('open_task_shift_reminder',false,null),('staff_ops_watch',true,null);
insert into public.profiles(id,full_name,approved,account_blocked) values
 ('00000000-0000-4000-8000-000000000001','Admin',true,false),
 ('00000000-0000-4000-8000-000000000002','Verified pending',false,false),
 ('00000000-0000-4000-8000-000000000003','Unverified',false,false),
 ('00000000-0000-4000-8000-000000000004','Blocked',true,true),
 ('00000000-0000-4000-8000-000000000005','Active',true,false),
 ('00000000-0000-4000-8000-000000000006','Declined',true,false),
 ('00000000-0000-4000-8000-000000000007','Completed',true,false),
 ('00000000-0000-4000-8000-000000000008','Just confirmed',false,false);
insert into auth.users values
 ('00000000-0000-4000-8000-000000000002',now()-interval '1 day',now()-interval '2 hours'),
 ('00000000-0000-4000-8000-000000000003',now()-interval '1 day',null),
 ('00000000-0000-4000-8000-000000000008',now()-interval '1 day',now());
insert into public.events values ('00000000-0000-4000-8000-000000000010','active',now()-interval '1 hour',now()+interval '1 hour');
insert into public.tasks(id,event_id,workplace_id,title,status) values ('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000010',null,'Assigned task','active');
insert into public.shifts(id,event_id,user_id,status,response_status,scheduled_start,scheduled_end)
select gen_random_uuid(),'00000000-0000-4000-8000-000000000010',id,'planned',
 case when full_name='Declined' then 'declined' else 'accepted' end,now()-interval '1 hour',now()+interval '1 hour'
from public.profiles where full_name in ('Blocked','Active','Declined','Completed');
insert into public.task_assignments
select gen_random_uuid(),'00000000-0000-4000-8000-000000000011',id,
 case when full_name='Completed' then 'COMPLETED' else 'NOT STARTED' end
from public.profiles where full_name in ('Blocked','Active','Declined','Completed');
insert into public.tasks(id,event_id,title,status,promotion_only)
 values('00000000-0000-4000-8000-000000000013','00000000-0000-4000-8000-000000000010','Promotion portal task','active',true);
insert into public.task_assignments values(gen_random_uuid(),'00000000-0000-4000-8000-000000000013','00000000-0000-4000-8000-000000000005','NOT STARTED');
do $check$
begin
 if upt_private.refresh_admin_workflow_automations()<>1 then raise exception 'verified pending intake mismatch'; end if;
 if not exists (select 1 from public.crew_notifications
  where user_id='00000000-0000-4000-8000-000000000001' and link like '%00000000-0000-4000-8000-000000000002%') then
  raise exception 'wrong approval recipient or request';
 end if;
 if upt_private.refresh_admin_workflow_automations()<>0 then raise exception 'duplicate approval reminder'; end if;
 if upt_private.refresh_staff_operational_automations()<>1 then raise exception 'staff reminder scope mismatch'; end if;
 if not exists (select 1 from public.crew_notifications where user_id='00000000-0000-4000-8000-000000000005'
  and kind='staff_ops_watch') then raise exception 'wrong Staff recipient'; end if;
 if upt_private.refresh_staff_operational_automations()<>0 then raise exception 'duplicate Staff reminder'; end if;
 if (select count(*) from upt_private.automation_deliveries)<>2 then raise exception 'ineligible recipient consumed dedupe'; end if;
 if (select count(*) from public.profiles where approved=false)<>3 then raise exception 'automation changed approval'; end if;
end;
$check$;
-- A stale assignee's ready handover must not consume the delivery key.
update public.automation_rules set enabled=false where automation_key='staff_ops_watch';
update public.profiles set role='responsible_lead' where id in ('00000000-0000-4000-8000-000000000005','00000000-0000-4000-8000-000000000006');
insert into public.responsible_assignments values
 ('00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000005');
insert into public.incidents(id,event_id,workplace_id,message,status,resolved_at) values
 ('00000000-0000-4000-8000-000000000023','00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000012','Scoped incident','open',null),
 ('00000000-0000-4000-8000-000000000024','00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000012','Already resolved','resolved',now()),
 ('00000000-0000-4000-8000-000000000025','00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000013','Other workplace','open',null);
insert into public.tasks(id,event_id,workplace_id,title,status) values
 ('00000000-0000-4000-8000-000000000026','00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000012','Scoped task','active'),
 ('00000000-0000-4000-8000-000000000027','00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000012','Already completed','completed'),
 ('00000000-0000-4000-8000-000000000028','00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000013','Other workplace','active');
insert into upt_private.shift_handovers values
 ('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000005','ready',now()-interval '30 minutes'),
 ('00000000-0000-4000-8000-000000000022','00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000006','ready',now()-interval '30 minutes');
insert into public.portal_role_assignments values
 ('00000000-0000-4000-8000-000000000005','administration','administrative_staff',true,null),
 ('00000000-0000-4000-8000-000000000006','administration','administrative_staff',true,now()),
 ('00000000-0000-4000-8000-000000000004','administration','administrative_staff',true,null);
insert into public.admin_operational_obligations values
 ('00000000-0000-4000-8000-000000000031','permits','Overdue permit',now()-interval '1 hour','open'),
 ('00000000-0000-4000-8000-000000000032','permits','Completed permit',now()-interval '1 hour','completed'),
 ('00000000-0000-4000-8000-000000000033','permits','Future permit',now()+interval '1 hour','open');
do $check$
begin
 if auth.uid() is not null or public.upt_is_responsible(
   '00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000005'
 ) then raise exception 'cron fixture must start without a signed identity'; end if;
 if upt_private.refresh_responsible_operational_automations()<>3 then raise exception 'responsible notice scope mismatch'; end if;
 if not exists (select 1 from upt_private.automation_deliveries where dedupe_key='handover-ready:00000000-0000-4000-8000-000000000021'
   and user_id='00000000-0000-4000-8000-000000000005') then raise exception 'wrong responsible handover recipient'; end if;
 if not exists (select 1 from public.crew_notifications where kind='responsible_ops_watch'
   and user_id='00000000-0000-4000-8000-000000000005'
   and link='/operations?handover=00000000-0000-4000-8000-000000000021#handover-00000000-0000-4000-8000-000000000021') then
   raise exception 'wrong exact handover link'; end if;
 if not exists (select 1 from public.crew_notifications where kind='responsible_ops_watch'
   and user_id='00000000-0000-4000-8000-000000000005'
   and link='/incidents?event=00000000-0000-4000-8000-000000000010&workplace=00000000-0000-4000-8000-000000000012&incident=00000000-0000-4000-8000-000000000023#incident-00000000-0000-4000-8000-000000000023') then
   raise exception 'wrong exact incident link'; end if;
 if not exists (select 1 from public.crew_notifications where kind='responsible_ops_watch'
   and user_id='00000000-0000-4000-8000-000000000005'
   and link='/tasks?event=00000000-0000-4000-8000-000000000010&workplace=00000000-0000-4000-8000-000000000012&task=00000000-0000-4000-8000-000000000026#task-00000000-0000-4000-8000-000000000026') then
   raise exception 'wrong exact task link'; end if;
 if (select count(*) from public.crew_notifications where kind='responsible_ops_watch')<>3 then
   raise exception 'unexpected responsible recipient or out-of-scope notice'; end if;
 if upt_private.refresh_responsible_operational_automations()<>0 then raise exception 'duplicate responsible notice'; end if;
 if upt_administration_private.run_deadline_notifications()<>1 then raise exception 'administrative deadline recipient mismatch'; end if;
 if not exists (select 1 from public.crew_notifications where kind='administration_deadline'
   and user_id='00000000-0000-4000-8000-000000000005'
   and link='/portals/administration/modules/permits?case=00000000-0000-4000-8000-000000000031#administration-work-queue') then
   raise exception 'administrative deadline did not link to the exact case';
 end if;
 if upt_administration_private.run_deadline_notifications()<>0 then raise exception 'duplicate deadline'; end if;
 if not exists(select 1 from public.admin_operational_obligations where id='00000000-0000-4000-8000-000000000031' and status='open')
  or (select count(*) from upt_private.shift_handovers where status='ready')<>2 then raise exception 'automation changed manual workflow status'; end if;
end;
$check$;
rollback;
