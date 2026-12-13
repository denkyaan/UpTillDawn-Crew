-- Keep legacy callers working. The separate-role editor uses this checked
-- entry point so a stale form cannot replace the other saved role.
create function public.upt_admin_set_personnel_roles_if_current(
 p_user uuid, p_role_one text, p_role_two text, p_confirm_head boolean,
 p_expected_updated_at timestamptz, p_save_slot integer
) returns jsonb language plpgsql security invoker set search_path='pg_catalog' as $$
declare v_saved public.upt_personnel_role_slots%rowtype;
begin
 if auth.uid() is null or not public.upt_is_admin(auth.uid()) or not public.upt_is_approved() then
  raise exception 'Admin approval required' using errcode='42501';
 end if;
 if p_save_slot is null or p_save_slot not in (1,2) then
  raise exception 'Invalid role slot' using errcode='22023';
 end if;
 -- Use the same transaction lock before comparing as the canonical writer uses while saving.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('uptilldawn-one-head-leadership'));
 select slots.* into v_saved from public.upt_personnel_role_slots as slots where slots.user_id=p_user;
 if v_saved.updated_at is distinct from p_expected_updated_at or
   (v_saved.user_id is not null and (
    (p_save_slot=1 and p_role_two is distinct from v_saved.role_two) or
    (p_save_slot=2 and p_role_one is distinct from v_saved.role_one)
   )) then
  raise exception 'Personnel role settings changed; reload them before saving' using errcode='40001';
 end if;
 return public.upt_admin_set_two_personnel_roles(p_user,p_role_one,p_role_two,p_confirm_head);
end;
$$;
revoke all on function public.upt_admin_set_personnel_roles_if_current(uuid,text,text,boolean,timestamptz,integer)
 from public,anon,service_role;
grant execute on function public.upt_admin_set_personnel_roles_if_current(uuid,text,text,boolean,timestamptz,integer)
 to authenticated;
notify pgrst,'reload schema';
