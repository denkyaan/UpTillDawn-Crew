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

-- Reuse the shared notification path; do not extend permissions or create cron jobs.
create or replace function upt_private.emit_automation_notification(
  p_rule text,
  p_dedupe text,
  p_user uuid,
  p_title text,
  p_body text,
  p_link text,
  p_kind text,
  p_context jsonb default '{}'::jsonb
)
returns boolean
language plpgsql
security definer
set search_path='pg_catalog','public','upt_private'
as $$
declare v_id uuid;
begin
  if not upt_private.automation_enabled(p_rule,true) then return false; end if;

  -- Opt out stale/unapproved recipients before consuming the dedupe key.
  if not exists(
    select 1 from public.profiles p where p.id=p_user and p.approved=true
      and not coalesce(p.account_blocked,false)
  ) then return false; end if;

  insert into upt_private.automation_deliveries(automation_key,dedupe_key,user_id,context)
  values(p_rule,p_dedupe,p_user,coalesce(p_context,'{}'::jsonb))
  on conflict(automation_key,dedupe_key,user_id) do nothing
  returning id into v_id;

  if v_id is null then return false; end if;

  insert into public.crew_notifications(user_id,title,body,link,kind)
  values(p_user,p_title,p_body,p_link,p_kind);

  update public.automation_rules
  set last_run_at=now()
  where automation_key=p_rule;

  return true;
end;
$$;
revoke all on function upt_private.emit_automation_notification(text,text,uuid,text,text,text,text,jsonb) from public,anon,authenticated;

create or replace function upt_private.refresh_admin_workflow_automations()
returns integer
language plpgsql
security definer
set search_path='pg_catalog','public','upt_private','auth'
as $$
declare
  v_row record;
  v_admin record;
  v_created integer:=0;
  v_delay integer;
  v_minutes integer;
  v_stage integer;
  v_blockers text[];
