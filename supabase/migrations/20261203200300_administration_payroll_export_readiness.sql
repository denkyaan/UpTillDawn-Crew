-- Read-only payroll readiness. Share one snapshot and all safeguards with CSV.
-- This does not approve hours, calculate wages, or initiate payment.
create function upt_administration_private.payroll_export_snapshot(p_event uuid,p_include_rows boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 v_approved bigint;
 v_submitted bigint;
 v_rejected bigint;
 v_sessions bigint:=0;
 v_valid boolean;
 v_rows jsonb;
 v_state text;
begin
 if auth.uid() is null or public.upt_can_manage_administration() is not true then
  raise exception 'Administration required' using errcode='42501';
 end if;
 if p_event is null or not exists(select 1 from public.events e where e.id=p_event) then
  raise exception 'Event unavailable';
 end if;

 select count(*) filter(where t.status in ('approved','locked')),
        count(*) filter(where t.status='submitted'),
        count(*) filter(where t.status='rejected')
 into v_approved,v_submitted,v_rejected
 from public.timesheets t where t.event_id=p_event;

 if v_approved=0 then
  v_state:='no_approved';
 else
  begin
   -- Keep the existing closed-work, closed-break, bounds and overlap guards.
   -- Check the CSV's whole-second and nonblank/unique row requirements here
   -- as well, so readiness agrees with the actual downloadable snapshot.
   select count(*),coalesce(count(distinct r.session_id)=count(*) and bool_and((
      r.session_id is not null and r.event_id is not null and r.user_id is not null
      and nullif(btrim(r.event_name,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'),'') is not null
      and r.timesheet_status in ('approved','locked')
      and r.started_at is not null and r.ended_at is not null
      and r.started_at >= timestamptz '0001-01-01 00:00:00+00'
      and r.ended_at < timestamptz '10000-01-01 00:00:00+00'
      and r.ended_at>=r.started_at
      and r.gross_seconds between 0 and 9007199254740991
      and r.break_seconds between 0 and 9007199254740991
      and r.net_seconds between 0 and 9007199254740991
      and trunc(r.gross_seconds)=r.gross_seconds
      and trunc(r.break_seconds)=r.break_seconds
      and trunc(r.net_seconds)=r.net_seconds
      and r.gross_seconds-r.break_seconds=r.net_seconds
      and extract(epoch from (
       date_trunc('milliseconds',r.ended_at)-date_trunc('milliseconds',r.started_at)
      ))=r.gross_seconds
     ) is true),true),
     jsonb_agg(
      jsonb_build_object(
       'session_id',r.session_id,'event_id',r.event_id,'event_name',r.event_name,
       'user_id',r.user_id,'full_name',r.full_name,'timesheet_status',r.timesheet_status,
       -- Postgres timestamps serialize with an offset and potentially
       -- microseconds. Export exactly the UTC millisecond shape the CSV uses.
       'started_at',to_char(r.started_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
       'ended_at',to_char(r.ended_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
       'gross_seconds',r.gross_seconds,'break_seconds',r.break_seconds,'net_seconds',r.net_seconds
      ) order by r.user_id,r.started_at,r.session_id
     ) filter(where p_include_rows)
   into v_sessions,v_valid,v_rows
   from (select * from upt_administration_private.payroll_rows(p_event) limit 10001) r;
  exception
   when raise_exception then
    -- Only the known guard from payroll_rows is a correctable work record.
    if sqlerrm<>'Approved time records require correction' then raise; end if;
    v_state:='correction_required';
   when datetime_field_overflow then
    v_state:='correction_required';
  end;
  if v_state is null then
   v_state:=case when v_sessions=0 then 'no_sessions'
     when v_sessions>10000 then 'too_large'
     when not v_valid then 'correction_required'
     else 'ready' end;
  end if;
 end if;

 return jsonb_build_object('state',v_state,'approved',v_approved,'submitted',v_submitted,
   'rejected',v_rejected,'sessions',case when v_state='ready' then v_sessions else 0 end)
  || case when p_include_rows and v_state='ready' then jsonb_build_object('rows',v_rows) else '{}'::jsonb end;
end $$;
revoke all on function upt_administration_private.payroll_export_snapshot(uuid,boolean) from public,anon;
grant execute on function upt_administration_private.payroll_export_snapshot(uuid,boolean) to authenticated;

-- The status RPC returns only aggregate states and counters, never row details.
create function public.upt_administration_payroll_export_readiness(p_event uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select upt_administration_private.payroll_export_snapshot(p_event,false) - 'rows';
$$;
revoke all on function public.upt_administration_payroll_export_readiness(uuid) from public,anon;
grant execute on function public.upt_administration_payroll_export_readiness(uuid) to authenticated;

create or replace function public.upt_administration_payroll_rows(p_event uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare v_snapshot jsonb;
begin
 v_snapshot:=upt_administration_private.payroll_export_snapshot(p_event,true);
 case v_snapshot->>'state'
  when 'no_approved' then return '[]'::jsonb;
  when 'no_sessions' then return '[]'::jsonb;
  when 'too_large' then raise exception 'Payroll export exceeds 10000 sessions';
  when 'correction_required' then raise exception 'Approved time records require correction';
  when 'ready' then return v_snapshot->'rows';
  else raise exception 'Payroll export unavailable';
 end case;
end $$;
revoke all on function public.upt_administration_payroll_rows(uuid) from public,anon;
grant execute on function public.upt_administration_payroll_rows(uuid) to authenticated;
notify pgrst,'reload schema';
