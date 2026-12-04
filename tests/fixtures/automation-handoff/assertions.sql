begin;
set local app.fixture_actor='00000000-0000-4000-8000-000000000001';

insert into public.profiles values
 ('00000000-0000-4000-8000-000000000001','QA admin',true,false,'admin',null),
 ('00000000-0000-4000-8000-000000000002','QA earlier',true,false,'staff',null),
 ('00000000-0000-4000-8000-000000000003','QA preference',true,false,'staff','90000000-0000-4000-8000-000000000001'),
 ('00000000-0000-4000-8000-000000000004','QA blocked',true,true,'staff','90000000-0000-4000-8000-000000000001'),
 ('00000000-0000-4000-8000-000000000005','QA unqualified portal',true,false,'staff',null),
 ('00000000-0000-4000-8000-000000000006','QA revoked',true,false,'staff',null),
 ('00000000-0000-4000-8000-000000000007','QA unavailable',true,false,'staff',null);
insert into public.events values ('10000000-0000-4000-8000-000000000001','published',now()+interval '1 day',now()+interval '2 days');
insert into public.workplaces values ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',
 'QA workplace',1,'90000000-0000-4000-8000-000000000001',true,1);
insert into public.event_availability(event_id,user_id,response,available_from,queue_joined_at) values
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','can',null,now()-interval '2 hours'),
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003','can',null,now()-interval '1 hour'),
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004','can',null,now()-interval '3 hours'),
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000007','can',now()+interval '3 days',now()-interval '4 hours');

do $$
begin
 if public.upt_generate_planning_recommendations('10000000-0000-4000-8000-000000000001')<>1 then
  raise exception 'expected one planning proposal';
 end if;
 if (select recommended_user_id from public.planning_recommendations where status='proposed')
    is distinct from '00000000-0000-4000-8000-000000000002'::uuid then
  raise exception 'blocked, unavailable, or later preference skipped the early eligible candidate';
 end if;
 if exists(select 1 from public.event_members) or exists(select 1 from public.shifts) then
  raise exception 'a planning proposal may not assign personnel';
 end if;
end $$;

insert into public.event_members values
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002'),
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003');
do $$
begin
 perform public.upt_generate_planning_recommendations('10000000-0000-4000-8000-000000000001');
 if (select recommended_user_id from public.planning_recommendations where status='proposed')
    is distinct from '00000000-0000-4000-8000-000000000003'::uuid then
  raise exception 'eligible admitted candidates should respect known workplace preference';
 end if;
end $$;

do $$
begin
 if (select count(*) from pg_catalog.pg_trigger t
     where t.tgrelid='public.timesheets'::regclass and not t.tgisinternal
       and t.tgfoid='public.upt_notify_administration_timesheet()'::regprocedure::oid
       and t.tgenabled in ('O','A'))<>1 then
  raise exception 'migration must attach one active intake trigger on a database without one';
 end if;
end $$;
insert into public.portal_role_assignments values
 ('00000000-0000-4000-8000-000000000002','administration','administrative_staff',true,null),
 ('00000000-0000-4000-8000-000000000002','administration','administrative_staff',true,null),
 ('00000000-0000-4000-8000-000000000004','administration','administrative_staff',true,null),
 ('00000000-0000-4000-8000-000000000005','administration','other_role',true,null),
 ('00000000-0000-4000-8000-000000000006','administration','administrative_staff',true,now()),
 ('00000000-0000-4000-8000-000000000007','promotion','administrative_staff',true,null);
insert into public.timesheets values ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','open');
update public.timesheets set status='submitted';
update public.timesheets set status='submitted';
do $$
begin
 if (select array_agg(user_id) from public.crew_notifications)
    is distinct from array['00000000-0000-4000-8000-000000000002'::uuid] then
  raise exception 'intake must notify one active authorized recipient without repeats';
 end if;
 if (select link from public.crew_notifications) is distinct from
    '/portals/administration/timesheets?event=10000000-0000-4000-8000-000000000001&status=submitted' then
  raise exception 'intake did not target the existing event review queue';
 end if;
 if (select status from public.timesheets) is distinct from 'submitted' then
  raise exception 'the notification must leave approval to the existing role';
 end if;
end $$;
rollback;
