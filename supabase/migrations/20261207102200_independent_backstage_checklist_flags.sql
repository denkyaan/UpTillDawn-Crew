-- Preserve the existing RPC identity and ACL. A null flag means "leave this
-- flag and its timestamp alone". Older clients sending both booleans still
-- have the same behavior and the same event/actor checks.
create or replace function public.upt_backstage_artist_checklist_update(p_entry uuid,p_drinks_ready boolean,p_artist_received boolean)
returns void
language plpgsql
security definer
set search_path='pg_catalog','public','upt_private'
as $fn$
declare v_actor uuid:=auth.uid();v_event uuid;
begin
  if v_actor is null or not public.upt_is_approved() then raise exception 'Aanmelden vereist.'; end if;
  select event_id into v_event
  from public.artist_backstage_checklists
  where guestlist_entry_id=p_entry
  for update;
  if not found then raise exception 'Artiestenchecklist niet gevonden.'; end if;
  if not upt_private.artist_backstage_can_view(v_event,v_actor) then
    raise exception 'Geen toegang tot deze backstage checklist.';
  end if;
  if p_drinks_ready is null and p_artist_received is null then
    raise exception 'Geen wijziging opgegeven.' using errcode='22023';
  end if;
  update public.artist_backstage_checklists
  set drinks_ready=coalesce(p_drinks_ready,drinks_ready),
      artist_received=coalesce(p_artist_received,artist_received),
      drinks_ready_at=case
        when p_drinks_ready is false then null
        when p_drinks_ready is true and not drinks_ready then now()
        else drinks_ready_at end,
      artist_received_at=case
        when p_artist_received is false then null
        when p_artist_received is true and not artist_received then now()
        else artist_received_at end,
      updated_by=v_actor,updated_at=now()
  where guestlist_entry_id=p_entry;
end
$fn$;
