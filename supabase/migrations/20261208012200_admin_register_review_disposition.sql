-- A final administrative finding only: no adjustment was needed. Preserve
-- the original immutable case, sale, paper vouchers and stock.
create table upt_private.own_register_review_dispositions(
 case_id uuid primary key references upt_private.own_register_correction_evidence(id) on delete restrict,
 closed_by uuid not null,
 closed_at timestamptz not null default clock_timestamp()
);
alter table upt_private.own_register_review_dispositions enable row level security;
revoke all on table upt_private.own_register_review_dispositions from public,anon,authenticated,service_role;

create function upt_private.own_register_can_close_review()
returns boolean language sql stable security definer set search_path=pg_catalog
as $register$
 select public.upt_is_admin() is true and exists(
  select 1 from public.profiles p where p.id=auth.uid() and p.approved and p.role='admin' and not coalesce(p.account_blocked,false)
 )
$register$;
revoke all on function upt_private.own_register_can_close_review() from public,anon,authenticated,service_role;

create or replace function public.upt_own_register_admin_receipt(p_event uuid,p_workplace uuid,p_receipt uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog
as $register$
declare result jsonb;
begin
 perform upt_private.own_register_assert_admin_event(p_event);
 if p_workplace is null or p_receipt is null then return null;end if;
 select jsonb_build_object('eventId',r.event_id,'workplaceId',r.workplace_id,'receiptId',r.id,'station',r.station,
  'recordedAt',r.recorded_at,'originalCents',r.original_cents,'cashCents',r.cash_cents,
  'issuedVouchers',r.issued_vouchers,'redeemedHalfUnits',r.redeemed_half_units,
  'lines',(select jsonb_agg(jsonb_build_object(
   'label',case when r.station='tokens' then null else l->'label' end,
   'quantity',l->'quantity',
   'unit',case r.station when 'tokens' then l->'amountCents' when 'bar' then l->'unitHalfUnits' else l->'unitCents' end
  ) order by ord) from jsonb_array_elements(r.operation_lines) with ordinality as booked(l,ord)),
  'cup',case when r.station='bar' and r.bar_eco_cup is not null then jsonb_build_object(
   'unit',r.bar_eco_cup->'unitHalfUnits','eligible',r.bar_eco_cup->'eligible','returned',r.bar_eco_cup->'returned') else null end,
  'correctionReason',v.reason,'reviewClosedAt',d.closed_at,
  'canCloseReview',v.id is not null and d.case_id is null and upt_private.own_register_can_close_review())
 into result from upt_private.own_register_receipts r
 join public.workplaces w on w.event_id=r.event_id and w.id=r.workplace_id
 left join upt_private.own_register_correction_evidence v on v.receipt_id=r.id
 left join upt_private.own_register_review_dispositions d on d.case_id=v.id
 where r.event_id=p_event and r.workplace_id=p_workplace and r.id=p_receipt;
 return result;
end
$register$;

create function public.upt_own_register_admin_close_review(p_event uuid,p_workplace uuid,p_receipt uuid,p_confirmed boolean)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog
as $register$
declare exact_case uuid;
begin
 perform upt_private.own_register_assert_admin_event(p_event);
 if upt_private.own_register_can_close_review() is not true then
  raise exception 'own_register_review_admin_required' using errcode='42501';end if;
 if p_confirmed is distinct from true then
  raise exception 'own_register_review_confirmation_required' using errcode='22023';end if;
 select v.id into exact_case
 from upt_private.own_register_correction_evidence v join upt_private.own_register_receipts r on r.id=v.receipt_id
 where r.event_id=p_event and r.workplace_id=p_workplace and r.id=p_receipt;
 if not found then raise exception 'own_register_receipt_unavailable' using errcode='42501';end if;
 insert into upt_private.own_register_review_dispositions(case_id,closed_by) values (exact_case,auth.uid())
 on conflict(case_id) do nothing;
 return public.upt_own_register_admin_receipt(p_event,p_workplace,p_receipt);
end
$register$;
revoke all on function public.upt_own_register_admin_close_review(uuid,uuid,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.upt_own_register_admin_close_review(uuid,uuid,uuid,boolean) to authenticated;

-- Active-case summaries stay consistent with the older-page list.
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
   where r.event_id=p_event and (p_workplace is null or r.workplace_id=p_workplace)
    and not exists(select 1 from upt_private.own_register_review_dispositions d where d.case_id=v.id)),
  'recentCorrections',(select coalesce(jsonb_agg(items.entry order by items.requested_at desc,items.id desc),'[]'::jsonb)
   from (select v.requested_at,v.id,jsonb_build_object(
    'caseId',v.id,'receiptId',r.id,'eventId',r.event_id,'workplaceId',r.workplace_id,
    'station',r.station,'requestedAt',v.requested_at,'reason',v.reason) entry
    from upt_private.own_register_correction_evidence v join upt_private.own_register_receipts r on r.id=v.receipt_id
    where r.event_id=p_event and (p_workplace is null or r.workplace_id=p_workplace)
    and not exists(select 1 from upt_private.own_register_review_dispositions d where d.case_id=v.id)
    order by v.requested_at desc,v.id desc limit 10) items))
 -- Bounded, same PostgreSQL read snapshot. The export can compare its paged
 -- result without exposing any additional receipt or operator identifiers.
 || coalesce((select jsonb_build_object('correctionCaseSetSha256',
    encode(sha256(convert_to(string_agg(items.proof,',' order by items.requested_at desc,items.id desc),'UTF8')),'hex'))
   from (select v.requested_at,v.id,
    v.id::text||':'||r.id||':'||r.workplace_id||':'||r.station||':'||v.reason||':'||
     (extract(epoch from v.requested_at)*1000000)::bigint proof
    from upt_private.own_register_correction_evidence v join upt_private.own_register_receipts r on r.id=v.receipt_id
    where p_workplace is null and r.event_id=p_event
     and not exists(select 1 from upt_private.own_register_review_dispositions d where d.case_id=v.id)
    order by v.requested_at desc,v.id desc limit 201) items
   having count(*) between 11 and 200),'{}'::jsonb);
