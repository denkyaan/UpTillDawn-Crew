-- Administration access comes directly from active leadership; it never
-- promotes deputies to permanent Admin or expands their final approval rights.
-- There are no changes to existing rows during installation.
create or replace function upt_private.administration_leadership(p_user uuid)
returns boolean language sql stable security definer set search_path=''
as $leadership$
 select exists(
  select 1 from public.upt_organization_leadership l
  where l.user_id=p_user and l.slot in ('head','left_hand','right_hand')
 ) and not upt_private.is_app_owner(p_user)
$leadership$;
revoke all on function upt_private.administration_leadership(uuid) from public,anon,authenticated;

create or replace function upt_private.administration_active_recipient(p_user uuid)
returns boolean language sql stable security definer set search_path=''
as $leadership$
 select exists(
  select 1 from public.profiles p where p.id=p_user and p.approved is true
    and not coalesce(p.account_blocked,false) and not upt_private.is_app_owner(p.id)
    and (p.role='admin' or upt_private.administration_leadership(p.id) or exists(
      select 1 from public.portal_role_assignments a where a.user_id=p.id
        and a.portal='administration' and a.role='administrative_staff'
        and a.approved is true and a.revoked_at is null
    ))
 )
$leadership$;
revoke all on function upt_private.administration_active_recipient(uuid) from public,anon,authenticated;

create or replace function public.upt_can_manage_administration()
returns boolean language sql stable security definer set search_path=''
as $leadership$
 select public.upt_is_approved() and (
  public.upt_is_admin() or upt_private.administration_active_recipient((select auth.uid()))
 )
$leadership$;
revoke all on function public.upt_can_manage_administration() from public,anon;
grant execute on function public.upt_can_manage_administration() to authenticated;

-- This remains a signed self lookup. The derived entitlement is a returned
-- row only; nothing is inserted into portal_role_assignments.
create or replace function public.upt_my_portal_assignments()
returns table(portal text,role text,approved boolean,revoked_at timestamptz)
language sql stable security definer set search_path=''
as $leadership$
 with actor as (
  select p.id from public.profiles p
  where p.id=(select auth.uid()) and p.approved is true and not coalesce(p.account_blocked,false)
 )
 select a.portal,a.role,a.approved,a.revoked_at from public.portal_role_assignments a join actor on actor.id=a.user_id
 union all
 select 'administration','administrative_staff',true,null::timestamptz
 from actor where upt_private.administration_leadership(actor.id) and not exists(
  select 1 from public.portal_role_assignments a where a.user_id=actor.id and a.portal='administration'
   and a.role in ('administrative_staff','admin') and a.approved is true and a.revoked_at is null
 )
$leadership$;
revoke all on function public.upt_my_portal_assignments() from public,anon;
grant execute on function public.upt_my_portal_assignments() to authenticated;


create or replace function public.upt_leadership_assign(p_slot text,p_user uuid)
returns jsonb language plpgsql security definer set search_path='pg_catalog' as $$
declare
 v_actor uuid:=auth.uid();
 v_head uuid;
 v_old_user uuid;
 v_old_grant boolean:=false;

