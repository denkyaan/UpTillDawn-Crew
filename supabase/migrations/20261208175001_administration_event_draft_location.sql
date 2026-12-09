-- Keep old clients compatible without erasing any existing address or GPS data.
-- The established signed draft routine authorizes and locks the same event row.
create function public.upt_administration_save_located_event_draft(
 p_event_id uuid,p_name text,p_start_at timestamptz,p_end_at timestamptz,p_venue text,
 p_address text,p_latitude numeric,p_longitude numeric
)
returns uuid language plpgsql security definer
set search_path='pg_catalog'
as $draft_location$
declare
 v_actor uuid := auth.uid();
 v_event uuid;
 v_address text := nullif(btrim(p_address),'');
begin
 if v_actor is null or (public.upt_is_admin(v_actor) or public.upt_can_manage_administration()) is not true then
  raise exception 'Administration access required' using errcode='42501';
 end if;
 if length(coalesce(v_address,''))>500
    or (p_latitude is null)<>(p_longitude is null)
    or p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then
  raise exception 'Invalid event draft location' using errcode='22023';
 end if;
 v_event := public.upt_administration_save_event_draft(p_event_id,p_name,p_start_at,p_end_at,p_venue);
 -- Do not write to an event at all unless its existing draft scope was accepted.
 -- Both operations are in this transaction; SQL errors cannot leave a partial draft.
 update public.events e
 set address=v_address,latitude=p_latitude,longitude=p_longitude
 where e.id=v_event and e.status='draft'
   and (e.address,e.latitude,e.longitude) is distinct from (v_address,p_latitude,p_longitude);
 return v_event;
end
$draft_location$;

revoke all on function public.upt_administration_save_located_event_draft(uuid,text,timestamptz,timestamptz,text,text,numeric,numeric)
 from public,anon,authenticated,service_role;
grant execute on function public.upt_administration_save_located_event_draft(uuid,text,timestamptz,timestamptz,text,text,numeric,numeric)
 to authenticated;
