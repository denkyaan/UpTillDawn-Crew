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
insert into public.tasks values ('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000010',null,'Assigned task','active');
insert into public.shifts(id,event_id,user_id,status,response_status,scheduled_start,scheduled_end)
select gen_random_uuid(),'00000000-0000-4000-8000-000000000010',id,'planned',
 case when full_name='Declined' then 'declined' else 'accepted' end,now()-interval '1 hour',now()+interval '1 hour'
from public.profiles where full_name in ('Blocked','Active','Declined','Completed');
insert into public.task_assignments
select gen_random_uuid(),'00000000-0000-4000-8000-000000000011',id,
 case when full_name='Completed' then 'COMPLETED' else 'NOT STARTED' end
from public.profiles where full_name in ('Blocked','Active','Declined','Completed');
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
rollback;