begin
 if v_actor is null or p_slot is null or p_slot not in ('head','left_hand','right_hand') then
  raise exception 'Invalid leadership request' using errcode='22023';
 end if;
 if public.upt_is_approved() is not true and not upt_private.is_app_owner(v_actor) then
  raise exception 'Active leadership approval required' using errcode='42501';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('uptilldawn-one-head-leadership'));
 select l.user_id into v_head from public.upt_organization_leadership l where l.slot='head' for update;
 if v_head is null then
   if p_slot<>'head' or not public.upt_is_admin(v_actor)
     or (p_user is distinct from v_actor and not upt_private.is_app_owner(v_actor))
   then raise exception 'The initial Head must claim their own existing Admin account' using errcode='42501'; end if;
 elsif v_actor<>v_head and not upt_private.is_app_owner(v_actor) then
   raise exception 'Only Head Admin may manage the leadership team' using errcode='42501';
 end if;
 if p_slot='head' and p_user is null then
   raise exception 'Transfer Head before removing it' using errcode='22023';
 end if;
 if p_user is not null and upt_private.is_app_owner(p_user) then
   raise exception 'Maker/Owner cannot occupy an operational leadership slot' using errcode='42501';
 end if;
 if p_user is not null and not exists (
   select 1 from public.profiles p where p.id=p_user and p.approved=true
   and not coalesce(p.account_blocked,false)
 ) then raise exception 'Select an approved, active account' using errcode='22023'; end if;
 if p_slot<>'head' and p_user=v_head then
   raise exception 'Head cannot also be a delegate' using errcode='22023'; end if;
 if p_slot='head' and exists (
  select 1 from public.upt_organization_leadership l where l.user_id=p_user and l.slot<>'head'
 ) then raise exception 'Reassign a deputy slot before Head transfer' using errcode='23505'; end if;

 select l.user_id,l.managed_portal_grant into v_old_user,v_old_grant
 from public.upt_organization_leadership l where l.slot=p_slot for update;

 if p_slot='head' then
   insert into public.upt_organization_leadership(slot,user_id,assigned_by)
    values('head',p_user,v_actor)
    on conflict(slot) do update set user_id=excluded.user_id,assigned_by=v_actor,assigned_at=now();
   -- SECURITY DEFINER runs with the same enforced profile audit triggers.
   -- Keep the acting Head an Admin until every other profile is updated.
   update public.profiles set role='admin' where id=p_user and role<>'admin';
   update public.profiles set role='staff'
    where role='admin' and id<>p_user and id<>v_actor;
   if v_actor<>p_user then
     update public.profiles set role='staff' where id=v_actor and role='admin';
   end if;
 else
   if p_user is not null and exists(
    select 1 from public.profiles where id=p_user and role='admin'
   ) then raise exception 'Deputies cannot retain full Admin role' using errcode='22023'; end if;
   if v_old_user is distinct from p_user and v_old_grant then
     update public.portal_role_assignments
     set approved=false,approved_by=null,approved_at=null,revoked_at=now()
     where user_id=v_old_user and portal='administration'
      and role='administrative_staff' and approved=true and revoked_at is null;
   end if;
   if p_user is null then
     delete from public.upt_organization_leadership where slot=p_slot;
   else
     -- The leadership slot itself is sufficient; do not generate a portal grant.
     insert into public.upt_organization_leadership
       (slot,user_id,assigned_by,managed_portal_grant)
     values(p_slot,p_user,v_actor,false)
     on conflict(slot) do update
       set user_id=excluded.user_id,assigned_by=excluded.assigned_by,
           assigned_at=now(),
           managed_portal_grant=case
             when public.upt_organization_leadership.user_id=excluded.user_id
             then public.upt_organization_leadership.managed_portal_grant
             else false end;
   end if;
 end if;
 insert into public.upt_audit_logs(actor_id,action,entity_type,entity_id,metadata)
 values(v_actor,'ORGANIZATION_LEADERSHIP_CHANGED','leadership_slot',
   coalesce(p_user,v_old_user,v_actor),
   jsonb_build_object('slot',p_slot,'previous',v_old_user,'assigned',p_user));
 return jsonb_build_object('slot',p_slot,'userId',p_user,'headId',
   (select user_id from public.upt_organization_leadership where slot='head'));
end;
$$;

create or replace function public.upt_admin_set_two_personnel_roles(
 p_user uuid,p_role_one text,p_role_two text,p_confirm_head boolean default false
) returns jsonb language plpgsql security definer set search_path='pg_catalog' as $$
declare
 v_actor uuid:=auth.uid();
 v_head uuid;
 v_existing_head uuid;
 v_old_left uuid;
 v_old_right uuid;
 v_old_user uuid;
 v_portal text;
 v_role text;
 v_want boolean;
 v_current_role text;
 v_slot text;
 v_selected text[];
