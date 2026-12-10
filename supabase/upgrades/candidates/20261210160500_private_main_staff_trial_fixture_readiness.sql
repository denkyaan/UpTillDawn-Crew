-- Candidate only: no automatic migration or hosted fixture creation.
-- Owner prepares a dedicated NOINHERIT read login separately. Do not grant
-- access to auth.users, app tables or the cashier transport itself.
create function upt_private.main_staff_trial_fixture_readiness(uuid,uuid,uuid,uuid,uuid,text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog
as $fixture$
declare result jsonb;
begin
 if session_user <> 'upt_main_trial_readonly' or current_setting('transaction_read_only') <> 'on' then
  raise exception 'main_staff_trial_reader_required' using errcode='42501';
 end if;
 select (with input as (select $1::uuid event_id,$2::uuid actor_id,$3::uuid token_desk,
 $4::uuid drinks_desk,$5::uuid merch_desk,$6::text qa_tag),
stations as (
 select 'tokens' station,d.event_id,d.workplace_id,d.enabled from upt_private.own_register_token_desks d
 union all select 'bar',d.event_id,d.workplace_id,d.enabled from upt_private.paper_register_bars d
 union all select 'merch',d.event_id,d.workplace_id,d.enabled from upt_private.own_register_merch_desks d
)
select to_jsonb(checks) from input i cross join lateral (
select
 exists(select 1 from public.events e where e.id=i.event_id and e.name='UPT-QA-REGISTER-'||e.id::text
  and e.status='active' and e.start_at<=statement_timestamp() and e.end_at>statement_timestamp()
  and e.end_at<=statement_timestamp()+interval '8 hours') as exact_active_test_event,
 exists(select 1 from auth.users u join public.profiles p on p.id=u.id where p.id=i.actor_id
  and i.qa_tag~'^standalone-staff:[0-9]{1,15}:[0-9]{1,4}:[a-f0-9]{40}$'
  and u.raw_app_meta_data->>'upt_hosted_qa'=i.qa_tag
  and u.email='e2e-main-standalone-'||split_part(i.qa_tag,':',2)||'-'||split_part(i.qa_tag,':',3)||'-staff@uptilldawn.test'
  and p.role='staff' and p.approved and p.account_blocked is false) as exact_tagged_staff,
 (i.token_desk<>i.drinks_desk and i.token_desk<>i.merch_desk and i.drinks_desk<>i.merch_desk
 and (select count(*)=3 and coalesce(bool_and(w.is_active and w.event_id=i.event_id and s.enabled
  and s.workplace_id=case s.station when 'tokens' then i.token_desk when 'bar' then i.drinks_desk else i.merch_desk end),false)
  from stations s left join public.workplaces w on w.id=s.workplace_id where s.event_id=i.event_id)) as exact_three_desks,
 (select count(*)=1 and coalesce(bool_and(s.user_id=i.actor_id and s.workplace_id=i.token_desk
  and s.shift_kind='event' and s.status in ('scheduled','confirmed','active') and s.response_status='accepted'
  and s.scheduled_start<=statement_timestamp() and s.scheduled_end>statement_timestamp()),false)
  from public.shifts s where s.event_id=i.event_id) as one_exact_started_fixture_shift,
 not exists(select 1 from public.event_members m where m.event_id=i.event_id and m.user_id is distinct from i.actor_id)
  and not exists(select 1 from public.responsible_assignments m where m.event_id=i.event_id) as no_unrelated_event_roles,
 not exists(select 1 from public.sales_transactions x where x.event_id=i.event_id)
  and not exists(select 1 from upt_private.own_register_receipts x where x.event_id=i.event_id)
  and exists(select 1 from upt_private.paper_register_events x where x.event_id=i.event_id
   and x.mode='own' and x.paper_issued=0 and x.paper_collected=0) as empty_own_ledger,
 not exists(select 1 from public.tasks x where x.event_id=i.event_id)
  and not exists(select 1 from public.briefings x where x.event_id=i.event_id)
  and not exists(select 1 from public.incidents x where x.event_id=i.event_id) as no_workflow_inputs,
 not exists(select 1 from upt_private.own_register_transport_release x where x.enabled)
  and not has_function_privilege('authenticated','public.upt_own_register_staff_transport(text,text,uuid,uuid,uuid,uuid,integer,jsonb,integer,integer,boolean)','execute')
  as signed_transport_still_closed
) checks) into result;
 return result;
end
$fixture$;
revoke all on function upt_private.main_staff_trial_fixture_readiness(uuid,uuid,uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
grant usage on schema upt_private to upt_main_trial_readonly;
grant execute on function upt_private.main_staff_trial_fixture_readiness(uuid,uuid,uuid,uuid,uuid,text) to upt_main_trial_readonly;
