-- The staff card needs totals, not other people's membership rows.
-- Return no identities; limit to the pre-event and active visibility window.
create or replace function public.upt_event_staff_capacity(p_event_ids uuid[])
returns table(event_id uuid, confirmed integer)
language sql stable security definer
set search_path = ''
as $function$
  with session_scope as materialized (
    select auth.uid() as user_id, now() as current_time
    where auth.uid() is not null and public.upt_is_approved()
      and cardinality(p_event_ids) between 1 and 1000
  )
  select e.id,
    (select count(*)::integer from public.event_members as em where em.event_id=e.id)
  from session_scope as actor
  join public.events as e on e.id=any(p_event_ids)
  where e.status<>'archived' and e.max_joiners is not null
    and (
      actor.current_time<e.start_at
      or (
        actor.current_time between e.start_at and e.end_at
        and (
          exists (
            select 1 from public.event_members as em
            where em.event_id=e.id and em.user_id=actor.user_id
          )
          or exists (
            select 1 from public.shifts as sh
            where sh.event_id=e.id and sh.user_id=actor.user_id
              and sh.status<>'cancelled' and coalesce(sh.response_status,'')<>'declined'
              and public.upt_feature_visible('shifts',e.id,sh.workplace_id)
          )
          or exists (
            select 1 from public.responsible_assignments as ra
            where ra.event_id=e.id and ra.user_id=actor.user_id
          )
        )
      )
    );
$function$;
revoke all on function public.upt_event_staff_capacity(uuid[]) from public, anon, authenticated;
grant execute on function public.upt_event_staff_capacity(uuid[]) to authenticated;
notify pgrst,'reload schema';