begin
 if v_actor is null or not public.upt_is_admin(v_actor) or not public.upt_is_approved()
 then raise exception 'Admin approval required' using errcode='42501';end if;
 if p_role_two='none' or p_role_two='' then p_role_two:=null;end if;
 if p_user is not null and upt_private.is_app_owner(p_user) then
  raise exception 'Maker/Owner is not an assignable personnel role' using errcode='42501';end if;
 if p_user is null or p_role_one is null or p_role_one not in
   ('staff','responsible_lead','promotion','administration','head','left_hand','right_hand')
 or (p_role_two is not null and p_role_two not in
   ('staff','responsible_lead','promotion','administration','head','left_hand','right_hand'))
 or p_role_one=p_role_two
 then raise exception 'Invalid two-role selection' using errcode='22023';end if;
 -- SQL ANY over an optional NULL would make a removal check unknown.
 v_selected:=array_remove(array[p_role_one,p_role_two],null);
 if ('staff'=any(v_selected) and 'responsible_lead'=any(v_selected))
 or (select count(*) from unnest(v_selected) as selected(role)
     where role in ('head','left_hand','right_hand'))>1
 or ('administration'=any(v_selected) and
    (select count(*) from unnest(v_selected) as selected(role)
      where role in ('head','left_hand','right_hand'))>0)
 then raise exception 'Conflicting or redundant roles' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('uptilldawn-one-head-leadership'));
 perform 1 from public.profiles where id=p_user and approved and not account_blocked for update;
 if not found then raise exception 'Only approved active personnel can receive roles' using errcode='22023';end if;
 select role into v_current_role from public.profiles where id=p_user;
 select user_id into v_head from public.upt_organization_leadership where slot='head' for update;
 if v_head=p_user and not ('head'=any(v_selected))
 then raise exception 'Transfer Head Admin before changing their Head role' using errcode='23514';end if;
 if 'head'=any(v_selected) and v_head is distinct from p_user then
  if not coalesce(p_confirm_head,false) then
   raise exception 'Explicit confirmation required for Head Admin transfer' using errcode='22023';end if;
  if v_head is null and p_user<>v_actor and not upt_private.is_app_owner(v_actor) then
   raise exception 'Only the existing Admin may claim Head on their own account' using errcode='42501';end if;
  select user_id into v_old_user from public.upt_organization_leadership where slot='left_hand' and user_id=p_user;
  if v_old_user is not null then perform public.upt_leadership_assign('left_hand',null);end if;
  select user_id into v_old_user from public.upt_organization_leadership where slot='right_hand' and user_id=p_user;
  if v_old_user is not null then perform public.upt_leadership_assign('right_hand',null);end if;
  perform public.upt_leadership_assign('head',p_user);
  if v_head is not null then
   update public.upt_personnel_role_slots
    set role_one=case when role_one='head' then 'staff' else role_one end,
        role_two=case when role_two='head' or (role_one='head' and role_two='staff') then null else role_two end,
        updated_by=v_actor,updated_at=now()
    where user_id=v_head;
  end if;
 end if;

 for v_slot in select unnest(array['left_hand','right_hand']) loop
  select user_id into v_old_user from public.upt_organization_leadership where slot=v_slot;
  v_want=v_slot=any(v_selected);
  if v_old_user=p_user and not v_want then
   perform public.upt_leadership_assign(v_slot,null);
  elsif v_want and v_old_user is distinct from p_user then
   if v_head is null then raise exception 'Head Admin must be claimed first' using errcode='22023';end if;
   perform public.upt_leadership_assign(v_slot,p_user);
   if v_old_user is not null then
    update public.upt_personnel_role_slots
     set role_one=case when role_one=v_slot then 'staff' else role_one end,
         role_two=case when role_two=v_slot then null else role_two end,
         updated_by=v_actor,updated_at=now()
     where user_id=v_old_user;
   end if;
  end if;
 end loop;

 if 'head'=any(v_selected) then
   -- Head assignment already promotes its profile to Admin.
   if not exists(select 1 from public.upt_organization_leadership where slot='head' and user_id=p_user)
    then raise exception 'Head assignment did not persist' using errcode='23514';end if;
 elsif v_current_role='admin' and v_head is null then
   -- No legacy Admin loses authority before a confirmed Head claim.
   raise exception 'Claim Head Admin before changing a legacy Admin account' using errcode='23514';
 else
   update public.profiles set role=case when 'responsible_lead'=any(v_selected)
     then 'responsible_lead' else 'staff' end
    where id=p_user and role is distinct from case when 'responsible_lead'=any(v_selected)
     then 'responsible_lead' else 'staff' end;
 end if;

 -- Leadership already opens Administration. Preserve any independent staff grant while a deputy is assigned.
 for v_portal,v_role in
   select * from (values
    ('events','event_staff'),('events','event_responsible'),
    ('promotion','promoter'),('administration','administrative_staff')
   ) as available(portal,role)
 loop
  if v_role='administrative_staff' and ('left_hand'=any(v_selected) or 'right_hand'=any(v_selected)) then
   continue;
  end if;
  v_want:=case
    when v_role='event_staff' then 'staff'=any(v_selected)
    when v_role='event_responsible' then 'responsible_lead'=any(v_selected)
    when v_role='promoter' then 'promotion'=any(v_selected)
    else 'administration'=any(v_selected)
  end;
  if v_want then
   insert into public.portal_role_assignments(user_id,portal,role,approved,approved_by,approved_at,revoked_at)
   values(p_user,v_portal,v_role,true,v_actor,now(),null)
   on conflict(user_id,portal,role) do update
    set approved=true,approved_by=v_actor,approved_at=now(),revoked_at=null
   where public.portal_role_assignments.approved=false
      or public.portal_role_assignments.revoked_at is not null;
  else
   update public.portal_role_assignments
    set approved=false,approved_by=null,approved_at=null,revoked_at=now()
    where user_id=p_user and portal=v_portal and role=v_role and revoked_at is null;
  end if;
 end loop;

 insert into public.upt_personnel_role_slots(user_id,role_one,role_two,updated_by)
 values(p_user,p_role_one,p_role_two,v_actor)
 on conflict(user_id) do update set role_one=excluded.role_one,
 role_two=excluded.role_two,updated_by=v_actor,updated_at=now();
 insert into public.upt_audit_logs(actor_id,action,entity_type,entity_id,metadata)
 values(v_actor,'PERSONNEL_TWO_ROLES_CHANGED','profile',p_user,
  jsonb_build_object('role_one',p_role_one,'role_two',p_role_two));
 return jsonb_build_object('roleOne',p_role_one,'roleTwo',p_role_two);
