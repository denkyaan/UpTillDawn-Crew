-- Keep immutable acknowledgements and previously recorded progress. Readiness
-- and check-in use the same effective steps, not a stale final confirmation.
create or replace function upt_private.event_onboarding_briefing_cutoff(p_event uuid,p_actor uuid)
returns timestamptz language sql stable security definer
set search_path='pg_catalog','public'
as $fn$
 with actor_workplace as (
   select s.workplace_id
   from public.shifts s
   where s.event_id=p_event and s.user_id=p_actor
     and s.status<>'cancelled' and s.response_status<>'declined'
   order by s.scheduled_start,s.id limit 1
 )
 select case when count(b.id)<>count(a.acknowledged_at) then null
   else coalesce(max(a.acknowledged_at),'-infinity'::timestamptz) end
 from public.briefings b
 left join public.briefing_acknowledgements a on a.briefing_id=b.id
   and a.user_id=p_actor and a.version=b.version
 where b.event_id=p_event and b.required
   and (b.workplace_id is null or b.workplace_id=(select workplace_id from actor_workplace));
$fn$;
revoke all on function upt_private.event_onboarding_briefing_cutoff(uuid,uuid) from public,anon,authenticated;

create or replace function upt_private.event_onboarding_current_steps(p_event uuid,p_actor uuid)
returns table(step text,completed_at timestamptz) language sql stable security definer
set search_path='pg_catalog','public'
as $fn$
 with recorded as (
   select p.step,p.completed_at from public.event_onboarding_progress p
   where p.event_id=p_event and p.user_id=p_actor
 ), briefing as (
   select r.completed_at from recorded r
   where r.step='briefing'
     and r.completed_at>=upt_private.event_onboarding_briefing_cutoff(p_event,p_actor)
 ), basics as (
   select r.step,r.completed_at from recorded r
   where r.step in ('safety','map','workplace','responsible','inventory')
   union all select 'briefing',b.completed_at from briefing b
 )
 select b.step,b.completed_at from basics b
 union all
 select r.step,r.completed_at from recorded r
 where r.step='confirmed' and (select count(*) from basics)=6
   and r.completed_at>=(select completed_at from briefing);
$fn$;
revoke all on function upt_private.event_onboarding_current_steps(uuid,uuid) from public,anon,authenticated;

create or replace function public.upt_complete_event_onboarding_step(p_event uuid,p_step text)
returns void language plpgsql security definer
set search_path='pg_catalog','public'
as $fn$
 declare
   v_actor uuid:=auth.uid();
   v_briefing_cutoff timestamptz;
 begin
   if v_actor is null or not public.upt_is_approved() then raise exception 'Aanmelden vereist.'; end if;
   if p_step is null or p_step not in ('briefing','safety','map','workplace','responsible','inventory','confirmed')
   then raise exception 'Ongeldige onboardingstap.'; end if;
   if not exists(
     select 1 from public.event_members em where em.event_id=p_event and em.user_id=v_actor
     union all select 1 from public.shifts s where s.event_id=p_event and s.user_id=v_actor and s.status<>'cancelled'
   ) then raise exception 'Je bent niet aan dit evenement toegewezen.'; end if;

   if p_step='briefing' then
     v_briefing_cutoff:=upt_private.event_onboarding_briefing_cutoff(p_event,v_actor);
     if v_briefing_cutoff is null then raise exception 'Bevestig eerst alle verplichte briefings.'; end if;
   end if;
   if p_step='confirmed' and (
     select count(*) from upt_private.event_onboarding_current_steps(p_event,v_actor) s where s.step<>'confirmed'
   )<>6 then raise exception 'Rond eerst alle onboardingstappen af.'; end if;

   insert into public.event_onboarding_progress as stored(event_id,user_id,step,completed_at)
   values(p_event,v_actor,p_step,clock_timestamp())
   on conflict(event_id,user_id,step) do update set completed_at=excluded.completed_at
   where stored.step<>'briefing' or stored.completed_at<v_briefing_cutoff;
 end;
$fn$;
revoke all on function public.upt_complete_event_onboarding_step(uuid,text) from public,anon;
grant execute on function public.upt_complete_event_onboarding_step(uuid,text) to authenticated;

create or replace function public.upt_event_onboarding_status(p_event uuid)
returns jsonb language sql stable security definer
set search_path='pg_catalog','public'
as $fn$
 select jsonb_build_object(
   'required',coalesce(e.onboarding_required,true),
   'completed',p.completed,
   'completedCount',p.completed_count,
   'requiredCount',7,
   'briefingsCurrent',upt_private.event_onboarding_briefing_cutoff(e.id,(select auth.uid())) is not null,
   'ready',not coalesce(e.onboarding_required,true) or coalesce(p.ready,false)
 )
 from public.events e
 cross join lateral (
   select coalesce(jsonb_agg(s.step order by s.completed_at,s.step),'[]'::jsonb) completed,
          count(*) completed_count,
          bool_or(s.step='confirmed') ready
   from upt_private.event_onboarding_current_steps(e.id,(select auth.uid())) s
 ) p
 where e.id=p_event and public.upt_is_approved()
   and (
     public.upt_is_admin((select auth.uid()))
     or exists(select 1 from public.event_members em where em.event_id=e.id and em.user_id=(select auth.uid()))
     or exists(select 1 from public.shifts s where s.event_id=e.id and s.user_id=(select auth.uid()) and s.status<>'cancelled')
   );
$fn$;
revoke all on function public.upt_event_onboarding_status(uuid) from public,anon;
grant execute on function public.upt_event_onboarding_status(uuid) to authenticated;

create or replace function upt_private.require_event_onboarding_before_checkin()
returns trigger language plpgsql security definer set search_path='pg_catalog','public'
as $fn$
begin
 if exists(select 1 from public.feature_rollouts fr where fr.feature_key='eventOnboarding' and fr.enabled)
   and exists(select 1 from public.events e where e.id=new.event_id and e.onboarding_required=true)
   and not exists(
     select 1 from upt_private.event_onboarding_current_steps(new.event_id,new.user_id) s where s.step='confirmed'
   )
 then raise exception 'Rond eerst de evenement-onboarding af.'; end if;
 return new;
end;
$fn$;
revoke all on function upt_private.require_event_onboarding_before_checkin() from public,anon,authenticated;

notify pgrst,'reload schema';
