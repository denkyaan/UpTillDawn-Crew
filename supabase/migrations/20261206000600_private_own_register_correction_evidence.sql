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

-- Read pending evidence from the same authorized report snapshot.
-- Preserve the existing grants and never return the reporting operator or personal data.
create or replace function public.upt_own_register_admin_report(p_event uuid,p_workplace uuid default null)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog
as $register$
begin
 perform upt_private.own_register_assert_admin_event(p_event);
 if p_workplace is not null and not exists(
  select 1 from public.workplaces w where w.event_id=p_event and w.id=p_workplace
 ) then raise exception 'own_register_scope_unavailable' using errcode='42501';end if;

 -- Keep confirmed history when tills close or switch modes; current
 -- readiness only determines how to label a scope with no receipts.
 if not exists(select 1 from upt_private.own_register_receipts r
  where r.event_id=p_event and (p_workplace is null or r.workplace_id=p_workplace))
  and (not exists(select 1 from upt_private.paper_register_events e where e.event_id=p_event and e.mode='own')
   or not exists(select 1 from (
    select workplace_id,enabled from upt_private.own_register_token_desks where event_id=p_event
    union all select workplace_id,enabled from upt_private.paper_register_bars where event_id=p_event
    union all select workplace_id,enabled from upt_private.own_register_merch_desks where event_id=p_event
  ) d join public.workplaces w on w.event_id=p_event and w.id=d.workplace_id
    where d.enabled and w.is_active and (p_workplace is null or d.workplace_id=p_workplace))) then
  return jsonb_build_object('status','not_active');
 end if;
 return jsonb_build_object('status','confirmed','report',
  upt_private.own_register_report(case when p_workplace is null then 'event' else 'workplace' end,p_event,p_workplace,null),
  'correctionSummary',(select jsonb_build_object(
   'total',count(*),
   'wrong_items',count(*) filter(where v.reason='wrong_items'),
   'wrong_tender',count(*) filter(where v.reason='wrong_tender'),
   'duplicate_suspected',count(*) filter(where v.reason='duplicate_suspected'),
   'other_discrepancy',count(*) filter(where v.reason='other_discrepancy'))
   from upt_private.own_register_correction_evidence v join upt_private.own_register_receipts r on r.id=v.receipt_id
   where r.event_id=p_event and (p_workplace is null or r.workplace_id=p_workplace)),
  'recentCorrections',(select coalesce(jsonb_agg(items.entry order by items.requested_at desc,items.id desc),'[]'::jsonb)
   from (select v.requested_at,v.id,jsonb_build_object(
    'caseId',v.id,'receiptId',r.id,'eventId',r.event_id,'workplaceId',r.workplace_id,
    'station',r.station,'requestedAt',v.requested_at,'reason',v.reason) entry
    from upt_private.own_register_correction_evidence v join upt_private.own_register_receipts r on r.id=v.receipt_id
    where r.event_id=p_event and (p_workplace is null or r.workplace_id=p_workplace)
    order by v.requested_at desc,v.id desc limit 10) items));
end
$register$;