end;$$;

CREATE OR REPLACE FUNCTION public.upt_administration_save_event_draft(
 p_event_id uuid,
 p_name text,
 p_start_at timestamptz,
 p_end_at timestamptz,
 p_venue text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'pg_catalog', 'public'
AS $$
DECLARE
 v_actor uuid := auth.uid();
 v_event uuid;
 v_name text := btrim(coalesce(p_name,''));
 v_venue text := nullif(btrim(coalesce(p_venue,'')),'');
BEGIN
 IF v_actor IS NULL THEN
  RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501';
 END IF;
 IF NOT (public.upt_is_admin(v_actor) OR public.upt_can_manage_administration()) THEN
  RAISE EXCEPTION 'Administration access required' USING ERRCODE='42501';
 END IF;
 IF length(v_name)<3 OR length(v_name)>200 OR length(coalesce(v_venue,''))>200
    OR p_start_at IS NULL OR p_end_at IS NULL OR p_end_at<=p_start_at THEN
  RAISE EXCEPTION 'Invalid event draft';
 END IF;
 IF p_event_id IS NULL THEN
  INSERT INTO public.events
   (name,venue,start_at,end_at,start_date,end_date,status,created_by)
  VALUES
   (v_name,v_venue,p_start_at,p_end_at,p_start_at,p_end_at,'draft',v_actor)
  RETURNING id INTO v_event;
 ELSE
  UPDATE public.events e
  SET name=v_name,venue=v_venue,start_at=p_start_at,end_at=p_end_at,
      start_date=p_start_at,end_date=p_end_at,updated_at=now()
  WHERE e.id=p_event_id AND e.status='draft'
    AND (e.created_by=v_actor OR public.upt_is_admin(v_actor))
  RETURNING e.id INTO v_event;
  IF v_event IS NULL THEN
   RAISE EXCEPTION 'Event draft not available for edit' USING ERRCODE='42501';
  END IF;
 END IF;
 RETURN v_event;
END
$$;

create or replace function upt_private.chat_standard_allowed(p_channel uuid,p_user uuid)
returns boolean language plpgsql stable security definer
set search_path='pg_catalog','public','upt_private' as $chat_role$
declare
 v_name text;
 v_admin boolean:=false;
 v_administration boolean:=false;
 v_events boolean:=false;
 v_promotion boolean:=false;
begin
 if p_user is null then return false; end if;
 select c.name into v_name from public.chat_channels c
 where c.id=p_channel and c.kind='organization';
 if v_name is null then return false; end if;
 if not exists(select 1 from public.profiles p
  where p.id=p_user and p.approved and not coalesce(p.account_blocked,false)) then return false; end if;

 v_admin:=public.upt_is_admin(p_user) or upt_private.administration_leadership(p_user);
 v_administration:=exists(
  select 1 from public.upt_personnel_role_slots rs where rs.user_id=p_user and
  (rs.role_one='administration' or rs.role_two='administration'))
  or exists(select 1 from public.portal_role_assignments a where a.user_id=p_user
   and a.portal='administration' and a.approved and a.revoked_at is null);
 if v_admin or v_administration then return v_name in
  ('Algemene chat evenementen','Algemene chat promotie','Admin · Administratie'); end if;
 v_events:=exists(select 1 from public.upt_personnel_role_slots rs where rs.user_id=p_user and
  (rs.role_one in ('staff','responsible_lead') or rs.role_two in ('staff','responsible_lead')))
  or exists(select 1 from public.portal_role_assignments a where a.user_id=p_user
   and a.portal='events' and a.approved and a.revoked_at is null)
  or exists(select 1 from public.profiles p where p.id=p_user
   and p.role in ('staff','responsible_lead')
   and not exists(select 1 from public.upt_personnel_role_slots rs where rs.user_id=p_user)
   and not exists(select 1 from public.portal_role_assignments a where a.user_id=p_user and a.approved and a.revoked_at is null));
 v_promotion:=not exists(select 1 from public.promotion_discipline d where d.user_id=p_user
    and (d.permanently_blocked or d.blocked_until>now()))
  and (exists(select 1 from public.upt_personnel_role_slots rs where rs.user_id=p_user
    and (rs.role_one='promotion' or rs.role_two='promotion'))
   or exists(select 1 from public.portal_role_assignments a where a.user_id=p_user
    and a.portal='promotion' and a.approved and a.revoked_at is null));
 return (v_name='Algemene chat evenementen' and v_events)
     or (v_name='Algemene chat promotie' and v_promotion);
end;
$chat_role$;

create or replace function public.upt_notify_administration_timesheet()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
 if new.status = 'submitted' and (tg_op = 'INSERT' or old.status is distinct from 'submitted') then
   insert into public.crew_notifications(user_id,title,body,link,kind)
   select p.id, 'Werkstaat ingediend', 'Een werkstaat wacht op administratieve controle.',
     '/portals/administration/timesheets?event='||new.event_id::text||'&status=submitted', 'timesheet'
   from public.profiles p
   where upt_private.administration_active_recipient(p.id);
 end if;
 return new;
end $$;

create or replace function upt_administration_private.run_deadline_notifications()
returns integer language plpgsql security definer set search_path='' as $$
declare v_count integer:=0;v_row record;v_locale text;
begin
 begin
  for v_row in
   insert into public.admin_obligation_notifications(obligation_id,user_id,due_at)
   select o.id,p.id,o.due_at from public.admin_operational_obligations o cross join public.profiles p
   where o.status not in ('completed','cancelled') and o.due_at<=now() and upt_private.administration_active_recipient(p.id)
    and not exists(select 1 from public.admin_obligation_notifications n where n.obligation_id=o.id and n.user_id=p.id and n.due_at=o.due_at)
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
revoke all on function public.upt_leadership_assign(text,uuid) from public,anon;
grant execute on function public.upt_leadership_assign(text,uuid) to authenticated;
revoke all on function public.upt_admin_set_two_personnel_roles(uuid,text,text,boolean) from public,anon;
grant execute on function public.upt_admin_set_two_personnel_roles(uuid,text,text,boolean) to authenticated;
revoke all on function public.upt_administration_save_event_draft(uuid,text,timestamptz,timestamptz,text) from public,anon;
grant execute on function public.upt_administration_save_event_draft(uuid,text,timestamptz,timestamptz,text) to authenticated;
revoke all on function upt_private.chat_standard_allowed(uuid,uuid) from public,anon,authenticated;
revoke all on function public.upt_notify_administration_timesheet() from public,anon,authenticated;
revoke all on function upt_administration_private.run_deadline_notifications() from public,anon,authenticated;
notify pgrst,'reload schema';