end
$register$;

create or replace function public.upt_own_register_admin_review_page(p_event uuid,p_after_case uuid,p_workplace uuid default null)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog
as $register$
declare anchor_time timestamptz;
begin
 perform upt_private.own_register_assert_admin_event(p_event);
 if p_after_case is null or (p_workplace is not null and not exists(
  select 1 from public.workplaces w where w.event_id=p_event and w.id=p_workplace
 )) then raise exception 'own_register_scope_unavailable' using errcode='42501';end if;

 select v.requested_at into anchor_time
 from upt_private.own_register_correction_evidence v join upt_private.own_register_receipts r on r.id=v.receipt_id
 where v.id=p_after_case and r.event_id=p_event and (p_workplace is null or r.workplace_id=p_workplace);
 if not found then raise exception 'own_register_scope_unavailable' using errcode='42501';end if;

 return (select jsonb_build_object('eventId',p_event,'workplaceId',p_workplace,'afterCase',p_after_case,
  'cases',coalesce(jsonb_agg(items.entry order by items.requested_at desc,items.id desc) filter(where items.n<=10),'[]'::jsonb),
  'hasOlder',count(*)>10)
  from (select entry.*,row_number() over(order by entry.requested_at desc,entry.id desc) n
   from (select v.requested_at,v.id,jsonb_build_object(
    'caseId',v.id,'receiptId',r.id,'eventId',r.event_id,'workplaceId',r.workplace_id,
    'station',r.station,'requestedAt',v.requested_at,'reason',v.reason) entry
    from upt_private.own_register_correction_evidence v join upt_private.own_register_receipts r on r.id=v.receipt_id
    where r.event_id=p_event and (p_workplace is null or r.workplace_id=p_workplace)
     and (v.requested_at,v.id)<(anchor_time,p_after_case)
     and not exists(select 1 from upt_private.own_register_review_dispositions d where d.case_id=v.id)
    order by v.requested_at desc,v.id desc limit 11) entry) items);
end
$register$;
