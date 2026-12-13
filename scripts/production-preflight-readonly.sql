-- UpTillDawn release preflight: metadata-only. Run in the PRODUCTION
-- Supabase SQL Editor before authorizing any production release. This file
-- does not mutate data, role grants, migration history or existing functions.
-- Do not execute the Main migrations blindly on the divergent production DB.
--
-- PASS requires every required=true row to report passed=true. A release
-- remains BLOCKED while a required row fails; historical migration versions
-- are informational because production used reviewed alignment migrations.
-- The official Management API records the migration name and assigns its own
-- version. Name matching below never replaces the live signature/ACL checks.
WITH release_migrations(version,name) AS (
  VALUES
    ('20261203195100','isolate_automation_cycle_failures'),
    ('20261203200200','align_planning_and_timesheet_automation'),
    ('20261203200300','administration_payroll_export_readiness'),
    ('20261203224500','error_report_ai_attempt_leases'),
    ('20261204103500','notification_inbox_bulk_actions'),
    ('20261204104500','skip_draft_briefing_notices'),
    ('20261204105800','atomic_available_crew_shift'),
    ('20261204160500','chat_attachment_document_types'),
    ('20261204172000','scope_operational_profile_reads'),
    ('20261204194000','admin_register_catalog'),
    ('20261204201500','admin_event_lifecycle_checklist'),
    ('20261204201700','admin_register_global_templates'),
    ('20261204204200','administration_access_from_leadership'),
    ('20261204205200','register_saved_layout_library'),
    ('20261204205400','register_link_layout_to_event_stock'),
    ('20261204214500','admin_paper_token_tariffs'),
    ('20261205084500','record_role_watcher_successful_checks'),
    ('20261205122900','event_onboarding_current_briefings'),
    ('20261205131000','distinguish_new_promotion_task_assignments'),
    ('20261205140000','owner_bound_god_sql_diagnostics'),
    ('20261205185000','dormant_own_register_receipts'),
    ('20261205192000','private_own_register_settlement'),
    ('20261205195500','private_own_register_report'),
    ('20261205232000','admin_own_register_report_read'),
    ('20261206000600','private_own_register_correction_evidence'),
    ('20261206080600','private_own_register_operator_catalogue'),
    ('20261206174800','admin_eco_cup_tariff'),
    ('20261206222800','register_pending_layout_selection'),
    ('20261207032100','private_own_register_operator_photo'),
    ('20261207102200','independent_backstage_checklist_flags'),
    ('20261207115000','driver_trip_status_once'),
    ('20261207232400','admin_own_receipt_evidence'),
    ('20261207235400','admin_register_review_intake'),
    ('20261208005200','admin_register_review_pages'),
    ('20261208012200','admin_register_review_disposition'),
    ('20261208175001','administration_event_draft_location'),
    ('20261208191937','maker_error_closure_requires_current_occurrence'),
    ('20261210125000','private_register_receipt_shift_evidence'),
    ('20261210164858','ordinary_staff_cashier'),
    ('20261210180749','deduplicate_workplace_event_name_index'),
    ('20261211011000','restrict_artist_signature_cancellation_execute'),
    ('20261211135000','staff_event_capacity_read'),
    ('20261213090305','personnel_role_revision_guard')
), installed_release_migrations(version) AS (
  SELECT required.version
  FROM release_migrations required
  WHERE EXISTS (
    SELECT 1 FROM supabase_migrations.schema_migrations applied
    WHERE applied.version=required.version OR applied.name=required.name
  )
), private_functions(signature,object_oid) AS MATERIALIZED (
  -- A metadata reader must not need USAGE on private application schemas.
  -- Match the exact catalog names and built-in input types without resolving
  -- a SQL identifier as the connecting role. All private signatures below
  -- use the canonical oidvectortypes spelling (without whitespace).
  SELECT p.proname || '(' || replace(pg_catalog.oidvectortypes(p.proargtypes), ', ', ',') || ')', p.oid
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='upt_private' AND p.prokind='f'
), private_relations(relation_name,object_oid) AS MATERIALIZED (
  SELECT c.relname,c.oid
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='upt_private' AND c.relkind IN ('r','p')
), checks(name,required,passed) AS (
  SELECT 'administration_event_draft_rpc', true,
    to_regprocedure('public.upt_administration_save_event_draft(uuid,text,timestamptz,timestamptz,text)') IS NOT NULL
  UNION ALL
  SELECT 'owner_mode_is_separate_from_head_admin', true,
    coalesce(position('upt_private.is_app_owner' IN pg_get_functiondef(
      to_regprocedure('public.upt_current_effective_role()'))) > 0,false)
  UNION ALL
  SELECT 'owner_mode_supports_three_portals', true,
    coalesce(position('responsible_lead' IN pg_get_functiondef(
      to_regprocedure('public.upt_current_effective_role()'))) > 0,false)
  UNION ALL
  SELECT 'draft_rpc_rejects_unauthenticated', true,
    coalesce(
      NOT has_function_privilege('anon',
        to_regprocedure('public.upt_administration_save_event_draft(uuid,text,timestamptz,timestamptz,text)'),
        'EXECUTE')
      AND has_function_privilege('authenticated',
        to_regprocedure('public.upt_administration_save_event_draft(uuid,text,timestamptz,timestamptz,text)'),
        'EXECUTE'), false)
  UNION ALL
  SELECT 'draft_rpc_checks_approval_and_revocation', true,
    -- Earlier schemas guard the draft inline. Current Main delegates to
    -- the signed central guard, which must still depend on both active
    -- approval and the private, revocation-aware recipient lookup.
    coalesce(
      position('p_event_id' IN pg_get_functiondef(
        to_regprocedure('public.upt_administration_save_event_draft(uuid,text,timestamptz,timestamptz,text)'))) > 0
      AND (
        (position('account_blocked' IN pg_get_functiondef(
          to_regprocedure('public.upt_administration_save_event_draft(uuid,text,timestamptz,timestamptz,text)'))) > 0
         AND position('revoked_at' IN pg_get_functiondef(
          to_regprocedure('public.upt_administration_save_event_draft(uuid,text,timestamptz,timestamptz,text)'))) > 0)
        OR (
          position('IF NOT (public.upt_is_admin(v_actor) OR public.upt_can_manage_administration()) THEN' IN pg_get_functiondef(
            to_regprocedure('public.upt_administration_save_event_draft(uuid,text,timestamptz,timestamptz,text)'))) > 0
          AND position('public.upt_is_approved() and (' IN pg_get_functiondef(
            to_regprocedure('public.upt_can_manage_administration()'))) > 0
          AND position('upt_private.administration_active_recipient' IN pg_get_functiondef(
            to_regprocedure('public.upt_can_manage_administration()'))) > 0
          AND position('account_blocked' IN pg_get_functiondef(to_regprocedure('public.upt_is_approved()'))) > 0
          AND position('account_blocked' IN pg_get_functiondef(to_regprocedure('public.upt_is_admin(uuid)'))) > 0
          AND position('p.approved is true' IN pg_get_functiondef(
            (SELECT object_oid FROM private_functions WHERE signature='administration_active_recipient(uuid)'))) > 0
          AND position('account_blocked' IN pg_get_functiondef(
            (SELECT object_oid FROM private_functions WHERE signature='administration_active_recipient(uuid)'))) > 0
          AND position('a.revoked_at is null' IN pg_get_functiondef(
            (SELECT object_oid FROM private_functions WHERE signature='administration_active_recipient(uuid)'))) > 0
          AND NOT has_function_privilege('authenticated',
            (SELECT object_oid FROM private_functions WHERE signature='administration_active_recipient(uuid)'),'EXECUTE')
          AND NOT has_function_privilege('anon',
            (SELECT object_oid FROM private_functions WHERE signature='administration_active_recipient(uuid)'),'EXECUTE')
        )
      ), false)
  UNION ALL
  SELECT 'owner_mode_rejects_unauthenticated', true,
    coalesce(
      NOT has_function_privilege('anon',
        to_regprocedure('public.upt_current_effective_role()'),'EXECUTE')
      AND has_function_privilege('authenticated',
        to_regprocedure('public.upt_current_effective_role()'),'EXECUTE')
      AND position('auth.uid() is null' IN lower(pg_get_functiondef(
        to_regprocedure('public.upt_current_effective_role()')))) > 0,
      false)
  UNION ALL
  SELECT 'owner_role_mode_setter_present', true,
    coalesce(position('upt_private.is_app_owner' IN pg_get_functiondef(
      to_regprocedure('public.upt_set_admin_role_mode(text)'))) > 0,false)
  UNION ALL
  SELECT 'administration_timesheet_label_rpc', true,
    to_regprocedure('public.upt_administration_timesheet_labels(uuid[])') IS NOT NULL
  UNION ALL
  SELECT 'integrations_have_separate_private_store', true,
    (SELECT object_oid FROM private_relations WHERE relation_name='integration_connections') IS NOT NULL
  UNION ALL
  SELECT 'integration_permission_rpc', true,
    to_regprocedure('public.upt_can_manage_integrations()') IS NOT NULL
  UNION ALL
  SELECT 'finance_records_exist', true,
    to_regclass('public.admin_financial_documents') IS NOT NULL
    AND to_regclass('public.admin_financial_payments') IS NOT NULL
  UNION ALL
  SELECT 'provider_transaction_records_exist', true,
    to_regclass('public.admin_provider_transactions') IS NOT NULL
    AND to_regclass('public.admin_provider_bank_settlements') IS NOT NULL
  UNION ALL
  SELECT 'retired_pre_qr_attendance_closed_and_qr_flow_enabled', true,
    coalesce(
      NOT has_function_privilege('authenticated',
        to_regprocedure('public.upt_request_check_in(uuid,uuid,boolean,text,numeric,numeric,numeric,text)'), 'EXECUTE')
      AND NOT has_function_privilege('anon',
        to_regprocedure('public.upt_request_check_in(uuid,uuid,boolean,text,numeric,numeric,numeric,text)'), 'EXECUTE')
      AND NOT has_function_privilege('authenticated',
        to_regprocedure('public.upt_request_check_out(uuid,text)'), 'EXECUTE')
      AND NOT has_function_privilege('anon',
        to_regprocedure('public.upt_request_check_out(uuid,text)'), 'EXECUTE')
      AND has_function_privilege('authenticated',
        to_regprocedure('public.upt_qr_request(boolean,boolean,text)'), 'EXECUTE')
      AND NOT has_function_privilege('anon',
        to_regprocedure('public.upt_qr_request(boolean,boolean,text)'), 'EXECUTE'), false)
  UNION ALL
  SELECT 'verified_self_scoped_session_context', true,
    coalesce(
      has_function_privilege('authenticated',
        to_regprocedure('public.upt_current_session_context()'), 'EXECUTE')
      AND NOT has_function_privilege('anon',
        to_regprocedure('public.upt_current_session_context()'), 'EXECUTE')
      AND NOT (SELECT prosecdef FROM pg_proc
        WHERE oid=to_regprocedure('public.upt_current_session_context()')), false)
  UNION ALL
  SELECT 'chat_read_hotpaths_are_non_mutating', true,
    coalesce((select provolatile = 's' from pg_proc
      where oid=to_regprocedure('public.upt_chat_typing_users(uuid)')),false)
    and coalesce((select provolatile = 's' from pg_proc
      where oid=to_regprocedure('public.upt_chat_channel_summaries()')),false)
  UNION ALL
  -- Release-blocking security semantics verified on Main. Function existence
  -- is insufficient: older Production revisions exposed caller-selected identities.
  SELECT 'approved_gate_rejects_blocked_accounts', true,
    coalesce(position('account_blocked' in pg_get_functiondef(
      to_regprocedure('public.upt_is_approved()'))) > 0,false)
  UNION ALL
  SELECT 'task_read_and_manage_bind_actor_to_session', true,
    coalesce(position('p_uid = (SELECT auth.uid())' in pg_get_functiondef(
      to_regprocedure('public.upt_can_read_task(uuid,uuid)'))) > 0,false)
    AND coalesce(position('p_uid = (SELECT auth.uid())' in pg_get_functiondef(
      to_regprocedure('public.upt_can_manage_task(uuid,uuid)'))) > 0,false)
  UNION ALL
  SELECT 'driver_supervisor_binds_actor_to_session', true,
    coalesce(position('p_uid = (SELECT auth.uid())' in pg_get_functiondef(
      to_regprocedure('public.upt_is_driver_supervisor(uuid,uuid)'))) > 0,false)
  UNION ALL
  SELECT 'responsible_binds_actor_to_session', true,
    coalesce(position('uid = (SELECT auth.uid())' in pg_get_functiondef(
      to_regprocedure('public.upt_is_responsible(uuid,uuid,uuid)'))) > 0,false)
    AND coalesce(position('upt_is_approved()' in pg_get_functiondef(
      to_regprocedure('public.upt_is_responsible(uuid,uuid,uuid)'))) > 0,false)
  UNION ALL
  SELECT 'successful_admin_login_audit_is_own_account_only', true,
    coalesce(position('v_key IS DISTINCT FROM v_verified_login' in pg_get_functiondef(
      to_regprocedure('public.upt_admin_login_success(text,text,text,text)'))) > 0,false)
    AND coalesce(position('FROM auth.users u' in pg_get_functiondef(
      to_regprocedure('public.upt_admin_login_success(text,text,text,text)'))) > 0,false)
    AND coalesce(position('upt_is_approved()' in pg_get_functiondef(
      to_regprocedure('public.upt_admin_login_success(text,text,text,text)'))) > 0,false)
  UNION ALL
  SELECT 'event_command_revenue_is_admin_only', true,
    coalesce(position('''sales'',CASE WHEN public.upt_is_admin(v_actor)' in pg_get_functiondef(
      to_regprocedure('public.upt_event_command_snapshot(uuid)'))) > 0,false)
    AND coalesce(position('''netCents'',0' in pg_get_functiondef(
      to_regprocedure('public.upt_event_command_snapshot(uuid)'))) > 0,false)
  UNION ALL
  SELECT 'inventory_asset_form_rpc', true,
    coalesce(has_function_privilege('authenticated',to_regprocedure('public.upt_update_inventory_asset_form(uuid,text,text,text,text,timestamptz,integer,integer,text)'),'EXECUTE')
      AND NOT has_function_privilege('anon',to_regprocedure('public.upt_update_inventory_asset_form(uuid,text,text,text,text,timestamptz,integer,integer,text)'),'EXECUTE'),false)
  UNION ALL
  SELECT 'private_work_media_document_types', true,
    EXISTS(SELECT 1 FROM storage.buckets WHERE id='work-media' AND NOT public
      AND allowed_mime_types @> ARRAY[
        'text/plain',
    'text/csv',
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      ]::text[])
    AND EXISTS(
      SELECT 1 FROM pg_catalog.pg_policy p
      WHERE p.polrelid=to_regclass('storage.objects')
        AND p.polname='upt_work_media_document_upload_scope'
        AND NOT p.polpermissive
        AND p.polcmd='a' -- PostgreSQL catalog code for row additions
        AND p.polroles=ARRAY[to_regrole('authenticated')::oid]
        AND p.polwithcheck IS NOT NULL
    )
  UNION ALL
  SELECT 'private_chat_attachment_types_and_quarantine', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261204160500') AND
    EXISTS(SELECT 1 FROM storage.buckets WHERE id='chat-attachments' AND NOT public
      AND allowed_mime_types @> ARRAY[
        'image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime',
        'application/pdf', 'text/plain', 'text/csv',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      ]::text[])
    AND EXISTS (
      SELECT 1 FROM pg_catalog.pg_policy p
      WHERE p.polrelid=to_regclass('storage.objects')
        AND p.polname='upt_all_operational_media_scans_required'
        AND NOT p.polpermissive AND p.polcmd='r'
        AND pg_get_expr(p.polqual,p.polrelid) LIKE '%chat-attachments%'
        AND pg_get_expr(p.polqual,p.polrelid) LIKE '%storage_media_scan_is_clean%'
    )
  UNION ALL
  SELECT 'atomic_responsible_assignment_rpc', true,
    coalesce(has_function_privilege('authenticated',to_regprocedure('public.upt_admin_set_responsible_assignment(uuid,uuid,boolean)'),'EXECUTE')
      AND NOT has_function_privilege('anon',to_regprocedure('public.upt_admin_set_responsible_assignment(uuid,uuid,boolean)'),'EXECUTE'),false)
  UNION ALL
  SELECT 'automation_scheduler_and_timesheet_trigger_are_private', true,
    coalesce(
      NOT has_function_privilege('authenticated',(SELECT object_oid FROM private_functions WHERE signature='run_automation_cycle()'),'EXECUTE')
      AND NOT has_function_privilege('anon',(SELECT object_oid FROM private_functions WHERE signature='run_automation_cycle()'),'EXECUTE')
      AND NOT has_function_privilege('authenticated',to_regprocedure('public.upt_notify_administration_timesheet()'),'EXECUTE')
      AND NOT has_function_privilege('anon',to_regprocedure('public.upt_notify_administration_timesheet()'),'EXECUTE')
    ,false)
    AND EXISTS(
      SELECT 1 FROM pg_catalog.pg_trigger t
      WHERE t.tgrelid=to_regclass('public.timesheets')
        AND t.tgname='upt_notify_administration_timesheet'
        AND t.tgfoid=to_regprocedure('public.upt_notify_administration_timesheet()')
        AND NOT t.tgisinternal AND t.tgenabled IN ('O','A') AND t.tgtype=21
    )
    AND EXISTS(SELECT 1 FROM installed_release_migrations WHERE version='20261203195100')
    AND EXISTS(SELECT 1 FROM installed_release_migrations WHERE version='20261203200200')
  UNION ALL
  SELECT 'administration_payroll_readiness_contract', true,
    coalesce(
      has_function_privilege('authenticated',to_regprocedure('public.upt_administration_payroll_export_readiness(uuid)'),'EXECUTE')
      AND NOT has_function_privilege('anon',to_regprocedure('public.upt_administration_payroll_export_readiness(uuid)'),'EXECUTE'),
      false
    )
    AND EXISTS(
      SELECT 1 FROM pg_catalog.pg_proc p
      WHERE p.oid=to_regprocedure('public.upt_administration_payroll_export_readiness(uuid)')
        AND p.provolatile='s' AND p.prorettype=to_regtype('jsonb')
    )
    AND EXISTS(SELECT 1 FROM installed_release_migrations WHERE version='20261203200300')
  UNION ALL
  SELECT 'maker_error_attempt_lease_contract', true,
    coalesce(
      has_function_privilege('authenticated',to_regprocedure('public.upt_claim_error_report_ai(uuid)'),'EXECUTE')
      AND has_function_privilege('authenticated',to_regprocedure('public.upt_finish_error_report_ai_attempt(uuid,uuid,text,text,text,text,text,text,boolean,text,text)'),'EXECUTE')
      AND NOT has_function_privilege('anon',to_regprocedure('public.upt_claim_error_report_ai(uuid)'),'EXECUTE')
      AND NOT has_function_privilege('anon',to_regprocedure('public.upt_finish_error_report_ai_attempt(uuid,uuid,text,text,text,text,text,text,boolean,text,text)'),'EXECUTE')
      AND NOT has_function_privilege('authenticated',(SELECT object_oid FROM private_functions WHERE signature='escalate_stuck_error_reports()'),'EXECUTE'),
      false
    )
    AND (SELECT object_oid FROM private_relations WHERE relation_name='error_report_ai_attempts') IS NOT NULL
    AND EXISTS(SELECT 1 FROM installed_release_migrations WHERE version='20261203224500')
  UNION ALL
  SELECT 'signed_notification_inbox', true,
    coalesce(
      has_function_privilege('authenticated',to_regprocedure('public.upt_manage_own_notification_inbox(text,uuid)'),'EXECUTE')
      AND NOT has_function_privilege('anon',to_regprocedure('public.upt_manage_own_notification_inbox(text,uuid)'),'EXECUTE'),
      false
    )
    AND EXISTS (SELECT 1 FROM pg_policies
      WHERE schemaname='public' AND tablename='crew_notifications'
        AND policyname='upt_notifications_visible_in_inbox' AND permissive='RESTRICTIVE' AND cmd='SELECT')
  UNION ALL
  SELECT 'draft_briefings_do_not_notify', true,
    coalesce(position($guard$e.status<>'draft'$guard$ IN pg_get_functiondef(
      to_regprocedure('public.upt_notify_briefing_change()'))) > 0,false)
    AND EXISTS (
      SELECT 1 FROM pg_trigger t WHERE t.tgrelid=to_regclass('public.briefings')
        AND t.tgname='upt_briefing_notify' AND t.tgenabled IN ('O','A')
        AND t.tgfoid=to_regprocedure('public.upt_notify_briefing_change()') AND NOT t.tgisinternal
    )
    AND EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261204104500')
  UNION ALL
  SELECT 'atomic_available_crew_shift_contract', true,
    coalesce(
      has_function_privilege('authenticated',to_regprocedure('public.upt_assign_available_crew_shift(uuid,uuid,uuid,text,timestamptz,timestamptz,boolean,text)'),'EXECUTE')
      AND NOT has_function_privilege('anon',to_regprocedure('public.upt_assign_available_crew_shift(uuid,uuid,uuid,text,timestamptz,timestamptz,boolean,text)'),'EXECUTE'),false
    )
    AND EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261204105800')
  UNION ALL
  SELECT 'scoped_profiles_and_portal_role_reads', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261204172000')
    AND NOT has_table_privilege('authenticated',to_regclass('public.profiles'),'SELECT')
    AND NOT has_column_privilege('authenticated',to_regclass('public.profiles'),'national_register_number','SELECT')
    AND coalesce(has_function_privilege('authenticated',to_regprocedure('public.upt_visible_operational_profiles()'),'EXECUTE')
      AND NOT has_function_privilege('anon',to_regprocedure('public.upt_visible_operational_profiles()'),'EXECUTE')
      AND has_function_privilege('authenticated',to_regprocedure('public.upt_manager_live_sessions_with_names()'),'EXECUTE')
      AND NOT has_function_privilege('anon',to_regprocedure('public.upt_manager_live_sessions_with_names()'),'EXECUTE')
      AND has_function_privilege('authenticated',to_regprocedure('public.upt_staff_workplace_live_status_visible()'),'EXECUTE')
      AND NOT has_function_privilege('anon',to_regprocedure('public.upt_staff_workplace_live_status_visible()'),'EXECUTE'),false)
    AND EXISTS (
      SELECT 1 FROM pg_catalog.pg_policy p
      WHERE p.polrelid=to_regclass('public.portal_role_assignments')
        AND p.polname='portal_role_admin_read' AND p.polcmd='r'
        AND pg_get_expr(p.polqual,p.polrelid) LIKE '%can_read_portal_role_directory%'
    )
  UNION ALL
  SELECT 'administration_register_catalog_is_signed_and_dormant', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261204194000')
    AND coalesce(
      has_function_privilege('authenticated',to_regprocedure('public.upt_own_register_admin_snapshot(uuid,uuid)'),'EXECUTE')
      AND NOT has_function_privilege('anon',to_regprocedure('public.upt_own_register_admin_snapshot(uuid,uuid)'),'EXECUTE')
      AND has_function_privilege('authenticated',to_regprocedure('public.upt_own_register_admin_photos(uuid,uuid,uuid[])'),'EXECUTE')
      AND NOT has_function_privilege('anon',to_regprocedure('public.upt_own_register_admin_photos(uuid,uuid,uuid[])'),'EXECUTE')
      AND has_function_privilege('authenticated',to_regprocedure('public.upt_own_register_admin_save_tile(uuid,uuid,text,uuid,uuid,text,text,text,text,integer,text)'),'EXECUTE')
      AND NOT has_function_privilege('anon',to_regprocedure('public.upt_own_register_admin_save_tile(uuid,uuid,text,uuid,uuid,text,text,text,text,integer,text)'),'EXECUTE')
      AND NOT has_table_privilege('authenticated',(SELECT object_oid FROM private_relations WHERE relation_name='paper_register_bar_tiles'),'SELECT')
      AND NOT has_table_privilege('authenticated',(SELECT object_oid FROM private_relations WHERE relation_name='own_register_merch_tiles'),'SELECT')
      AND position('own_register_checkout_not_available' IN pg_get_functiondef(
       to_regprocedure('public.upt_own_register_configure(uuid,uuid,text,text,boolean)'))) > 0
      AND to_regprocedure('public.upt_paper_bar_checkout(uuid,uuid,uuid,integer,jsonb)') IS NULL,false)
  UNION ALL
  SELECT 'admin_event_lifecycle_checklist_is_private', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261204201500')
    AND coalesce(
      has_function_privilege('authenticated',to_regprocedure('public.upt_admin_event_lifecycle_get(uuid)'),'EXECUTE')
      AND NOT has_function_privilege('anon',to_regprocedure('public.upt_admin_event_lifecycle_get(uuid)'),'EXECUTE')
      AND has_function_privilege('authenticated',to_regprocedure('public.upt_admin_event_lifecycle_set(uuid,text,text)'),'EXECUTE')
      AND NOT has_function_privilege('anon',to_regprocedure('public.upt_admin_event_lifecycle_set(uuid,text,text)'),'EXECUTE')
      AND NOT has_table_privilege('authenticated',(SELECT object_oid FROM private_relations WHERE relation_name='admin_event_lifecycle_steps'),'SELECT')
      AND (SELECT relrowsecurity FROM pg_class WHERE oid=(SELECT object_oid FROM private_relations WHERE relation_name='admin_event_lifecycle_steps')),false)
    AND NOT EXISTS (
      SELECT 1 FROM pg_class c, lateral aclexplode(c.relacl) entry
      WHERE c.oid=(SELECT object_oid FROM private_relations WHERE relation_name='admin_event_lifecycle_steps')
      AND entry.grantee IN (0,to_regrole('anon')::oid,to_regrole('authenticated')::oid)
    )
  UNION ALL
  SELECT 'register_global_templates_use_signed_rpc_only', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261204201700')
    AND coalesce(
      has_function_privilege('authenticated',to_regprocedure('public.upt_own_register_template_snapshot(text)'),'EXECUTE')
      AND NOT has_function_privilege('anon',to_regprocedure('public.upt_own_register_template_snapshot(text)'),'EXECUTE')
      AND has_function_privilege('authenticated',to_regprocedure('public.upt_own_register_template_photos(text,uuid[])'),'EXECUTE')
      AND NOT has_function_privilege('anon',to_regprocedure('public.upt_own_register_template_photos(text,uuid[])'),'EXECUTE')
      AND has_function_privilege('authenticated',to_regprocedure('public.upt_own_register_template_edit(text,text,text,jsonb)'),'EXECUTE')
      AND NOT has_function_privilege('anon',to_regprocedure('public.upt_own_register_template_edit(text,text,text,jsonb)'),'EXECUTE')
      AND NOT has_table_privilege('authenticated',(SELECT object_oid FROM private_relations WHERE relation_name='own_register_templates'),'SELECT'),false)
  UNION ALL
  SELECT 'administration_checks_verified_leadership', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261204204200')
    AND coalesce(
      has_function_privilege('authenticated',to_regprocedure('public.upt_my_portal_assignments()'),'EXECUTE')
      AND NOT has_function_privilege('anon',to_regprocedure('public.upt_my_portal_assignments()'),'EXECUTE')
      AND has_function_privilege('authenticated',to_regprocedure('public.upt_can_manage_administration()'),'EXECUTE')
      AND NOT has_function_privilege('anon',to_regprocedure('public.upt_can_manage_administration()'),'EXECUTE')
      AND NOT has_function_privilege('authenticated',(SELECT object_oid FROM private_functions WHERE signature='administration_leadership(uuid)'),'EXECUTE')
      AND position('upt_private.administration_leadership' IN pg_get_functiondef(
       to_regprocedure('public.upt_my_portal_assignments()'))) > 0
      AND position('upt_private.administration_active_recipient' IN pg_get_functiondef(
       to_regprocedure('public.upt_can_manage_administration()'))) > 0,false)
  UNION ALL
  SELECT 'register_layout_library_and_scoped_stock_trigger', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261204205200')
    AND EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261204205400')
    AND coalesce(
      has_function_privilege('authenticated',to_regprocedure('public.upt_register_layout_library_save(text,uuid,text,integer,jsonb)'),'EXECUTE')
      AND NOT has_function_privilege('anon',to_regprocedure('public.upt_register_layout_library_save(text,uuid,text,integer,jsonb)'),'EXECUTE')
      AND has_function_privilege('authenticated',to_regprocedure('public.upt_register_layout_event_assign(uuid,uuid,text,uuid)'),'EXECUTE')
      AND NOT has_function_privilege('anon',to_regprocedure('public.upt_register_layout_event_assign(uuid,uuid,text,uuid)'),'EXECUTE')
      AND NOT has_table_privilege('authenticated',(SELECT object_oid FROM private_relations WHERE relation_name='saved_register_layout_tiles'),'SELECT')
      AND NOT has_table_privilege('authenticated',(SELECT object_oid FROM private_relations WHERE relation_name='event_register_layout_tiles'),'SELECT')
      AND NOT has_function_privilege('authenticated',(SELECT object_oid FROM private_functions WHERE signature='reconcile_event_register_layout(uuid,uuid,text)'),'EXECUTE'),false)
    AND exists(select 1 from pg_trigger where tgrelid=to_regclass('public.inventory_items')
        and tgname='upt_event_register_stock_match' and tgenabled in('O','A')
        and tgfoid=(SELECT object_oid FROM private_functions WHERE signature='on_event_register_stock_match()') and not tgisinternal)
  UNION ALL
  SELECT 'paper_token_tariffs_are_scoped_and_checkout_dormant', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261204214500')
    AND coalesce(
      has_function_privilege('authenticated',to_regprocedure('public.upt_admin_paper_token_tariff_get(uuid)'),'EXECUTE')
      AND NOT has_function_privilege('anon',to_regprocedure('public.upt_admin_paper_token_tariff_get(uuid)'),'EXECUTE')
      AND has_function_privilege('authenticated',to_regprocedure('public.upt_admin_paper_token_tariff_save(uuid,integer,integer,boolean,integer,integer[],integer)'),'EXECUTE')
      AND NOT has_function_privilege('anon',to_regprocedure('public.upt_admin_paper_token_tariff_save(uuid,integer,integer,boolean,integer,integer[],integer)'),'EXECUTE')
      AND NOT has_table_privilege('authenticated',(SELECT object_oid FROM private_relations WHERE relation_name='paper_token_tariffs'),'SELECT')
      AND (SELECT relrowsecurity FROM pg_class WHERE oid=(SELECT object_oid FROM private_relations WHERE relation_name='paper_token_tariffs'))
      AND to_regprocedure('public.upt_paper_bar_checkout(uuid,uuid,uuid,integer,jsonb)') IS NULL,false)
  UNION ALL
  SELECT 'role_watcher_health_checks_are_private', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261205084500')
    AND coalesce(
      NOT has_function_privilege('authenticated',(SELECT object_oid FROM private_functions WHERE signature='check_role_operational_automation(text)'),'EXECUTE')
      AND NOT has_function_privilege('anon',(SELECT object_oid FROM private_functions WHERE signature='check_role_operational_automation(text)'),'EXECUTE'),false)
  UNION ALL
  SELECT 'event_onboarding_requires_current_briefings', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261205122900')
    AND coalesce(
      NOT has_function_privilege('authenticated',(SELECT object_oid FROM private_functions WHERE signature='event_onboarding_current_steps(uuid,uuid)'),'EXECUTE')
      AND NOT has_function_privilege('anon',(SELECT object_oid FROM private_functions WHERE signature='event_onboarding_current_steps(uuid,uuid)'),'EXECUTE'),false)
  UNION ALL
  SELECT 'promotion_assignment_scope_is_installed', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261205131000')
    AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.task_assignments')
      AND attname='portal_scope' AND NOT attisdropped)
    AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid=to_regclass('public.task_assignments')
      AND tgname='upt_task_assignment_portal_scope' AND NOT tgisinternal AND tgenabled IN ('O','A'))
    AND coalesce((
      SELECT bool_and(
        NOT p.prosecdef AND has_function_privilege('authenticated',p.oid,'EXECUTE')
        AND NOT has_function_privilege('anon',p.oid,'EXECUTE'))
        AND count(p.oid)=3
      FROM (VALUES
        (to_regprocedure('public.upt_admin_assign_event_promotion_task(uuid,uuid)')),
        (to_regprocedure('public.upt_admin_classify_event_task_assignment(uuid,text)')),
        (to_regprocedure('public.upt_my_promotion_assignment_summary()'))) required(oid)
      LEFT JOIN pg_proc p ON p.oid=required.oid
    ),false)
  UNION ALL
  SELECT 'maker_sql_diagnostics_are_owner_bound', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261205140000')
    AND coalesce((
      SELECT p.prosecdef AND p.provolatile='s' AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
        AND has_function_privilege('authenticated',p.oid,'EXECUTE')
        AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
        AND position('upt_private.god_session_valid' in p.prosrc)>0
      FROM pg_proc p WHERE p.oid=to_regprocedure('public.upt_god_sql_diagnostics(text,text)')
    ),false)
  UNION ALL
  SELECT 'own_register_receipt_foundation_is_private', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261205185000')
    AND coalesce((
      SELECT count(rel.oid)=2 AND bool_and(rel.relrowsecurity AND NOT EXISTS (
        SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS subject(role_name)
        CROSS JOIN LATERAL aclexplode(coalesce(rel.relacl,acldefault('r',rel.relowner))) AS privilege
        WHERE CASE WHEN privilege.grantee=0 THEN true
                   ELSE pg_has_role(subject.role_name,privilege.grantee,'USAGE') END))
      FROM (VALUES ((SELECT object_oid FROM private_relations WHERE relation_name='own_register_token_desks')),
                   ((SELECT object_oid FROM private_relations WHERE relation_name='own_register_receipts'))) AS required(oid)
      LEFT JOIN pg_class rel ON rel.oid=required.oid),false)
    AND coalesce((
      SELECT count(p.oid)=3 AND bool_and(p.prosecdef AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
        AND (CASE WHEN p.proname='own_register_signed_staff' THEN p.provolatile='s' AND position('upt_private.is_app_owner' in p.prosrc)>0
                  WHEN p.proname='own_register_lock_operator'
                    AND EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261210125000')
                  THEN p.provolatile='v' AND position('upt_private.own_register_lock_operator_evidence(p_station,p_event,p_workplace,p_session)' in p.prosrc)>0
                  ELSE position('upt_private.own_register_signed_staff()' in p.prosrc)>0 END)
        AND NOT EXISTS (SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS subject(role_name)
         WHERE has_function_privilege(subject.role_name,p.oid,'EXECUTE')))
      FROM (VALUES ((SELECT object_oid FROM private_functions WHERE signature='own_register_lock_operator(text,uuid,uuid,uuid)')),
                   ((SELECT object_oid FROM private_functions WHERE signature='own_register_signed_staff()')),
                   ((SELECT object_oid FROM private_functions WHERE signature='own_register_receipt_for_operator(text,uuid,uuid,uuid,uuid)'))) AS required(oid)
      LEFT JOIN pg_proc p ON p.oid=required.oid),false)
    AND (CASE WHEN EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261210125000') THEN
      EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid=(SELECT object_oid FROM private_relations WHERE relation_name='own_register_receipts')
        AND attname='scheduled_shift_id' AND atttypid='uuid'::regtype AND NOT attnotnull AND NOT atthasdef AND NOT attisdropped)
      AND coalesce((
        SELECT p.prosecdef AND p.provolatile='v' AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
          AND position('upt_private.own_register_signed_staff()' in p.prosrc)>0
          AND position('for share of s' in p.prosrc)>0
          AND position('return query select actor,current_shift;' in p.prosrc)>0
          AND NOT EXISTS (SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS subject(role_name)
            WHERE has_function_privilege(subject.role_name,p.oid,'EXECUTE'))
        FROM pg_proc p WHERE p.oid=(SELECT object_oid FROM private_functions WHERE signature='own_register_lock_operator_evidence(text,uuid,uuid,uuid)')),false)
      AND coalesce((
        SELECT p.prosecdef AND p.provolatile='s' AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
          AND position('upt_private.own_register_assert_admin_event(p_event)' in p.prosrc)>0
          AND position('r.scheduled_shift_id=p_shift' in p.prosrc)>0
          AND position('when not has_unattributed then fingerprint end' in p.prosrc)>0
          AND NOT EXISTS (SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS subject(role_name)
            WHERE has_function_privilege(subject.role_name,p.oid,'EXECUTE'))
        FROM pg_proc p WHERE p.oid=(SELECT object_oid FROM private_functions WHERE signature='own_register_cash_shift_evidence(uuid,uuid,text,uuid)')),false)
      AND coalesce((
        SELECT p.prosecdef AND p.provolatile='v' AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
          AND position('public.upt_is_admin() is not true' in p.prosrc)>0
          AND position('p_confirmed is not true' in p.prosrc)>0
          AND position('own_register_cash_closeout_retry' in p.prosrc)>0
          AND position('snapshot->>''fingerprint'' is distinct from p_fingerprint' in p.prosrc)>0
          AND NOT EXISTS (SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS subject(role_name)
            WHERE has_function_privilege(subject.role_name,p.oid,'EXECUTE'))
        FROM pg_proc p WHERE p.oid=(SELECT object_oid FROM private_functions
         WHERE signature='own_register_confirm_cash_shift_closeout(uuid,uuid,text,uuid,uuid,text,integer,integer,boolean)')),false)
      AND coalesce((
        SELECT p.prosecdef AND p.provolatile='s' AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
          AND position('upt_private.own_register_assert_admin_event(p_event)' in p.prosrc)>0
          AND position('public.upt_is_admin() is not true' in p.prosrc)>0
          AND position('k.scheduled_shift_id=p_shift' in p.prosrc)>0
          AND NOT EXISTS (SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS subject(role_name)
            WHERE has_function_privilege(subject.role_name,p.oid,'EXECUTE'))
        FROM pg_proc p WHERE p.oid=(SELECT object_oid FROM private_functions WHERE signature='own_register_read_cash_shift_closeout(uuid,uuid,text,uuid)')),false)
      AND coalesce((
        SELECT p.prosecdef AND p.provolatile='v' AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
          AND position('public.upt_is_admin() is not true' in p.prosrc)>0
          AND position('clock_timestamp()<c.expires_at' in p.prosrc)>0
          AND position('UPT-QA-REGISTER-' in p.prosrc)>0
          AND NOT EXISTS (SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS subject(role_name)
            WHERE has_function_privilege(subject.role_name,p.oid,'EXECUTE'))
        FROM pg_proc p WHERE p.oid=to_regprocedure(
          'public.upt_own_register_admin_closeout_candidate(text,uuid,uuid,text,uuid,uuid,text,integer,integer,boolean)')),false)
      AND coalesce((
        SELECT rel.relrowsecurity AND NOT EXISTS(
          SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS subject(role_name)
          CROSS JOIN LATERAL aclexplode(coalesce(rel.relacl,acldefault('r',rel.relowner))) privilege
          WHERE CASE WHEN privilege.grantee=0 THEN true
                     ELSE pg_has_role(subject.role_name,privilege.grantee,'USAGE') END)
        FROM pg_class rel WHERE rel.oid=(SELECT object_oid FROM private_relations WHERE relation_name='own_register_cash_closeout_candidate_scopes')),false)
      AND coalesce((
        SELECT rel.relrowsecurity AND NOT EXISTS(
          SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS subject(role_name)
          CROSS JOIN LATERAL aclexplode(coalesce(rel.relacl,acldefault('r',rel.relowner))) privilege
          WHERE CASE WHEN privilege.grantee=0 THEN true
                     ELSE pg_has_role(subject.role_name,privilege.grantee,'USAGE') END)
        FROM pg_class rel WHERE rel.oid=(SELECT object_oid FROM private_relations WHERE relation_name='own_register_cash_shift_closeouts')),false)
      AND EXISTS(SELECT 1 FROM pg_constraint k JOIN pg_index i ON i.indexrelid=k.conindid
        WHERE k.conrelid=(SELECT object_oid FROM private_relations WHERE relation_name='own_register_cash_shift_closeouts')
          AND k.contype='p' AND i.indisvalid
          AND pg_get_constraintdef(k.oid)='PRIMARY KEY (event_id, workplace_id, station, scheduled_shift_id)')
    ELSE to_regprocedure('public.upt_own_register_admin_closeout_candidate(text,uuid,uuid,text,uuid,uuid,text,integer,integer,boolean)') IS NULL
      AND NOT EXISTS (SELECT 1 FROM private_relations WHERE relation_name IN ('own_register_cash_shift_closeouts','own_register_cash_closeout_candidate_scopes'))
      AND NOT EXISTS (SELECT 1 FROM private_functions WHERE signature IN (
        'own_register_lock_operator_evidence(text,uuid,uuid,uuid)','own_register_cash_shift_evidence(uuid,uuid,text,uuid)',
        'own_register_confirm_cash_shift_closeout(uuid,uuid,text,uuid,uuid,text,integer,integer,boolean)',
        'own_register_read_cash_shift_closeout(uuid,uuid,text,uuid)'))
      AND NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid=(SELECT object_oid FROM private_relations WHERE relation_name='own_register_receipts')
        AND attname='scheduled_shift_id' AND NOT attisdropped)
    END)
  UNION ALL
  SELECT 'own_register_settlement_remains_private', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261205192000')
    AND (SELECT count(*)=4 FROM pg_attribute WHERE attrelid=(SELECT object_oid FROM private_relations WHERE relation_name='own_register_receipts')
      AND attname IN ('checkout_intent','token_strip_size','token_revision','bar_eco_cup') AND NOT attisdropped)
    AND coalesce((
      SELECT p.prosecdef AND p.provolatile='v' AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
        AND position('own_register_price_changed' in p.prosrc)>0
        AND position('tile.price<>(element->>''unitVouchers'')::integer' in p.prosrc)>0
        AND position('tile.price<>(element->>''unitCents'')::integer' in p.prosrc)>0
        AND (NOT EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261210125000')
          OR (position('upt_private.own_register_lock_operator_evidence(p_station,p_event,p_workplace,p_session)' in p.prosrc)>0
            AND position('eco_receipt,booked_shift_id);' in p.prosrc)>0
            AND position('own_register_cash_shift_closed' in p.prosrc)>0))
        AND NOT EXISTS (SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS subject(role_name)
          WHERE has_function_privilege(subject.role_name,p.oid,'EXECUTE'))
      FROM pg_proc p WHERE p.oid=(SELECT object_oid FROM private_functions WHERE signature='settle_own_register_checkout(text,uuid,uuid,uuid,uuid,integer,jsonb,integer,integer)')),false)
    AND coalesce((
      SELECT rel.relrowsecurity AND NOT EXISTS (
        SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS subject(role_name)
        CROSS JOIN LATERAL aclexplode(coalesce(rel.relacl,acldefault('r',rel.relowner))) AS privilege
        WHERE CASE WHEN privilege.grantee=0 THEN true
                   ELSE pg_has_role(subject.role_name,privilege.grantee,'USAGE') END)
      FROM pg_class rel WHERE rel.oid=(SELECT object_oid FROM private_relations WHERE relation_name='own_register_request_outcomes')),false)
    AND EXISTS (SELECT 1 FROM pg_constraint k JOIN pg_index i ON i.indexrelid=k.conindid
      WHERE k.conrelid=(SELECT object_oid FROM private_relations WHERE relation_name='own_register_request_outcomes')
        AND k.contype='p' AND i.indisvalid
        AND pg_get_constraintdef(k.oid)='PRIMARY KEY (event_id, station, request_id)')
    AND coalesce((
      SELECT count(p.oid)=2 AND bool_and(p.prosecdef AND p.provolatile=required.volatility
        AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
        AND NOT EXISTS (SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS subject(role_name)
          WHERE has_function_privilege(subject.role_name,p.oid,'EXECUTE')))
      FROM (VALUES
        ((SELECT object_oid FROM private_functions WHERE signature='close_own_register_unbooked_request(text,uuid,uuid,uuid,uuid,boolean)'),'v'::"char"),
        ((SELECT object_oid FROM private_functions WHERE signature='own_register_unbooked_for_operator(text,uuid,uuid,uuid,uuid)'),'s'::"char")
      ) required(oid,volatility) LEFT JOIN pg_proc p ON p.oid=required.oid),false)
    AND coalesce((
      SELECT position('upt_private.own_register_lock_operator(p_station,p_event,p_workplace,active_session)' in p.prosrc)>0
        AND position('old.ended_at between old.started_at and active_started' in p.prosrc)>0
        AND position('upt_private.current_session_workplace(old.id)=p_workplace' in p.prosrc)>0
      FROM pg_proc p WHERE p.oid=(SELECT object_oid FROM private_functions WHERE signature='close_own_register_unbooked_request(text,uuid,uuid,uuid,uuid,boolean)')),false)
    AND coalesce((
      SELECT NOT p.prosecdef AND p.provolatile='s' AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
        AND NOT EXISTS (SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS subject(role_name)
          WHERE has_function_privilege(subject.role_name,p.oid,'EXECUTE'))
      FROM pg_proc p WHERE p.oid=(SELECT object_oid FROM private_functions WHERE signature='own_register_assert_paper_balance(uuid)')),false)
    AND coalesce((
      SELECT position('upt_private.own_register_assert_paper_balance' in p.prosrc)>0
      FROM pg_proc p WHERE p.oid=(SELECT object_oid FROM private_functions WHERE signature='settle_own_register_checkout(text,uuid,uuid,uuid,uuid,integer,jsonb,integer,integer)')),false)
    AND to_regprocedure('public.upt_own_register_assert_paper_balance(uuid)') IS NULL
    AND to_regprocedure('public.upt_close_own_register_unbooked_request(text,uuid,uuid,uuid,uuid,boolean)') IS NULL
  UNION ALL
  SELECT 'own_register_report_remains_private', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261205195500')
    AND coalesce((
      SELECT p.prosecdef AND p.provolatile='s' AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
        AND position('jsonb_build_object(''bookedWorkplaces'',desks)' in p.prosrc)>0
        AND position('recorded_issued::bigint*2' in p.prosrc)>0
        AND position('legacy_collected=0' in p.prosrc)>0
        AND position('jsonb_build_object(''outstandingHalfUnits'',null)' in p.prosrc)>0
        AND NOT EXISTS (SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS subject(role_name)
          WHERE has_function_privilege(subject.role_name,p.oid,'EXECUTE'))
      FROM pg_proc p WHERE p.oid=(SELECT object_oid FROM private_functions WHERE signature='own_register_report(text,uuid,uuid,uuid)')),false)
  UNION ALL
  SELECT 'own_register_admin_report_is_signed_read_only', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261205232000')
    AND coalesce((
      SELECT p.prosecdef AND p.provolatile='s' AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
        AND has_function_privilege('authenticated',p.oid,'EXECUTE')
        AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
        AND NOT has_function_privilege('service_role',p.oid,'EXECUTE')
        AND position('upt_private.own_register_assert_admin_event' in p.prosrc)>0
      FROM pg_proc p WHERE p.oid=to_regprocedure('public.upt_own_register_admin_report(uuid,uuid)')),false)
  UNION ALL
  SELECT 'own_register_correction_evidence_is_private', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261206000600')
    AND coalesce((
      SELECT c.relrowsecurity AND NOT EXISTS (
        SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS subject(role_name)
        CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) AS privilege
        WHERE CASE WHEN privilege.grantee=0 THEN true
                   ELSE pg_has_role(subject.role_name,privilege.grantee,'USAGE') END)
      FROM pg_class c WHERE c.oid=(SELECT object_oid FROM private_relations WHERE relation_name='own_register_correction_evidence')),false)
    AND coalesce((
      SELECT count(p.oid)=2 AND bool_and(p.prosecdef AND p.provolatile=required.volatility
        AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
        AND NOT EXISTS (SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS subject(role_name)
          WHERE has_function_privilege(subject.role_name,p.oid,'EXECUTE')))
      FROM (VALUES
        ((SELECT object_oid FROM private_functions WHERE signature='own_register_request_correction(uuid,uuid,uuid,uuid,text)'),'v'::"char"),
        ((SELECT object_oid FROM private_functions WHERE signature='own_register_correction_review(uuid,uuid,uuid)'),'s'::"char")
      ) required(oid,volatility) LEFT JOIN pg_proc p ON p.oid=required.oid),false)
    AND coalesce((
      SELECT p.prosecdef AND p.provolatile='s' AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
        AND position('upt_private.own_register_assert_admin_event' in p.prosrc)>0
        AND position('upt_private.own_register_correction_evidence' in p.prosrc)>0
        AND position('recentCorrections' in p.prosrc)>0
        AND has_function_privilege('authenticated',p.oid,'EXECUTE')
        AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
        AND NOT has_function_privilege('service_role',p.oid,'EXECUTE')
      FROM pg_proc p WHERE p.oid=to_regprocedure('public.upt_own_register_admin_report(uuid,uuid)')),false)
  UNION ALL
  SELECT 'own_register_operator_catalogue_is_private', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261206080600')
    AND coalesce((
      SELECT p.prosecdef AND p.provolatile='v' AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
        AND position('upt_private.own_register_lock_operator' in p.prosrc)>0
        AND NOT EXISTS (SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS subject(role_name)
          WHERE has_function_privilege(subject.role_name,p.oid,'EXECUTE'))
      FROM pg_proc p WHERE p.oid=(SELECT object_oid FROM private_functions WHERE signature='own_register_operator_catalogue(text,uuid,uuid,uuid)')),false)
    AND coalesce((
      SELECT p.prosecdef AND p.provolatile='v' AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
        AND position('upt_private.own_register_lock_operator' in p.prosrc)>0
        AND NOT EXISTS (SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS subject(role_name)
          WHERE has_function_privilege(subject.role_name,p.oid,'EXECUTE'))
        AND position('upt_private.own_register_signed_staff()' in p.prosrc)>0
      FROM pg_proc p WHERE p.oid=(SELECT object_oid FROM private_functions WHERE signature='own_register_current_operator_scope()')),false)
    AND to_regprocedure('public.upt_own_register_current_operator_scope()') IS NULL
    AND to_regprocedure('public.upt_own_register_operator_catalogue(text,uuid,uuid,uuid)') IS NULL
    AND coalesce((
      SELECT c.relrowsecurity AND NOT EXISTS (
        SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS subject(role_name)
        CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) AS privilege
        WHERE CASE WHEN privilege.grantee=0 THEN true
                   ELSE pg_has_role(subject.role_name,privilege.grantee,'USAGE') END)
      FROM pg_class c WHERE c.oid=(SELECT object_oid FROM private_relations WHERE relation_name='own_register_transport_release')),false)
    AND EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid=(SELECT object_oid FROM private_relations
      WHERE relation_name='own_register_transport_release') AND k.conname='own_register_rehearsal_requires_scope'
      AND k.contype='c' AND k.convalidated)
    AND coalesce((
      SELECT p.prosecdef AND p.provolatile='v' AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
        AND position('upt_private.own_register_signed_staff()' in p.prosrc)>0
        AND position('upt_private.own_register_transport_release' in p.prosrc)>0
        AND position('r.test_operator_id=auth.uid()' in p.prosrc)>0
        AND position('UPT-QA-REGISTER-' in p.prosrc)>0
        AND position('p_event is distinct from scoped_event' in p.prosrc)>0
        AND NOT EXISTS (SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS subject(role_name)
          WHERE has_function_privilege(subject.role_name,p.oid,'EXECUTE'))
      FROM pg_proc p WHERE p.oid=to_regprocedure(
        'public.upt_own_register_staff_transport(text,text,uuid,uuid,uuid,uuid,integer,jsonb,integer,integer,boolean)')),false)
  UNION ALL
  SELECT 'paper_eco_cup_tariff_is_scoped', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261206174800')
    AND coalesce((
      SELECT p.prosecdef AND p.provolatile='v' AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
        AND position('upt_private.save_paper_token_tariff' in p.prosrc)>0
        AND has_function_privilege('authenticated',p.oid,'EXECUTE')
        AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
        AND NOT has_function_privilege('service_role',p.oid,'EXECUTE')
      FROM pg_proc p WHERE p.oid=to_regprocedure(
        'public.upt_admin_paper_token_tariff_eco_save(uuid,integer,integer,boolean,integer,integer[],integer,integer)')),false)
    AND coalesce((
      SELECT p.prosecdef AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
        AND position('upt_private.own_register_assert_admin_event' in p.prosrc)>0
        AND NOT EXISTS (SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS subject(role_name)
          WHERE has_function_privilege(subject.role_name,p.oid,'EXECUTE'))
      FROM pg_proc p WHERE p.oid=(SELECT object_oid FROM private_functions
        WHERE signature='save_paper_token_tariff(uuid,integer,integer,boolean,integer,integer[],integer,integer,boolean)')),false)
    AND EXISTS (SELECT 1 FROM pg_constraint c
      WHERE c.conrelid=(SELECT object_oid FROM private_relations WHERE relation_name='paper_token_tariffs')
        AND c.conname='paper_token_eco_cup_exact' AND c.contype='c' AND c.convalidated)
  UNION ALL
  SELECT 'pending_register_layout_is_generation_bound', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261206222800')
    AND coalesce((
      SELECT p.prosecdef AND p.provolatile='v' AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
        AND position('upt_private.own_register_lock_catalogue(p_event,p_workplace,p_station)' in p.prosrc)>0
        AND position('locked.generation<>p_generation' in p.prosrc)>0
        AND position('locked.state<>''pending''' in p.prosrc)>0
        AND has_function_privilege('authenticated',p.oid,'EXECUTE')
        AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
        AND NOT has_function_privilege('service_role',p.oid,'EXECUTE')
      FROM pg_proc p WHERE p.oid=to_regprocedure(
        'public.upt_register_layout_event_change_pending(uuid,uuid,text,uuid,uuid)')),false)
    AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid=(SELECT object_oid FROM private_relations
      WHERE relation_name='event_register_layout_selections') AND a.attname='generation'
      AND a.atttypid='uuid'::regtype AND a.attnotnull AND a.atthasdef AND NOT a.attisdropped)
    AND coalesce(position('existing=''pending''' in pg_get_functiondef(
      to_regprocedure('public.upt_register_layout_event_assign(uuid,uuid,text,uuid)'))) > 0,false)
  UNION ALL
  SELECT 'own_register_operator_photo_remains_private', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261207032100')
    AND coalesce((
      SELECT p.prosecdef AND p.provolatile='v' AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
        AND position('upt_private.own_register_lock_operator(p_station,p_event,p_workplace,p_session)' in p.prosrc)>0
        AND position('b.event_id=p_event and b.workplace_id=p_workplace and b.archived_at is null' in p.prosrc)>0
        AND position('m.event_id=p_event and m.workplace_id=p_workplace and m.archived_at is null' in p.prosrc)>0
        AND NOT EXISTS (SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS subject(role_name)
          WHERE has_function_privilege(subject.role_name,p.oid,'EXECUTE'))
      FROM pg_proc p WHERE p.oid=(SELECT object_oid FROM private_functions
        WHERE signature='own_register_operator_photo(text,uuid,uuid,uuid,uuid)')),false)
    AND coalesce((
      SELECT position('upt_private.own_register_operator_photo(p_station,p_event,p_workplace,p_session,p_request)' in p.prosrc)>0
       AND NOT EXISTS (SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS subject(role_name)
        WHERE has_function_privilege(subject.role_name,p.oid,'EXECUTE'))
      FROM pg_proc p WHERE p.oid=to_regprocedure(
       'public.upt_own_register_staff_transport(text,text,uuid,uuid,uuid,uuid,integer,jsonb,integer,integer,boolean)')),false)
    AND coalesce((
      SELECT position('upt_private.own_register_assert_paper_balance' in p.prosrc)>0
      FROM pg_proc p WHERE p.oid=(SELECT object_oid FROM private_functions WHERE signature='own_register_operator_catalogue(text,uuid,uuid,uuid)')),false)
  UNION ALL
  SELECT 'backstage_checklist_updates_are_independent', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261207102200')
    AND coalesce((
      SELECT p.prosecdef AND p.provolatile='v'
       AND p.proconfig @> ARRAY['search_path=pg_catalog, public, upt_private']::text[]
       AND position('upt_private.artist_backstage_can_view(v_event,v_actor)' in p.prosrc)>0
       AND position('public.upt_is_approved()' in p.prosrc)>0
       AND position(('for up'||'date') in p.prosrc)>0
       AND position('drinks_ready=coalesce(p_drinks_ready,drinks_ready)' in p.prosrc)>0
       AND position('artist_received=coalesce(p_artist_received,artist_received)' in p.prosrc)>0
       AND has_function_privilege('authenticated',p.oid,'EXECUTE')
       AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
      FROM pg_proc p WHERE p.oid=to_regprocedure(
       'public.upt_backstage_artist_checklist_update(uuid,boolean,boolean)')),false)
  UNION ALL
  SELECT 'driver_trip_status_is_serialized', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261207115000')
    AND coalesce((
      SELECT p.prosecdef AND p.provolatile='v'
       AND p.proconfig @> ARRAY['search_path=pg_catalog, public, upt_private']::text[]
       AND position('v_actor uuid:=auth.uid()' in p.prosrc)>0
       AND position('a.user_id=v_actor' in p.prosrc)>0
       AND position(('for up'||'date') in p.prosrc)>0
       AND position('if v_current=p_status then return' in p.prosrc)>0
       AND position('errcode=''55000''' in p.prosrc)>0
       AND has_function_privilege('authenticated',p.oid,'EXECUTE')
       AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
      FROM pg_proc p WHERE p.oid=to_regprocedure(
       'public.upt_driver_set_trip_status(uuid,text,timestamptz)')),false)
  UNION ALL
  SELECT 'own_register_admin_receipt_is_exact_read_only', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261207232400')
    AND coalesce((
      SELECT p.prosecdef AND p.provolatile='s' AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
       AND position('upt_private.own_register_assert_admin_event(p_event)' in p.prosrc)>0
       AND position('r.event_id=p_event and r.workplace_id=p_workplace and r.id=p_receipt' in p.prosrc)>0
       AND position('jsonb_array_elements(r.operation_lines)' in p.prosrc)>0
       AND position('''lines'',r.operation_lines' in p.prosrc)=0
       AND position('tileId' in p.prosrc)=0
       AND position('operator_id' in p.prosrc)=0 AND position('work_session_id' in p.prosrc)=0
       AND has_function_privilege('authenticated',p.oid,'EXECUTE')
       AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
       AND NOT has_function_privilege('service_role',p.oid,'EXECUTE')
      FROM pg_proc p WHERE p.oid=to_regprocedure('public.upt_own_register_admin_receipt(uuid,uuid,uuid)')),false)
  UNION ALL
  SELECT 'own_register_review_intake_requires_confirmation', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261207235400')
    AND coalesce((
      SELECT p.prosecdef AND p.provolatile='v' AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
       AND position('p_confirmed is distinct from true' in p.prosrc)>0
       AND position('upt_private.own_register_request_correction(p_event,p_workplace,p_receipt,p_request,p_reason)' in p.prosrc)>0
       AND has_function_privilege('authenticated',p.oid,'EXECUTE')
       AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
       AND NOT has_function_privilege('service_role',p.oid,'EXECUTE')
      FROM pg_proc p WHERE p.oid=to_regprocedure('public.upt_own_register_admin_request_review(uuid,uuid,uuid,uuid,text,boolean)')),false)
  UNION ALL
  SELECT 'own_register_review_pages_are_scoped_read_only', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261208005200')
    AND coalesce((
      SELECT p.prosecdef AND p.provolatile='s' AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
       AND position('upt_private.own_register_assert_admin_event(p_event)' in p.prosrc)>0
       AND position('(v.requested_at,v.id)<(anchor_time,p_after_case)' in p.prosrc)>0
       AND position('limit 11' in p.prosrc)>0
       AND position('requested_by' in p.prosrc)=0 AND position('operator_id' in p.prosrc)=0
       AND has_function_privilege('authenticated',p.oid,'EXECUTE')
       AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
       AND NOT has_function_privilege('service_role',p.oid,'EXECUTE')
      FROM pg_proc p WHERE p.oid=to_regprocedure('public.upt_own_register_admin_review_page(uuid,uuid,uuid)')),false)
  UNION ALL
  SELECT 'own_register_review_disposition_is_admin_confirmed', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261208012200')
    AND coalesce((
      SELECT p.prosecdef AND p.provolatile='v' AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
       AND position('upt_private.own_register_assert_admin_event(p_event)' in p.prosrc)>0
       AND position('upt_private.own_register_can_close_review() is not true' in p.prosrc)>0
       AND position('p_confirmed is distinct from true' in p.prosrc)>0
       AND position(('on conflict(case_id) d'||'o nothing') in p.prosrc)>0
       AND has_function_privilege('authenticated',p.oid,'EXECUTE')
       AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
       AND NOT has_function_privilege('service_role',p.oid,'EXECUTE')
      FROM pg_proc p WHERE p.oid=to_regprocedure('public.upt_own_register_admin_close_review(uuid,uuid,uuid,boolean)')),false)
    AND coalesce((SELECT r.relrowsecurity AND NOT EXISTS (
      SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS subject(role_name)
      CROSS JOIN LATERAL aclexplode(coalesce(r.relacl,acldefault('r',r.relowner))) AS privilege
      WHERE CASE WHEN privilege.grantee=0 THEN true
                 ELSE pg_has_role(subject.role_name,privilege.grantee,'USAGE') END)
      FROM pg_class r WHERE r.oid=(SELECT object_oid FROM private_relations WHERE relation_name='own_register_review_dispositions')),false)
    AND coalesce((SELECT p.prosecdef AND p.provolatile='s' AND position('p.role=''admin''' in p.prosrc)>0
      AND NOT EXISTS (SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS subject(role_name)
       WHERE has_function_privilege(subject.role_name,p.oid,'EXECUTE'))
      FROM pg_proc p WHERE p.oid=(SELECT object_oid FROM private_functions WHERE signature='own_register_can_close_review()')),false)
    AND coalesce((SELECT p.provolatile='s' AND position('correctionCaseSetSha256' in p.prosrc)>0
      AND position('where p_workplace is null and r.event_id=p_event' in p.prosrc)>0
      AND position('limit 201' in p.prosrc)>0
      AND position('having count(*) between 11 and 200' in p.prosrc)>0
      FROM pg_proc p WHERE p.oid=to_regprocedure('public.upt_own_register_admin_report(uuid,uuid)')),false)
  UNION ALL
  SELECT 'administration_event_draft_location_is_signed', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261208175001')
    AND coalesce((
      SELECT p.prosecdef AND p.provolatile='v' AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
       AND position('v_actor uuid := auth.uid()' in p.prosrc)>0
       AND position('public.upt_administration_save_event_draft(p_event_id,p_name,p_start_at,p_end_at,p_venue)' in p.prosrc)>0
       AND position('where e.id=v_event and e.status=''draft''' in p.prosrc)>0
       AND position('(p_latitude is null)<>(p_longitude is null)' in p.prosrc)>0
       AND position('p_latitude not between -90 and 90 or p_longitude not between -180 and 180' in p.prosrc)>0
       AND has_function_privilege('authenticated',p.oid,'EXECUTE')
       AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
       AND NOT has_function_privilege('service_role',p.oid,'EXECUTE')
      FROM pg_proc p WHERE p.oid=to_regprocedure(
       'public.upt_administration_save_located_event_draft(uuid,text,timestamptz,timestamptz,text,text,numeric,numeric)')),false)
  UNION ALL
  SELECT 'maker_error_closure_checks_latest_occurrence', true,
    EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261208191937')
    AND coalesce((
      SELECT p.prosecdef AND p.provolatile='v' AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
       AND position('p_expected_last_reported_at,p_expected_reported_count,true' in p.prosrc)>0
       AND has_function_privilege('authenticated',p.oid,'EXECUTE')
       AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
       AND NOT has_function_privilege('service_role',p.oid,'EXECUTE')
      FROM pg_proc p WHERE p.oid=to_regprocedure(
       'public.upt_god_error_report_resolve_verified(text,uuid,text,timestamptz,integer)')),false)
    AND coalesce((
      SELECT p.prosecdef AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
       AND position('upt_private.god_session_valid(p_token) is not true' in p.prosrc)>0
       AND position('r.last_reported_at=p_expected_last_reported_at and r.reported_count=p_expected_reported_count' in p.prosrc)>0
       AND position('r.status in (''reported'',''processing'',''needs_maker'',''maker_working'',''failed'')' in p.prosrc)>0
       AND position('if not found then return false;end if;' in p.prosrc)>0
       AND NOT EXISTS (SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role')) AS subject(role_name)
        WHERE has_function_privilege(subject.role_name,p.oid,'EXECUTE'))
      FROM pg_proc p WHERE p.oid=(SELECT object_oid FROM private_functions
       WHERE signature='finish_maker_error_report(text,uuid,text,timestamp with time zone,integer,boolean)')),false)
    AND coalesce((
      SELECT p.prosecdef AND p.provolatile='s' AND p.proconfig @> ARRAY['search_path=pg_catalog']::text[]
       AND position('upt_private.god_session_valid(p_token) is not true' in p.prosrc)>0
       AND position('where r.id=p_report and r.status in' in p.prosrc)>0
       AND has_function_privilege('authenticated',p.oid,'EXECUTE')
       AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
       AND NOT has_function_privilege('service_role',p.oid,'EXECUTE')
      FROM pg_proc p WHERE p.oid=to_regprocedure('public.upt_god_open_error_report(text,uuid)')),false)
  UNION ALL
  SELECT 'artist_signature_cancellation_requires_authenticated_rpc', true,
    coalesce((SELECT NOT p.prosecdef
      AND has_function_privilege('authenticated',p.oid,'EXECUTE')
      AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
      FROM pg_proc p WHERE p.oid=to_regprocedure(
       'public.upt_cancel_artist_signature_preparation(uuid)')),false)
  UNION ALL
  SELECT 'personnel_role_revision_guard_is_signed_invoker', true,
    coalesce((SELECT NOT p.prosecdef
      AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
      AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
      AND position('pg_advisory_xact_lock' IN pg_get_functiondef(p.oid)) > 0
      AND position('p_expected_updated_at' IN pg_get_functiondef(p.oid)) > 0
      FROM pg_proc p
      WHERE p.oid=to_regprocedure('public.upt_admin_set_personnel_roles_if_current(uuid,text,text,boolean,timestamptz,integer)')),false)
  UNION ALL
  SELECT 'main_tip_migration_in_history', false,
    EXISTS(SELECT 1 FROM installed_release_migrations
      WHERE version='20261213090305')
)
SELECT name,required,passed,
  CASE WHEN passed THEN 'PASS'
       WHEN required THEN 'BLOCK RELEASE'
       ELSE 'REVIEW ALIGNMENT' END AS verdict
FROM checks
ORDER BY required DESC,name;
