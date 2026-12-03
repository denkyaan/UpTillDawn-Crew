-- Reuse the existing planning and timesheet workflows; do not approve,
-- assign, submit or pay anything on the user's behalf. Draft candidates
-- already on the event are preferred. Admission for new members stays FIFO;
-- a stronger preference may not skip the event waitlist.
create or replace function public.upt_generate_planning_recommendations(p_event uuid)
returns integer
language plpgsql
security definer
set search_path='pg_catalog','public','upt_private'
as $fn$
declare
  v_actor uuid:=auth.uid();
  v_event public.events%rowtype;
  v_workplace record;
  v_shortage integer;
  v_inserted integer:=0;
  v_count integer;
begin
  if v_actor is null or not public.upt_is_approved() or not public.upt_is_admin(v_actor) then
    raise exception 'Alleen admin kan planningvoorstellen genereren.';
  end if;

  select * into v_event from public.events where id=p_event for update;
  if not found or v_event.status='archived' then raise exception 'Evenement niet gevonden.'; end if;
  if now()>=v_event.end_at then raise exception 'Planningvoorstellen zijn alleen beschikbaar vóór het einde van het evenement.'; end if;

  update public.planning_recommendations
  set status='stale',updated_at=now()
  where event_id=p_event and status='proposed';

  for v_workplace in
    select w.id,w.name,w.target_staff,w.catalog_workplace_id
    from public.workplaces w
    where w.event_id=p_event and w.is_active=true and w.target_staff>0
    order by w.sort_order,w.name
  loop
    select greatest(0,v_workplace.target_staff-count(distinct s.user_id))::integer
    into v_shortage
    from public.shifts s
    where s.event_id=p_event
      and s.workplace_id=v_workplace.id
      and s.status<>'cancelled'
      and s.response_status<>'declined'
      and s.scheduled_start<=v_event.start_at
      and s.scheduled_end>=v_event.end_at;

    if v_shortage<=0 then continue; end if;

    insert into public.planning_recommendations(
      event_id,workplace_id,recommended_user_id,role_name,scheduled_start,scheduled_end,
      score,reasons,status,created_by
    )
    select
      p_event,
      v_workplace.id,
      ranked.user_id,
      'Personeel',
      v_event.start_at,
      v_event.end_at,
      ranked.score,
      jsonb_build_object(
        'availability','confirmed',
        'previousWorkplaceShifts',ranked.previous_workplace_shifts,
        'targetShortage',v_shortage,
        'preferredWorkplace',ranked.preferred_workplace
      ),
      'proposed',
      v_actor
    from (
      select
        ea.user_id,
        count(history.id)::integer as previous_workplace_shifts,
        coalesce(p.preferred_workplace_id=v_workplace.catalog_workplace_id,false) as preferred_workplace,
        (100 + least(100,count(history.id)::integer*10)
          + case when p.preferred_workplace_id=v_workplace.catalog_workplace_id then 101 else 0 end)::integer as score,
        row_number() over(order by
          (admitted.user_id is not null) desc,
          case when admitted.user_id is null then ea.queue_joined_at end asc nulls last,
          case when admitted.user_id is null then ea.user_id end asc nulls last,
          coalesce(p.preferred_workplace_id=v_workplace.catalog_workplace_id,false) desc,
          count(history.id) desc,coalesce(p.full_name,''),ea.user_id
        ) as rn
      from public.event_availability ea
      join public.profiles p on p.id=ea.user_id and p.approved=true and not coalesce(p.account_blocked,false)
      left join public.event_members admitted on admitted.event_id=p_event and admitted.user_id=ea.user_id
      left join public.shifts history
        on history.user_id=ea.user_id
       and history.workplace_id=v_workplace.id
       and history.event_id<>p_event
       and history.status<>'cancelled'
      where ea.event_id=p_event
        and ea.response='can'
        and (ea.available_from is null or ea.available_from<=v_event.start_at)
        and (ea.available_until is null or ea.available_until>=v_event.end_at)
        and not exists (
          select 1
          from public.shifts other
          where other.user_id=ea.user_id
            and other.status<>'cancelled'
            and other.response_status<>'declined'
            and other.scheduled_start<v_event.end_at
            and other.scheduled_end>v_event.start_at
        )
      group by ea.user_id,p.full_name,p.preferred_workplace_id,ea.queue_joined_at,admitted.user_id
    ) ranked
    where ranked.rn<=v_shortage;

    get diagnostics v_count=row_count;
    v_inserted:=v_inserted+v_count;
  end loop;

  insert into public.upt_audit_logs(actor_id,action,entity_type,entity_id,metadata)
  values(v_actor,'planning.recommendations.generated','event',p_event,jsonb_build_object('count',v_inserted));

  return v_inserted;
end;
$fn$;

revoke all on function public.upt_generate_planning_recommendations(uuid) from public,anon;
grant execute on function public.upt_generate_planning_recommendations(uuid) to authenticated;

-- Continue using the same transactional in-app automation, but send staff
-- submissions to the right scoped queue and only to active entitled recipients.
create or replace function public.upt_notify_administration_timesheet()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
 if new.status = 'submitted' and (tg_op = 'INSERT' or old.status is distinct from 'submitted') then
   insert into public.crew_notifications(user_id,title,body,link,kind)
   select distinct a.user_id, 'Werkstaat ingediend', 'Een werkstaat wacht op administratieve controle.',
     '/portals/administration/timesheets?event='||new.event_id::text||'&status=submitted', 'timesheet'
   from public.portal_role_assignments a
   join public.profiles p on p.id = a.user_id
   where a.portal = 'administration'
     and a.approved = true and a.revoked_at is null
     and p.approved and not coalesce(p.account_blocked,false)
     and (a.role = 'administrative_staff' or p.role = 'admin');
 end if;
 return new;
end $$;

revoke execute on function public.upt_notify_administration_timesheet() from public, anon, authenticated;

-- An older Main can have the timesheet read policy but not the original
-- intake function or trigger. Install precisely this automation if absent.
-- Never overwrite, re-enable, or duplicate an unexpected trigger.
do $attach_timesheet_intake$
declare
 v_trigger pg_catalog.pg_trigger%rowtype;
 v_status_attribute smallint;
begin
 select t.* into v_trigger
 from pg_catalog.pg_trigger t
 where t.tgrelid='public.timesheets'::regclass
   and t.tgname='upt_notify_administration_timesheet'
   and not t.tgisinternal;

 if not found then
  create trigger upt_notify_administration_timesheet after insert or update of status
   on public.timesheets for each row execute function public.upt_notify_administration_timesheet();
 else
  select a.attnum into strict v_status_attribute
  from pg_catalog.pg_attribute a where a.attrelid=v_trigger.tgrelid
   and a.attname='status' and not a.attisdropped;
  if v_trigger.tgfoid is distinct from 'public.upt_notify_administration_timesheet()'::regprocedure::oid
     or v_trigger.tgtype<>21
     or v_trigger.tgattr::text is distinct from v_status_attribute::text
     or v_trigger.tgenabled not in ('O','A') then
   raise exception 'Unexpected existing timesheet intake trigger';
  end if;
 end if;
end
$attach_timesheet_intake$;
