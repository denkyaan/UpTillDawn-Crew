-- Each newly acquired analysis has a private, independently timed attempt.
-- Keep unversioned callers working only for unleased work (including Worker rollback).
create table if not exists upt_private.error_report_ai_attempts (
  report_id uuid primary key references public.user_error_reports(id) on delete cascade,
  attempt_id uuid not null,
  claimed_at timestamptz not null
);
alter table upt_private.error_report_ai_attempts enable row level security;
revoke all on upt_private.error_report_ai_attempts from public,anon,authenticated;

create or replace function public.upt_claim_error_report_ai(p_report uuid)
returns uuid language plpgsql security definer
set search_path='pg_catalog','public','upt_private'
as $fn$
declare
  v_user uuid:=auth.uid();
  v_attempt uuid:=gen_random_uuid();
begin
  if v_user is null then raise exception 'Aanmelden vereist.'; end if;
  update public.user_error_reports
  set status='processing',processing_attempts=processing_attempts+1,updated_at=clock_timestamp()
  where id=p_report and user_id=v_user and status in ('reported','failed')
    and processing_attempts<1000;
  if not found then return null; end if;

  insert into upt_private.error_report_ai_attempts(report_id,attempt_id,claimed_at)
  values(p_report,v_attempt,clock_timestamp());
  return v_attempt;
end
$fn$;

create or replace function public.upt_finalize_error_report_ai(
  p_report uuid,
  p_status text,
  p_category text,
  p_severity text,
  p_summary text,
  p_user_message text,
  p_auto_action text default 'none',
  p_maker_action_required boolean default false,
  p_maker_action text default null,
  p_god_prompt text default null
) returns void
language plpgsql
security definer
set search_path='pg_catalog','public','upt_private'
as $fn$
declare
  v_user uuid:=auth.uid();
  v_route text;
  v_notify_maker boolean:=false;
begin
  if v_user is null then raise exception 'Aanmelden vereist.'; end if;
  if p_status not in('auto_resolved','needs_maker','resolved','failed') then raise exception 'Ongeldige foutstatus.'; end if;
  if p_category not in('transient','client_state','permission','data','code','database','configuration','network','unknown') then raise exception 'Ongeldige foutcategorie.'; end if;
  if p_severity not in('low','medium','high','critical') then raise exception 'Ongeldige ernst.'; end if;
  if p_auto_action not in('none','retry','reload') then raise exception 'Ongeldige herstelactie.'; end if;
  if length(coalesce(p_summary,'')) not between 1 and 3000 then raise exception 'Ongeldige AI-samenvatting.'; end if;
  if length(coalesce(p_user_message,'')) not between 1 and 2000 then raise exception 'Ongeldige gebruikersmelding.'; end if;
  if length(coalesce(p_maker_action,''))>4000 or length(coalesce(p_god_prompt,''))>8000 then raise exception 'Makeractie is te groot.'; end if;

  select route,(p_maker_action_required and maker_notified_at is null)
  into v_route,v_notify_maker
  from public.user_error_reports
  where id=p_report and user_id=v_user and status='processing'
  for update;

  if not found or exists(
    select 1 from upt_private.error_report_ai_attempts where report_id=p_report
  ) then raise exception 'Foutrapport niet beschikbaar voor verwerking.'; end if;

  update public.user_error_reports
  set status=case when p_maker_action_required then 'needs_maker' else p_status end,
      ai_category=p_category,
      ai_severity=p_severity,
      ai_summary=left(p_summary,3000),
      ai_user_message=left(p_user_message,2000),
      auto_action=case when p_maker_action_required then 'none' else p_auto_action end,
      maker_action_required=p_maker_action_required,
      maker_action=nullif(left(coalesce(p_maker_action,''),4000),''),
      god_prompt=nullif(left(coalesce(p_god_prompt,''),8000),''),
      resolved_at=case when p_maker_action_required then null when p_status in('auto_resolved','resolved') then now() else null end,
      maker_notified_at=case when v_notify_maker then now() else maker_notified_at end,
      updated_at=now()
  where id=p_report;

  insert into public.crew_notifications(user_id,title,body,link,kind)
  values(
    v_user,
    case when p_maker_action_required then 'Fout doorgestuurd naar maker' else 'AI-foutanalyse klaar' end,
    left(p_user_message,1000),
    case when v_route like '/%' and v_route not like '//%' then split_part(v_route,'?',1) else '/' end,
    'error_report'
  );

  if v_notify_maker then
    insert into public.crew_notifications(user_id,title,body,link,kind)
    select
      o.user_id,
      'AI foutdiagnose vereist makeractie',
      left(coalesce(nullif(p_maker_action,''),p_summary),1000),
      '/god-mode?error-report='||p_report::text,
      'error_report_maker'
    from upt_private.app_owners o;
  end if;