begin
  if upt_private.automation_enabled('account_approval_reminder',true) then
    v_delay:=upt_private.automation_int('account_approval_reminder','delay_minutes',60);
    for v_row in
      select p.id,p.full_name
      from public.profiles p
      join auth.users au on au.id=p.id
      where p.approved=false
        and coalesce(p.account_blocked,false)=false
        and au.email_confirmed_at<=now()-make_interval(mins=>v_delay)
    loop
      for v_admin in select p.id from public.profiles p where p.approved=true and public.upt_is_admin(p.id)
      loop
        if upt_private.emit_automation_notification(
          'account_approval_reminder',
          'approval:'||v_row.id::text||':'||to_char(current_date,'YYYY-MM-DD'),
          v_admin.id,
          'Account wacht op goedkeuring',
          coalesce(v_row.full_name,'Nieuwe gebruiker')||' wacht nog op accountgoedkeuring.',
          '/personnel?user='||v_row.id::text||'&focus=approval',
          'account_approval_reminder',
          jsonb_build_object('userId',v_row.id)
        ) then v_created:=v_created+1; end if;
      end loop;
    end loop;
  end if;

  if upt_private.automation_enabled('event_readiness',true) then
    for v_row in
      select e.id,e.name,e.start_at
      from public.events e
      where e.status<>'archived'
        and e.start_at>now()
        and e.start_at<=now()+interval '72 hours'
    loop
      v_blockers:=array[]::text[];
      if exists(
        select 1 from public.workplaces w
        where w.event_id=v_row.id and w.is_active=true
          and not exists(select 1 from public.responsible_assignments ra where ra.event_id=v_row.id and ra.workplace_id=w.id)
      ) then v_blockers:=array_append(v_blockers,'verantwoordelijke ontbreekt'); end if;

      if exists(
        select 1 from public.workplaces w
        where w.event_id=v_row.id and w.is_active=true
          and not exists(select 1 from public.briefings b where b.event_id=v_row.id and (b.workplace_id=w.id or b.workplace_id is null))
      ) then v_blockers:=array_append(v_blockers,'briefing ontbreekt'); end if;

      if exists(
        select 1 from public.workplaces w
        where w.event_id=v_row.id and w.is_active=true
          and not exists(select 1 from public.operational_checklists c where c.event_id=v_row.id and c.workplace_id=w.id and c.kind='opening')
      ) then v_blockers:=array_append(v_blockers,'openingchecklist ontbreekt'); end if;

      if exists(
        select 1
        from public.workplaces w
        where w.event_id=v_row.id and w.is_active=true and w.minimum_staff>0
          and (
            select count(distinct s.user_id)
            from public.shifts s
            where s.event_id=v_row.id and s.workplace_id=w.id
              and s.status<>'cancelled'
              and coalesce(s.response_status,'pending')<>'declined'
              and s.scheduled_start<=(select end_at from public.events where id=v_row.id)
              and s.scheduled_end>=v_row.start_at
          )<w.minimum_staff
      ) then v_blockers:=array_append(v_blockers,'personeelsdekking onder minimum'); end if;

      if cardinality(v_blockers)>0 then
        v_minutes:=greatest(0,floor(extract(epoch from(v_row.start_at-now()))/60)::integer);
        v_stage:=case when v_minutes<=60 then 60 when v_minutes<=360 then 360 when v_minutes<=1440 then 1440 else 4320 end;
        for v_admin in select p.id from public.profiles p where p.approved=true and public.upt_is_admin(p.id)
        loop
          if upt_private.emit_automation_notification(
            'event_readiness',
            'readiness:'||v_row.id::text||':'||v_stage::text,
            v_admin.id,
            'Event readiness vereist aandacht',
            v_row.name||': '||array_to_string(v_blockers,', ')||'.',
            '/events/'||v_row.id::text||'/command',
            'event_readiness',
            jsonb_build_object('eventId',v_row.id,'stageMinutes',v_stage,'blockers',v_blockers)
          ) then v_created:=v_created+1; end if;
        end loop;
      end if;
    end loop;
  end if;

  if upt_private.automation_enabled('event_close_ready',true) then
    for v_row in
      select e.id,e.name
      from public.events e
      where e.end_at<=now()
        and e.status not in('closed','archived')
        and not exists(select 1 from public.work_sessions ws where ws.event_id=e.id and ws.ended_at is null)
        and not exists(select 1 from public.operational_checklists c where c.event_id=e.id and c.kind='closing' and c.status<>'completed')
        and not exists(select 1 from public.incidents i where i.event_id=e.id and coalesce(i.status,'')<>'resolved' and i.resolved_at is null)
        and not exists(select 1 from public.inventory_items i where i.event_id=e.id and i.is_active=true and (i.missing_quantity>0 or i.damaged_quantity>0))
    loop
      for v_admin in select p.id from public.profiles p where p.approved=true and public.upt_is_admin(p.id)
      loop
        if upt_private.emit_automation_notification(
          'event_close_ready',
          'close-ready:'||v_row.id::text,
          v_admin.id,
          'Evenement klaar om af te sluiten',
          v_row.name||' heeft geen openstaande afsluitblokkades meer.',
          '/events/'||v_row.id::text||'/command',
          'event_close_ready',
          jsonb_build_object('eventId',v_row.id)
        ) then v_created:=v_created+1; end if;
      end loop;
    end loop;
  end if;

  if upt_private.automation_enabled('open_task_shift_reminder',true) then
    v_delay:=upt_private.automation_int('open_task_shift_reminder','delay_minutes',30);
    for v_row in
      select distinct ta.id as assignment_id,ta.user_id,t.title,t.event_id,t.workplace_id,s.id as shift_id
      from public.task_assignments ta
      join public.tasks t on t.id=ta.task_id
      join public.shifts s on s.user_id=ta.user_id and s.event_id=t.event_id
        and (t.workplace_id is null or s.workplace_id=t.workplace_id)
      where ta.status in('NOT STARTED','IN PROGRESS')
        and not t.promotion_only
        and s.status<>'cancelled'
        and coalesce(s.response_status,'pending')<>'declined'
        and s.scheduled_start>now()
        and s.scheduled_start<=now()+make_interval(mins=>v_delay)
    loop
      if upt_private.emit_automation_notification(
        'open_task_shift_reminder',
        'task-shift:'||v_row.assignment_id::text||':'||v_row.shift_id::text,
        v_row.user_id,
        'Open taak voor je shift',
        'Nog open: '||v_row.title||'.',
        '/tasks?event='||v_row.event_id::text||coalesce('&workplace='||v_row.workplace_id::text,''),
        'task_shift_reminder',
        jsonb_build_object('eventId',v_row.event_id,'workplaceId',v_row.workplace_id,'assignmentId',v_row.assignment_id,'shiftId',v_row.shift_id)
      ) then v_created:=v_created+1; end if;
    end loop;
  end if;

  return v_created;
end;
$$;
revoke all on function upt_private.refresh_admin_workflow_automations() from public,anon,authenticated;

