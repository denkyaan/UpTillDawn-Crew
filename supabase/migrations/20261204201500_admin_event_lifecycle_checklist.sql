-- Organizer checklist confirmations are distinct from the crew tools and
-- never publish, open, close or archive an event.
create table upt_private.admin_event_lifecycle_steps(
 event_id uuid not null references public.events(id) on delete cascade,
 step_key text not null check(length(step_key) between 2 and 32),
 step_state text not null check(step_state in('complete','blocked','not_applicable')),
 updated_by uuid not null,
 updated_at timestamptz not null default clock_timestamp(),
 primary key(event_id,step_key)
);
alter table upt_private.admin_event_lifecycle_steps enable row level security;
revoke all on upt_private.admin_event_lifecycle_steps from public,anon,authenticated;

create or replace function public.upt_admin_event_lifecycle_get(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,upt_private
as $checklist$
begin
 if auth.uid() is null or public.upt_is_approved() is not true or public.upt_is_admin(auth.uid()) is not true then
  raise exception 'event_lifecycle_denied' using errcode='42501';
 end if;
 if not exists(select 1 from public.events where id=p_event) then
  raise exception 'event_lifecycle_unavailable' using errcode='22023';
 end if;
 return coalesce((select jsonb_object_agg(step_key,jsonb_build_object('state',step_state,'updatedAt',updated_at))
 from upt_private.admin_event_lifecycle_steps where event_id=p_event),'{}'::jsonb);
end
$checklist$;
revoke all on function public.upt_admin_event_lifecycle_get(uuid) from public,anon,authenticated;
grant execute on function public.upt_admin_event_lifecycle_get(uuid) to authenticated;

create or replace function public.upt_admin_event_lifecycle_set(p_event uuid,p_step text,p_state text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,upt_private
as $checklist$
declare v_actor uuid:=auth.uid();
begin
 if v_actor is null or public.upt_is_approved() is not true or public.upt_is_admin(v_actor) is not true then
  raise exception 'event_lifecycle_denied' using errcode='42501';
 end if;
 if p_step is null or p_step not in(
  'basics','concept','venueBooking','budget','supplierQuotes','bookings','cashPlanning',
  'permitInsurance','artistShortlist','artistAvailability','artistOffer','artistContract','artistRider','artistTransport',
  'artistBackstage','artistRunningOrder','layout','safetyPlan','accessContacts','siteServices','crowdPlan',
  'powerSoundLight','connectivity','soundcheck','rentalsLogistics','ticketsPromotion','audienceComms','entryTest',
  'guestlist','shifts','crewSegments','crewTransport','registerMode','defaultTiles','tenders','catalogueStock',
  'menuAllergens','dryRun','setupHandover','teamReady','doorsGo','coverage','replenishment',
  'incidentHandover','artistShow','counts','siteHandover','timesheets','reconcile','artistSettlement',
  'retro'
 ) or p_state is null or p_state not in('open','complete','blocked','not_applicable')
  or (p_state='not_applicable' and p_step not in('guestlist','crewTransport','replenishment','defaultTiles')) then
  raise exception 'event_lifecycle_invalid_step' using errcode='22023';
 end if;
 -- Serialize with archive/cancellation, but never update the event row.
 perform 1 from public.events where id=p_event and status not in('archived','cancelled') for update;
 if not found then raise exception 'event_lifecycle_read_only' using errcode='22023'; end if;
 if p_state='open' then
  delete from upt_private.admin_event_lifecycle_steps where event_id=p_event and step_key=p_step;
 else
  insert into upt_private.admin_event_lifecycle_steps(event_id,step_key,step_state,updated_by)
  values(p_event,p_step,p_state,v_actor)
  on conflict(event_id,step_key) do update set step_state=excluded.step_state,updated_by=excluded.updated_by,updated_at=clock_timestamp()
  where admin_event_lifecycle_steps.step_state is distinct from excluded.step_state;
 end if;
 return public.upt_admin_event_lifecycle_get(p_event);
end
$checklist$;
revoke all on function public.upt_admin_event_lifecycle_set(uuid,text,text) from public,anon,authenticated;
grant execute on function public.upt_admin_event_lifecycle_set(uuid,text,text) to authenticated;
