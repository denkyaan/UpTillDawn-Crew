-- A case is evidence awaiting human review, never a reversal or refund.
-- No free-text notes, financial deltas, provider calls, writes to the original
-- receipt, or grant to any application role.
create table upt_private.own_register_correction_evidence(
 id uuid primary key default gen_random_uuid(),
 receipt_id uuid not null unique references upt_private.own_register_receipts(id) on delete restrict,
 request_id uuid not null unique,
 requested_by uuid not null,
 requested_at timestamptz not null default clock_timestamp(),
 reason text not null check(reason in ('wrong_items','wrong_tender','duplicate_suspected','other_discrepancy'))
);
alter table upt_private.own_register_correction_evidence enable row level security;
revoke all on table upt_private.own_register_correction_evidence from public,anon,authenticated,service_role;

create function upt_private.own_register_correction_review(p_event uuid,p_workplace uuid,p_receipt uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog
as $register$
declare result jsonb;
begin
 perform upt_private.own_register_assert_admin_event(p_event);
 if p_workplace is null or p_receipt is null then
  raise exception 'own_register_receipt_unavailable' using errcode='42501';
 end if;
 select jsonb_build_object('caseId',v.id,'receiptId',r.id,'eventId',r.event_id,'workplaceId',r.workplace_id,
  'station',r.station,'requestedAt',v.requested_at,'reason',v.reason,'status','awaiting-manual-review')
 into result
 from upt_private.own_register_correction_evidence v join upt_private.own_register_receipts r on r.id=v.receipt_id
 where r.event_id=p_event and r.workplace_id=p_workplace and r.id=p_receipt;
 return result;
end
$register$;
revoke all on function upt_private.own_register_correction_review(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create function upt_private.own_register_request_correction(p_event uuid,p_workplace uuid,p_receipt uuid,p_request uuid,p_reason text)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog
as $register$
declare actor uuid:=auth.uid(); existing upt_private.own_register_correction_evidence%rowtype;
begin
 perform upt_private.own_register_assert_admin_event(p_event);
 if p_workplace is null or p_receipt is null or not exists(
  select 1 from upt_private.own_register_receipts r
   where r.event_id=p_event and r.workplace_id=p_workplace and r.id=p_receipt
 ) then raise exception 'own_register_receipt_unavailable' using errcode='42501';end if;
 if p_request is null or p_reason is null or p_reason not in ('wrong_items','wrong_tender','duplicate_suspected','other_discrepancy') then
  raise exception 'own_register_invalid_correction_evidence' using errcode='22023';
 end if;
 insert into upt_private.own_register_correction_evidence(receipt_id,request_id,requested_by,reason)
 values(p_receipt,p_request,actor,p_reason)
 on conflict do nothing;
 select v.* into existing from upt_private.own_register_correction_evidence v where v.receipt_id=p_receipt;
 if not found or existing.request_id<>p_request or existing.requested_by<>actor or existing.reason<>p_reason then
  -- Same generic conflict for any conflicting reference; do not disclose the
  -- existence of a case in another event or controlled by another user.
  raise exception 'own_register_correction_reference_conflict' using errcode='23505';
 end if;
 return upt_private.own_register_correction_review(p_event,p_workplace,p_receipt);
end
$register$;
revoke all on function upt_private.own_register_request_correction(uuid,uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
