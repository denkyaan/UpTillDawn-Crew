-- Read only; the cursor is resolved in the same authorized scope.
create function public.upt_own_register_admin_review_page(p_event uuid,p_after_case uuid,p_workplace uuid default null)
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
    order by v.requested_at desc,v.id desc limit 11) entry) items);
end
$register$;
revoke all on function public.upt_own_register_admin_review_page(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.upt_own_register_admin_review_page(uuid,uuid,uuid) to authenticated;