create or replace function upt_private.refresh_staff_operational_automations()
returns integer
language plpgsql
security definer
set search_path='pg_catalog','public','upt_private'
as $$
declare v_row record; v_created integer:=0;
begin
 if not upt_private.automation_enabled('staff_ops_watch',true) then return 0; end if;

 for v_row in
   select distinct ta.user_id,t.id,t.event_id,t.workplace_id,t.title
   from public.task_assignments ta
   join public.tasks t on t.id=ta.task_id
   join public.profiles p on p.id=ta.user_id and p.approved=true
   join public.events e on e.id=t.event_id
   where lower(coalesce(t.status,'')) not in('completed','cancelled')
     and not t.promotion_only
     and ta.status in('NOT STARTED','IN PROGRESS')
     and now() between e.start_at and e.end_at
     and coalesce(e.status,'')<>'archived'
     and exists(
       select 1 from public.shifts s
       where s.user_id=ta.user_id and s.event_id=t.event_id
         and s.status<>'cancelled'
         and coalesce(s.response_status,'pending')<>'declined'
         and (t.workplace_id is null or s.workplace_id=t.workplace_id)
     )
 loop
   if upt_private.emit_automation_notification(
     'staff_ops_watch','own-task:'||v_row.id::text,v_row.user_id,
     'Je hebt een open taak',coalesce(nullif(v_row.title,''),'Bekijk je open taak.'),
     '/tasks?event='||v_row.event_id::text,
     'staff_ops_watch',
     jsonb_build_object('type','own-task','eventId',v_row.event_id,'workplaceId',v_row.workplace_id,'taskId',v_row.id)
   ) then v_created:=v_created+1; end if;
 end loop;

 for v_row in
   select distinct s.user_id,s.id as shift_id,s.event_id,s.workplace_id,b.id as briefing_id
   from public.shifts s
   join public.profiles p on p.id=s.user_id and p.approved=true
   join public.events e on e.id=s.event_id and coalesce(e.status,'')<>'archived'
   join public.briefings b on b.event_id=s.event_id
     and b.required=true and (b.workplace_id is null or b.workplace_id=s.workplace_id)
   where s.status<>'cancelled'
     and coalesce(s.response_status,'pending')<>'declined'
     and s.scheduled_start>now() and s.scheduled_start<=now()+interval '2 hours'
     and not exists(
       select 1 from public.briefing_acknowledgements ba
       where ba.briefing_id=b.id and ba.user_id=s.user_id and ba.version=b.version
     )
 loop
   if upt_private.emit_automation_notification(
     'staff_ops_watch','briefing:'||v_row.shift_id::text||':'||v_row.briefing_id::text,v_row.user_id,
     'Briefing nog bevestigen','Lees en bevestig je verplichte briefing vóór je shift.',
     '/briefings?event='||v_row.event_id::text,
     'staff_ops_watch',
     jsonb_build_object('type','briefing','eventId',v_row.event_id,'workplaceId',v_row.workplace_id,'shiftId',v_row.shift_id,'briefingId',v_row.briefing_id)
   ) then v_created:=v_created+1; end if;
 end loop;

 return v_created;
end;
$$;

revoke all on function upt_private.refresh_staff_operational_automations() from public,anon,authenticated;

-- Cron has no signed caller. Select active recipients from trusted rows and
-- the current role/window; never call the self-bound authorization RPC as a
-- different user or introduce a second exposed identity-check function.
create or replace function upt_private.refresh_responsible_operational_automations()
returns integer
language plpgsql
security definer
set search_path='pg_catalog','public','upt_private'
as $$
declare
 v_row record;
 v_lead record;
 v_created integer:=0;
