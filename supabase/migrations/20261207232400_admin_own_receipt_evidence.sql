-- Read immutable evidence for one exact receipt, never search across desks.
-- No cash, stock, flag or receipt mutation, operator identity or session data.
create function public.upt_own_register_admin_receipt(p_event uuid,p_workplace uuid,p_receipt uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog
as $register$
declare result jsonb;
begin
 perform upt_private.own_register_assert_admin_event(p_event);
 if p_workplace is null or p_receipt is null then return null;end if;
 select jsonb_build_object('eventId',r.event_id,'workplaceId',r.workplace_id,'receiptId',r.id,'station',r.station,
  'recordedAt',r.recorded_at,'originalCents',r.original_cents,'cashCents',r.cash_cents,
  'issuedVouchers',r.issued_vouchers,'redeemedHalfUnits',r.redeemed_half_units,
  'correctionReason',v.reason)
 into result from upt_private.own_register_receipts r
 join public.workplaces w on w.event_id=r.event_id and w.id=r.workplace_id
 left join upt_private.own_register_correction_evidence v on v.receipt_id=r.id
 where r.event_id=p_event and r.workplace_id=p_workplace and r.id=p_receipt;
 return result;
end
$register$;
revoke all on function public.upt_own_register_admin_receipt(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.upt_own_register_admin_receipt(uuid,uuid,uuid) to authenticated;
