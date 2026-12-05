-- Synthetic users only. The test-specific gate trigger avoids inserting real check-ins.
begin;
create temp table onboarding_fixture(name text primary key,id uuid default gen_random_uuid());
insert into onboarding_fixture(name) values ('staff'),('outsider'),('event'),('briefing'),('optional');
grant select on onboarding_fixture to authenticated;

insert into auth.users(id) select id from onboarding_fixture where name in ('staff','outsider');
update public.profiles set approved=true,role='staff'
where id in (select id from onboarding_fixture where name in ('staff','outsider'));
insert into public.events(id,name,start_date,end_date,start_at,end_at,onboarding_required)
select id,'Onboarding rehearsal',now(),now()+interval '1 day',now(),now()+interval '1 day',true
from onboarding_fixture where name='event';
insert into public.event_members(event_id,user_id)
select e.id,u.id from onboarding_fixture e,onboarding_fixture u where e.name='event' and u.name='staff';
insert into public.briefings(id,event_id,title,body,required)
select b.id,e.id,b.name,'Initial copy',b.name='briefing'
from onboarding_fixture b,onboarding_fixture e where b.name in ('briefing','optional') and e.name='event';
insert into public.briefing_acknowledgements(briefing_id,user_id,version,acknowledged_at)
select b.id,u.id,1,now()-interval '10 minutes'
from onboarding_fixture b,onboarding_fixture u where b.name='briefing' and u.name='staff';

create temp table onboarding_checkin(event_id uuid,user_id uuid);
grant insert on onboarding_checkin to authenticated;
create trigger onboarding_fixture_gate before insert on onboarding_checkin
for each row execute function upt_private.require_event_onboarding_before_checkin();

select set_config('request.jwt.claim.sub',(select id::text from onboarding_fixture where name='staff'),true);
set local role authenticated;
do $initial$
declare e uuid:=(select id from onboarding_fixture where name='event'); k text;
begin
 foreach k in array array['briefing','safety','map','workplace','responsible','inventory','confirmed']
 loop perform public.upt_complete_event_onboarding_step(e,k); end loop;
 if public.upt_event_onboarding_status(e)->>'ready' is distinct from 'true'
 then raise exception 'complete existing onboarding was not ready'; end if;
 perform public.upt_complete_event_onboarding_step(e,'briefing');
 if public.upt_event_onboarding_status(e)->>'ready' is distinct from 'true'
 then raise exception 'duplicate briefing step invalidated ready onboarding'; end if;
end
$initial$;

reset role;
update public.briefings set body='Optional update' where id=(select id from onboarding_fixture where name='optional');
set local role authenticated;
do $optional$
declare e uuid:=(select id from onboarding_fixture where name='event');
begin
 if public.upt_event_onboarding_status(e)->>'ready' is distinct from 'true'
 then raise exception 'optional briefing unexpectedly invalidated readiness'; end if;
end
$optional$;
reset role;
update public.briefings set body='Required later revision' where id=(select id from onboarding_fixture where name='briefing');
insert into public.feature_rollouts(feature_key,enabled) values ('eventOnboarding',true)
on conflict(feature_key) do update set enabled=excluded.enabled;
set local role authenticated;

do $stale$
declare e uuid:=(select id from onboarding_fixture where name='event'); data jsonb;
begin
 data:=public.upt_event_onboarding_status(e);
 if data->>'ready' is distinct from 'false' or data->>'briefingsCurrent' is distinct from 'false'
    or (data->>'completedCount')::int<>5 then raise exception 'stale readiness or unrelated steps lost'; end if;
 begin
   perform public.upt_complete_event_onboarding_step(e,'confirmed');
   raise exception 'stale final confirmation succeeded';
 exception when raise_exception then
   if sqlerrm<>'Rond eerst alle onboardingstappen af.' then raise; end if;
 end;
 begin
   insert into onboarding_checkin values(e,auth.uid());
   raise exception 'stale check-in was allowed';
 exception when raise_exception then
   if sqlerrm<>'Rond eerst de evenement-onboarding af.' then raise; end if;
 end;
end
$stale$;

reset role;
insert into public.briefing_acknowledgements(briefing_id,user_id,version,acknowledged_at)
select b.id,u.id,b.version,clock_timestamp()
from public.briefings b join onboarding_fixture f on f.id=b.id
cross join onboarding_fixture u where f.name='briefing' and u.name='staff';
set local role authenticated;

do $reack$
declare e uuid:=(select id from onboarding_fixture where name='event');
begin
 if public.upt_event_onboarding_status(e)->>'ready' is distinct from 'false'
 then raise exception 'acknowledging a revision resurrected the old final confirmation'; end if;
 perform public.upt_complete_event_onboarding_step(e,'briefing');
 if public.upt_event_onboarding_status(e)->>'ready' is distinct from 'false'
 then raise exception 'renewed briefing bypassed final step'; end if;
 perform public.upt_complete_event_onboarding_step(e,'confirmed');
 if public.upt_event_onboarding_status(e)->>'ready' is distinct from 'true'
 then raise exception 'reconfirmed onboarding did not become ready'; end if;
 insert into onboarding_checkin values(e,auth.uid());

end
$reack$;

reset role;
do $history$
begin
 if has_function_privilege('authenticated','upt_private.event_onboarding_current_steps(uuid,uuid)','execute')
 or has_function_privilege('anon','public.upt_event_onboarding_status(uuid)','execute')
 then raise exception 'private or anonymous onboarding interface exposed'; end if;
 if (select count(*) from public.briefing_acknowledgements a join onboarding_fixture f on f.id=a.briefing_id where f.name='briefing')<>2
 then raise exception 'original acknowledgement was lost'; end if;
end
$history$;
select set_config('request.jwt.claim.sub',(select id::text from onboarding_fixture where name='outsider'),true);
set local role authenticated;
do $unassigned$
declare e uuid:=(select id from onboarding_fixture where name='event');
begin
 if public.upt_event_onboarding_status(e) is not null then raise exception 'unassigned user read history'; end if;
end
$unassigned$;
rollback;
