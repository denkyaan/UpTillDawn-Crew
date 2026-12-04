-- Hide notifications from the recipient's inbox without destroying records.
-- Bulk operations use one statement rather than one network request per notice.
alter table public.crew_notifications add column dismissed_at timestamptz;
create policy upt_notifications_visible_in_inbox on public.crew_notifications
  as restrictive for select to authenticated using (dismissed_at is null);

create function public.upt_manage_own_notification_inbox(
 p_action text, p_notification uuid default null
) returns integer language plpgsql security definer
set search_path = 'pg_catalog','public' as $fn$
declare v_user uuid:=auth.uid(); v_count integer; v_now timestamptz:=statement_timestamp();
begin
 if v_user is null or not coalesce(public.upt_is_approved(),false) then
  raise exception 'Inbox unavailable' using errcode='42501';
 end if;
 if not coalesce(
   (p_action in ('read_all','dismiss_all') and p_notification is null)
   or (p_action='dismiss_one' and p_notification is not null),false) then
  raise exception 'Invalid inbox action' using errcode='22023';
 end if;
 update public.crew_notifications n
 set read_at=coalesce(n.read_at,v_now),
     dismissed_at=case when p_action='read_all' then n.dismissed_at else v_now end
 where n.user_id=v_user and n.dismissed_at is null and n.created_at<=v_now
   and (p_action<>'read_all' or n.read_at is null)
   and (p_action<>'dismiss_one' or n.id=p_notification)
   and (p_action='read_all' or n.kind is distinct from 'error_report');
 get diagnostics v_count=row_count;
 return v_count;
end $fn$;
revoke all on function public.upt_manage_own_notification_inbox(text,uuid) from public,anon,service_role;
grant execute on function public.upt_manage_own_notification_inbox(text,uuid) to authenticated;
notify pgrst,'reload schema';
