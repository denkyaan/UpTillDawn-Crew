-- An explicit intake only; one immutable note awaiting human review.
-- The private function checks the existing signed event scope and exact receipt.
create function public.upt_own_register_admin_request_review(p_event uuid,p_workplace uuid,p_receipt uuid,p_request uuid,p_reason text,p_confirmed boolean)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog
as $register$
begin
 if p_confirmed is distinct from true then
  raise exception 'own_register_review_confirmation_required' using errcode='22023';
 end if;
 return upt_private.own_register_request_correction(p_event,p_workplace,p_receipt,p_request,p_reason);
end
$register$;
revoke all on function public.upt_own_register_admin_request_review(uuid,uuid,uuid,uuid,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.upt_own_register_admin_request_review(uuid,uuid,uuid,uuid,text,boolean) to authenticated;
