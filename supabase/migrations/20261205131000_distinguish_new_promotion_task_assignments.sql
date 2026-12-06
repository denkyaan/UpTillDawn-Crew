-- Assignment audience is explicit on new writes. Leave pre-existing rows
-- untouched: a candidate assignment has no reliable provenance to infer.
alter table public.task_assignments
 add column portal_scope text check (portal_scope in ('event_operations','promotion'));

create function upt_private.set_task_assignment_portal_scope()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_task public.tasks%rowtype;
begin
 select * into v_task from public.tasks where id=new.task_id;
 if v_task.promotion_only then
  new.portal_scope:='promotion';
 elsif new.portal_scope='promotion' then
  perform upt_private.require_promotion_task_member(new.user_id);
 else
  new.portal_scope:='event_operations';
 end if;
 return new;
end;$$;
revoke all on function upt_private.set_task_assignment_portal_scope() from public,anon,authenticated;
create trigger upt_task_assignment_portal_scope
 before insert on public.task_assignments for each row
 execute function upt_private.set_task_assignment_portal_scope();

create function upt_private.assign_event_promotion_task(p_task uuid,p_user uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_task public.tasks%rowtype; v_id uuid; v_scope text;
begin
 perform upt_private.require_promotion_task_member(p_user);
 select * into v_task from public.tasks where id=p_task for share;
 if not found or v_task.event_id is null
  or not upt_private.event_operational(v_task.event_id)
  or not exists(select 1 from public.event_members where event_id=v_task.event_id and user_id=p_user)
  or (v_task.workplace_id is not null and not exists(
   select 1 from public.shifts where event_id=v_task.event_id and workplace_id=v_task.workplace_id
    and user_id=p_user and status<>'cancelled'))
 then raise exception 'Active event membership and required workplace assignment are required' using errcode='42501'; end if;
 insert into public.task_assignments(task_id,user_id,assigned_by,status,portal_scope)
 values(p_task,p_user,auth.uid(),'NOT STARTED','promotion')
 on conflict(task_id,user_id) do nothing returning id into v_id;
 if v_id is null then
  select id,portal_scope into v_id,v_scope from public.task_assignments where task_id=p_task and user_id=p_user for share;
  if v_id is null or v_scope is distinct from 'promotion' then
   raise exception 'Existing work assignment must be reviewed separately' using errcode='23505';
  end if;
  return v_id;
 end if;
 insert into public.upt_audit_logs(actor_id,action,entity_type,entity_id,metadata)
 values(auth.uid(),'TASK_ASSIGNED','task_assignment',v_id,jsonb_build_object('task_id',p_task,'user_id',p_user,'portal_scope','promotion'));
 return v_id;
end;$$;
create function public.upt_admin_assign_event_promotion_task(p_task uuid,p_user uuid)
returns uuid language sql security invoker set search_path='' as $$
 select upt_private.assign_event_promotion_task(p_task,p_user);
$$;
revoke all on function upt_private.assign_event_promotion_task(uuid,uuid),public.upt_admin_assign_event_promotion_task(uuid,uuid) from public,anon;
grant execute on function upt_private.assign_event_promotion_task(uuid,uuid),public.upt_admin_assign_event_promotion_task(uuid,uuid) to authenticated;

create or replace function upt_private.start_promotion_task(p_assignment uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_task public.tasks%rowtype; v_assignment public.task_assignments%rowtype; v_task_id uuid;
begin
 if auth.uid() is null or not upt_private.promotion_task_access() or public.upt_promotion_is_blocked() then
  raise exception 'Promotion access denied' using errcode='42501';
 end if;
 select task_id into v_task_id from public.task_assignments where id=p_assignment and user_id=auth.uid();
 select * into v_task from public.tasks where id=v_task_id for share;
 if not found then raise exception 'Assigned task not found' using errcode='42501'; end if;
 select * into v_assignment from public.task_assignments where id=p_assignment and user_id=auth.uid() for update;
 if not found or v_assignment.portal_scope='event_operations' or v_assignment.status not in ('NOT STARTED','IN PROGRESS') then
  raise exception 'Only open assigned promotion work can be started' using errcode='42501';
 end if;
 if v_task.event_id is not null and (
  not upt_private.event_operational(v_task.event_id)
  or not exists(select 1 from public.event_members where event_id=v_task.event_id and user_id=auth.uid())
  or (v_task.workplace_id is not null and not exists(select 1 from public.shifts where event_id=v_task.event_id
    and workplace_id=v_task.workplace_id and user_id=auth.uid() and status<>'cancelled'))
  or not public.upt_feature_allowed('tasks',v_task.event_id,v_task.workplace_id)
 ) then raise exception 'Event task access denied' using errcode='42501'; end if;
 if v_assignment.status='IN PROGRESS' and v_assignment.confirmed_at is not null then return p_assignment; end if;
 update public.task_assignments set status='IN PROGRESS',confirmed_at=clock_timestamp(),updated_at=clock_timestamp() where id=p_assignment;
 insert into public.upt_audit_logs(actor_id,action,entity_type,entity_id,metadata)
 values(auth.uid(),'PROMOTION_TASK_STARTED','task_assignment',p_assignment,jsonb_build_object('task_id',v_task.id));
 return p_assignment;
end;
$$;

create or replace function public.upt_notify_task_assignment()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_task public.tasks%rowtype;
begin
 select * into v_task from public.tasks where id=new.task_id;
 insert into public.crew_notifications(user_id,title,body,kind,link)
 values(new.user_id,'Nieuwe taak',v_task.title,'task',case when v_task.promotion_only or new.portal_scope='promotion' then '/portals/promotion/tasks' else '/tasks' end);
 return new;
end;
$$;
create or replace function public.upt_task_reconfirm_after_change()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if row(new.title,new.description,new.workplace_id) is distinct from row(old.title,old.description,old.workplace_id) then
  update public.task_assignments set confirmed_at=null,updated_at=now() where task_id=new.id;
  insert into public.crew_notifications(user_id,title,body,kind,link)
  select ta.user_id,'Taak gewijzigd — bevestig opnieuw',new.title,'task',
   case when new.promotion_only or ta.portal_scope='promotion' then '/portals/promotion/tasks' else '/tasks' end
  from public.task_assignments ta where ta.task_id=new.id;
 end if;
 return new;
end;
$$;

create or replace function upt_private.promotion_evidence_confirmation()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.task_assignments a join public.tasks t on t.id=a.task_id
  where a.id=new.assignment_id and (a.portal_scope='event_operations' or
   ((t.promotion_only or a.portal_scope='promotion') and a.confirmed_at is null))) then
  raise exception 'Only confirmed promotion work can receive promotion evidence' using errcode='42501';
 end if;
 return new;
end;
$$;
-- Only an explicit administrator review may classify an older assignment.
create function upt_private.classify_event_task_assignment(p_assignment uuid,p_scope text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_assignment public.task_assignments%rowtype; v_task public.tasks%rowtype;
begin
 if auth.uid() is null or not public.upt_is_admin() then
  raise exception 'Admin authorization required' using errcode='42501';
 end if;
 if p_scope is null or p_scope not in ('promotion','event_operations') then
  raise exception 'Unknown work scope' using errcode='22023';
 end if;
 select t.* into v_task from public.tasks t
  join public.task_assignments a on a.task_id=t.id where a.id=p_assignment for share of t;
 if not found or v_task.event_id is null or v_task.promotion_only then
  raise exception 'Only an unclassified event assignment can be reviewed' using errcode='42501';
 end if;
 select * into v_assignment from public.task_assignments where id=p_assignment and task_id=v_task.id for update;
 if not found or v_assignment.portal_scope is not null then
  raise exception 'Assignment already classified or unavailable' using errcode='23505';
 end if;
 if p_scope='promotion' then
  perform upt_private.require_promotion_task_member(v_assignment.user_id);
 elsif exists(select 1 from public.promotion_evidence where assignment_id=p_assignment) then
  raise exception 'Review the registered promotion evidence first' using errcode='42501';
 end if;
 update public.task_assignments set portal_scope=p_scope where id=p_assignment;
 insert into public.upt_audit_logs(actor_id,action,entity_type,entity_id,metadata)
 values(auth.uid(),'TASK_PORTAL_SCOPE_CLASSIFIED','task_assignment',p_assignment,jsonb_build_object('task_id',v_task.id,'portal_scope',p_scope));
 return p_assignment;
end;$$;
create function public.upt_admin_classify_event_task_assignment(p_assignment uuid,p_scope text)
returns uuid language sql security invoker set search_path='' as $$
 select upt_private.classify_event_task_assignment(p_assignment,p_scope);
$$;
revoke all on function upt_private.classify_event_task_assignment(uuid,text),public.upt_admin_classify_event_task_assignment(uuid,text) from public,anon;
grant execute on function upt_private.classify_event_task_assignment(uuid,text),public.upt_admin_classify_event_task_assignment(uuid,text) to authenticated;

create function public.upt_my_promotion_assignment_summary()
returns table(not_started integer,in_progress integer,unclassified integer)
language sql stable security invoker set search_path='' as $$
 select
  count(*) filter(where (a.portal_scope='promotion' or t.promotion_only) and a.status='NOT STARTED')::int,
  count(*) filter(where (a.portal_scope='promotion' or t.promotion_only) and a.status='IN PROGRESS')::int,
  count(*) filter(where a.portal_scope is null and not t.promotion_only and a.status in ('NOT STARTED','IN PROGRESS'))::int
 from public.task_assignments a join public.tasks t on t.id=a.task_id
 where a.user_id=auth.uid();
$$;
revoke all on function public.upt_my_promotion_assignment_summary() from public,anon;
grant execute on function public.upt_my_promotion_assignment_summary() to authenticated;
notify pgrst,'reload schema';