end
$fn$;

create or replace function public.upt_finish_error_report_ai_attempt(
  p_report uuid, p_attempt uuid, p_status text, p_category text, p_severity text,
  p_summary text, p_user_message text, p_auto_action text default 'none',
  p_maker_action_required boolean default false, p_maker_action text default null,
  p_god_prompt text default null
) returns boolean language plpgsql security definer
set search_path='pg_catalog','public','upt_private'
as $fn$
declare v_user uuid:=auth.uid();
begin
  if v_user is null then raise exception 'Aanmelden vereist.'; end if;

  -- Same order as claim/cron: lock the report first. Nothing about another
  -- user's report or a superseded attempt is disclosed.
  perform 1 from public.user_error_reports
  where id=p_report and user_id=v_user and status='processing' for update;
  if not found then return false; end if;

  delete from upt_private.error_report_ai_attempts
  where report_id=p_report and attempt_id=p_attempt
    and claimed_at>clock_timestamp()-interval '10 minutes';
  if not found then return false; end if;

  -- The enclosing transaction holds the report lock; validation or delivery
  -- errors restore the lease. Reuse the unchanged notification/resolution logic.
  perform public.upt_finalize_error_report_ai(p_report,p_status,p_category,p_severity,
    p_summary,p_user_message,p_auto_action,p_maker_action_required,p_maker_action,p_god_prompt);
  return true;
end
$fn$;

create or replace function upt_private.escalate_stuck_error_reports()
returns integer
language plpgsql
security definer
set search_path='pg_catalog','public','upt_private'
as $fn$
declare v_row record; v_count integer:=0;
begin
  for v_row in
    select r.id
    from public.user_error_reports r
    left join upt_private.error_report_ai_attempts a on a.report_id=r.id
    where (r.status='reported' and r.created_at<now()-interval '5 minutes')
       or (r.status='processing' and coalesce(a.claimed_at,r.updated_at)<=now()-interval '10 minutes')
       or r.status in ('needs_maker','maker_working')
       -- Existing Maker resolution can settle the report while an attempt is
       -- running. Garbage-collect its lease without touching the result below.
       or (a.report_id is not null and r.status<>'processing')
    order by coalesce(a.claimed_at,r.updated_at),r.id
    limit 100
    for update of r skip locked
  loop
    -- Recheck the lease after obtaining the report lock. A candidate selected
    -- from the cursor's older snapshot may have acquired a fresh lease since.
    update public.user_error_reports r
    set status='failed',
        maker_action_required=false,
        maker_action=null,
        maker_notified_at=null,
        god_prompt=coalesce(god_prompt,'Autonoom technisch herstel vereist; valideer oorzaak, tests, CI en deploy zonder makerinterventie.'),
        ai_user_message=coalesce(ai_user_message,'De fout blijft geregistreerd voor automatische technische opvolging.'),
        auto_action='none',
        updated_at=now()
    where r.id=v_row.id and (
      (r.status='reported' and r.created_at<now()-interval '5 minutes')
      or (r.status='processing' and coalesce(
        (select a.claimed_at from upt_private.error_report_ai_attempts a where a.report_id=r.id),
        r.updated_at
      )<=now()-interval '10 minutes')
      or r.status in ('needs_maker','maker_working')
    );
    if found then v_count:=v_count+1; end if;

    delete from upt_private.error_report_ai_attempts a
    where a.report_id=v_row.id and exists(
      select 1 from public.user_error_reports r where r.id=v_row.id and r.status<>'processing'
    );
  end loop;
  return v_count;
end
$fn$;

revoke all on function public.upt_claim_error_report_ai(uuid),
  public.upt_finish_error_report_ai_attempt(uuid,uuid,text,text,text,text,text,text,boolean,text,text)
  from public,anon;
grant execute on function public.upt_claim_error_report_ai(uuid),
  public.upt_finish_error_report_ai_attempt(uuid,uuid,text,text,text,text,text,text,boolean,text,text)
  to authenticated;
revoke all on function upt_private.escalate_stuck_error_reports() from public,anon,authenticated;

-- Reuse the existing uptilldawn-error-report-escalation job.
notify pgrst,'reload schema';