begin
 if not upt_private.automation_enabled('responsible_ops_watch',true) then return 0; end if;

 for v_row in
   select
     i.id,
     i.event_id,
     i.workplace_id,
     coalesce(nullif(i.message,''),nullif(i.description,''),'Open incident') as incident_text
   from public.incidents i
   join public.events e on e.id=i.event_id
   where i.resolved_at is null
     and lower(coalesce(i.status,''))<>'resolved'
     and coalesce(e.status,'')<>'archived'
     and now() between e.start_at and e.end_at
     and i.workplace_id is not null
 loop
   for v_lead in
     select distinct ra.user_id
     from public.responsible_assignments ra
     join public.profiles p on p.id=ra.user_id and p.approved=true
     where ra.event_id=v_row.event_id and ra.workplace_id=v_row.workplace_id
       and public.upt_effective_role(ra.user_id)='responsible_lead'
   loop
     if upt_private.emit_automation_notification(
       'responsible_ops_watch','incident:'||v_row.id::text,v_lead.user_id,
       'Open incident op jouw werkplek',v_row.incident_text,
       '/incidents?event='||v_row.event_id::text||'&workplace='||v_row.workplace_id::text
         ||'&incident='||v_row.id::text||'#incident-'||v_row.id::text,
       'responsible_ops_watch',
       jsonb_build_object('type','incident','eventId',v_row.event_id,'workplaceId',v_row.workplace_id,'incidentId',v_row.id)
     ) then v_created:=v_created+1; end if;
   end loop;
 end loop;

 for v_row in
   select t.id,t.event_id,t.workplace_id,t.title
   from public.tasks t
   join public.events e on e.id=t.event_id
   where t.workplace_id is not null
     and lower(coalesce(t.status,'')) not in('completed','cancelled')
     and coalesce(e.status,'')<>'archived'
     and now() between e.start_at and e.end_at
 loop
   for v_lead in
     select distinct ra.user_id
     from public.responsible_assignments ra
     join public.profiles p on p.id=ra.user_id and p.approved=true
     where ra.event_id=v_row.event_id and ra.workplace_id=v_row.workplace_id
       and public.upt_effective_role(ra.user_id)='responsible_lead'
   loop
     if upt_private.emit_automation_notification(
       'responsible_ops_watch','task-open:'||v_row.id::text,v_lead.user_id,
       'Taak vraagt opvolging',coalesce(nullif(v_row.title,''),'Een open taak op jouw werkplek vraagt opvolging.'),
       '/tasks?event='||v_row.event_id::text||'&workplace='||v_row.workplace_id::text
         ||'&task='||v_row.id::text||'#task-'||v_row.id::text,
       'responsible_ops_watch',
       jsonb_build_object('type','task-open','eventId',v_row.event_id,'workplaceId',v_row.workplace_id,'taskId',v_row.id)
     ) then v_created:=v_created+1; end if;
   end loop;
 end loop;

 for v_row in
   select h.id,h.event_id,h.workplace_id,h.incoming_responsible_id
   from upt_private.shift_handovers h
   join public.events e on e.id=h.event_id
   join public.profiles p on p.id=h.incoming_responsible_id and p.approved=true
   where h.status='ready' and h.incoming_responsible_id is not null
     and h.ready_at<=now()-interval '10 minutes'
     and coalesce(e.status,'')<>'archived'
     and public.upt_effective_role(h.incoming_responsible_id)='responsible_lead'
     and exists (
       select 1 from public.responsible_assignments ra
       where ra.event_id=h.event_id and ra.workplace_id=h.workplace_id and ra.user_id=h.incoming_responsible_id
     )
 loop
   if upt_private.emit_automation_notification(
     'responsible_ops_watch','handover-ready:'||v_row.id::text,v_row.incoming_responsible_id,
     'Werkplekoverdracht wacht op jou','Een klaargezette overdracht wacht nog op jouw acceptatie.',
     '/operations?handover='||v_row.id::text||'#handover-'||v_row.id::text,'responsible_ops_watch',
     jsonb_build_object('type','handover','eventId',v_row.event_id,'workplaceId',v_row.workplace_id,'handoverId',v_row.id)
   ) then v_created:=v_created+1; end if;
 end loop;

 return v_created;
end;
$$;

revoke all on function upt_private.refresh_responsible_operational_automations() from public,anon,authenticated;


-- Existing deadline schedule and dedupe key stay unchanged.
create or replace function upt_administration_private.run_deadline_notifications()
returns integer language plpgsql security definer set search_path='' as $$
declare v_count integer:=0;v_row record;v_locale text;
begin
 begin
  for v_row in
   insert into public.admin_obligation_notifications(obligation_id,user_id,due_at)
   select o.id,p.id,o.due_at from public.admin_operational_obligations o cross join public.profiles p
   where o.status not in ('completed','cancelled') and o.due_at<=now() and p.approved and not coalesce(p.account_blocked,false)
    and not exists(select 1 from public.admin_obligation_notifications n where n.obligation_id=o.id and n.user_id=p.id and n.due_at=o.due_at)
    and (p.role='admin' or exists(select 1 from public.portal_role_assignments a where a.user_id=p.id and a.portal='administration' and a.role='administrative_staff' and a.approved and a.revoked_at is null))
   order by o.due_at,o.id,p.id limit 500
   on conflict do nothing returning obligation_id,user_id
  loop
   select locale into v_locale from public.push_subscriptions where user_id=v_row.user_id order by updated_at desc limit 1;
   insert into public.crew_notifications(user_id,title,body,link,kind)
   select v_row.user_id,
    case v_locale when 'fr' then 'Échéance administrative' when 'en' then 'Administration deadline' when 'de' then 'Verwaltungsfrist' else 'Administratieve deadline' end,
    o.title,'/portals/administration/modules/'||o.kind||'?case='||o.id::text||'#administration-work-queue','administration_deadline'
   from public.admin_operational_obligations o where o.id=v_row.obligation_id;
   v_count:=v_count+1;
  end loop;
  if v_count>0 then insert into public.admin_automation_runs(delivered) values(v_count);end if;
 exception when others then
  insert into public.admin_automation_runs(error_code) values(sqlstate);
  return -1;
 end;
 return v_count;
end $$;
revoke all on function upt_administration_private.run_deadline_notifications() from public,anon,authenticated;
