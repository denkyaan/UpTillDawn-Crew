-- Resolve a current occurrence once. A report that recurs while release
-- evidence is being read must remain open and must not notify its reporter.
create function upt_private.finish_maker_error_report(
 p_token text,p_report uuid,p_note text,p_expected_last_reported_at timestamptz,p_expected_reported_count integer,p_compare boolean
)
returns boolean language plpgsql security definer
set search_path='pg_catalog'
as $maker_finish$
declare v_user uuid;
begin
 if upt_private.god_session_valid(p_token) is not true then
  raise exception 'Invalid God Mode session' using errcode='42501';
 end if;

 update public.user_error_reports r
 set status='resolved',resolved_at=now(),
     resolution_note=nullif(left(btrim(coalesce(p_note,'')),4000),''),updated_at=now()
 where r.id=p_report and r.status in ('reported','processing','needs_maker','maker_working','failed')
   and (p_compare is false or (
    r.last_reported_at=p_expected_last_reported_at and r.reported_count=p_expected_reported_count
   ))
 returning r.user_id into v_user;
 if not found then return false;end if;

 insert into public.crew_notifications(user_id,title,body,link,kind)
 values(v_user,'Gemelde fout opgelost',coalesce(nullif(left(btrim(coalesce(p_note,'')),1000),''),
  'De maker heeft de fout als opgelost gemarkeerd.'),'/', 'error_report_resolved');
 return true;
end
$maker_finish$;

revoke all on function upt_private.finish_maker_error_report(text,uuid,text,timestamptz,integer,boolean)
 from public,anon,authenticated,service_role;

create function public.upt_god_error_report_resolve_verified(
 p_token text,p_report uuid,p_note text,p_expected_last_reported_at timestamptz,p_expected_reported_count integer
)
returns boolean language sql security definer
set search_path='pg_catalog'
as $maker_verified$
 select upt_private.finish_maker_error_report(p_token,p_report,p_note,p_expected_last_reported_at,p_expected_reported_count,true)
$maker_verified$;

revoke all on function public.upt_god_error_report_resolve_verified(text,uuid,text,timestamptz,integer)
 from public,anon,authenticated,service_role;
grant execute on function public.upt_god_error_report_resolve_verified(text,uuid,text,timestamptz,integer)
 to authenticated;

-- Preserve rollback client compatibility, but never notify on an already
-- completed report even when an older runtime sends the original request.
create or replace function public.upt_god_error_report_resolve(p_token text,p_report uuid,p_note text default null)
returns void language plpgsql security definer
set search_path='pg_catalog'
as $maker_legacy$
begin
 if not upt_private.finish_maker_error_report(p_token,p_report,p_note,null,null,false) then
  raise exception 'Foutrapport niet meer open.' using errcode='55000';
 end if;
end
$maker_legacy$;

-- A notification points to one open incident, not to the recent list window.
-- No reporter identity, stack trace or arbitrary filters are returned here.
create function public.upt_god_open_error_report(p_token text,p_report uuid)
returns jsonb language plpgsql stable security definer
set search_path='pg_catalog'
as $maker_find$
declare v_report jsonb;
begin
 if upt_private.god_session_valid(p_token) is not true then
  raise exception 'Invalid God Mode session' using errcode='42501';
 end if;
 select jsonb_build_object(
   'id',r.id,'route',r.route,'error_name',r.error_name,'error_message',r.error_message,
   'status',r.status,'ai_severity',r.ai_severity,'ai_summary',r.ai_summary,'maker_action',r.maker_action,
   'created_at',r.created_at,'last_reported_at',r.last_reported_at,'reported_count',r.reported_count
 ) into v_report
 from public.user_error_reports r
 where r.id=p_report and r.status in ('reported','processing','needs_maker','maker_working','failed');
 return v_report;
end
$maker_find$;

revoke all on function public.upt_god_open_error_report(text,uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.upt_god_open_error_report(text,uuid)
 to authenticated;
