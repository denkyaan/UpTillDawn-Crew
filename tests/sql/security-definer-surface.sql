-- Security-definer surface regression.
-- Public SECURITY DEFINER RPCs are intentionally used for validated workflows.
-- PUBLIC and anonymous execute are forbidden for this SECURITY DEFINER surface.
-- The retired pre-auth admin login guard/failure RPCs are service-only. God Mode
-- requires an authenticated permanent-maker session.

BEGIN;

-- Verify the private authorization boundaries themselves before recognizing
-- exact delegated entry points. Signature, scope and first executed call
-- are checked; a similarly named helper or a mention in a comment cannot pass.
CREATE TEMP TABLE register_verified_delegates (rpc regprocedure PRIMARY KEY) ON COMMIT DROP;

DO $register_guards$
DECLARE
  guard_signature text;
  guard_oid regprocedure;
  guard_body text;
  entry record;
  entry_oid regprocedure;
  entry_body text;
BEGIN
  FOREACH guard_signature IN ARRAY ARRAY[
    'upt_private.own_register_assert_admin_event(uuid)',
    'upt_private.own_register_assert_template_access(text)'
  ] LOOP
    guard_oid := to_regprocedure(guard_signature);
    SELECT regexp_replace(p.prosrc, '[[:space:]]+', ' ', 'g')
      INTO guard_body
      FROM pg_proc p
      WHERE p.oid=guard_oid AND p.prosecdef
        AND EXISTS (SELECT 1 FROM unnest(p.proconfig) setting WHERE setting LIKE 'search_path=pg_catalog%');

    IF guard_body IS NULL
       OR has_function_privilege('public', guard_oid, 'EXECUTE')
       OR has_function_privilege('anon', guard_oid, 'EXECUTE')
       OR has_function_privilege('authenticated', guard_oid, 'EXECUTE')
       OR guard_body NOT LIKE '%if auth.uid() is null or public.upt_is_approved() is not true or public.upt_can_manage_administration() is not true then raise exception %42501%'
       OR (guard_signature LIKE '%admin_event%' AND (
         guard_body NOT LIKE '%e.id=p_event and e.status<>%archived%'
         OR guard_body NOT LIKE '%public.upt_is_admin() is true%'
         OR guard_body NOT LIKE '%m.event_id=e.id and m.user_id=auth.uid()%'
         OR guard_body NOT LIKE '%s.event_id=e.id and s.user_id=auth.uid()%'
         OR guard_body NOT LIKE '%then raise exception %own_register_event_scope%42501%'
       ))
    THEN
      RAISE EXCEPTION 'FAIL: register authorization helper is missing, callable by clients, or unscoped: %', guard_signature;
    END IF;
  END LOOP;

  FOR entry IN SELECT * FROM (VALUES
    ('public.upt_admin_paper_token_tariff_get(uuid)', 'own_register_assert_admin_event(p_event)'),
    ('public.upt_own_register_admin_photos(uuid,uuid,uuid[])', 'own_register_assert_admin_event(p_event)'),
    ('public.upt_own_register_admin_save_tile(uuid,uuid,text,uuid,uuid,text,text,text,text,integer,text)', 'own_register_assert_admin_event(p_event)'),
    ('public.upt_register_layout_event_recheck(uuid,uuid,text)', 'own_register_assert_admin_event(p_event)'),
    ('public.upt_register_layout_event_status(uuid,uuid,text)', 'own_register_assert_admin_event(p_event)'),
    ('public.upt_own_register_template_photos(text,uuid[])', 'own_register_assert_template_access(p_station)'),
    ('public.upt_register_layout_library_list(text)', 'own_register_assert_template_access(p_station)'),
    ('public.upt_register_layout_library_load(uuid)', 'own_register_assert_template_access(''bar'')'),
    ('public.upt_register_layout_library_photos(uuid,uuid[])', 'own_register_assert_template_access(''bar'')'),
    ('public.upt_register_layout_library_pick_default(text,uuid)', 'own_register_assert_template_access(p_station)')
  ) AS delegated(signature, guard_call) LOOP
    entry_oid := to_regprocedure(entry.signature);
    SELECT regexp_replace(regexp_replace(p.prosrc, '--[^
]*', '', 'g'), '[[:space:]]+', ' ', 'g')
      INTO entry_body FROM pg_proc p WHERE p.oid=entry_oid;
    IF entry_body IS NULL
       OR strpos(split_part(entry_body, 'begin ', 2), 'perform upt_private.' || entry.guard_call || ';') <> 1
    THEN
      RAISE EXCEPTION 'FAIL: register RPC must enforce its exact scope before touching data: %', entry.signature;
    END IF;
    INSERT INTO register_verified_delegates VALUES (entry_oid);
  END LOOP;

END
$register_guards$;

-- Candidate-only delegates are still mandatory in the full replay. The
-- smaller register-layout fixture rehearses only the baseline block above.
DO $candidate_delegates$
DECLARE
  guard_oid regprocedure;
  guard_body text;
  entry record;
  entry_oid regprocedure;
  entry_body text;
BEGIN
  FOR entry IN SELECT * FROM (VALUES
    ('public.upt_own_register_admin_receipt(uuid,uuid,uuid)', 'own_register_assert_admin_event(p_event)'),
    ('public.upt_own_register_admin_report(uuid,uuid)', 'own_register_assert_admin_event(p_event)'),
    ('public.upt_own_register_admin_review_page(uuid,uuid,uuid)', 'own_register_assert_admin_event(p_event)')
  ) AS delegated(signature, guard_call) LOOP
    entry_oid := to_regprocedure(entry.signature);
    SELECT btrim(regexp_replace(regexp_replace(p.prosrc, '--[^
]*', '', 'g'), '[[:space:]]+', ' ', 'g'))
      INTO entry_body FROM pg_proc p WHERE p.oid=entry_oid AND p.prosecdef
      AND p.proconfig @> ARRAY['search_path=pg_catalog'];
    IF entry_body IS NULL
       OR strpos(split_part(entry_body, 'begin ', 2), 'perform upt_private.' || entry.guard_call || ';') <> 1
    THEN
      RAISE EXCEPTION 'FAIL: register RPC must enforce its exact scope before touching data: %', entry.signature;
    END IF;
    INSERT INTO register_verified_delegates VALUES (entry_oid);
  END LOOP;

  -- Two-step wrappers may be recognized only where the inner scope check
  -- precedes all DML, and the outer body is precisely the reviewed call
  -- (with no SQL before it or argument substitution).
  FOR entry IN SELECT * FROM (VALUES
    ('upt_private.save_paper_token_tariff(uuid,integer,integer,boolean,integer,integer[],integer,integer,boolean)',
     'perform upt_private.own_register_assert_admin_event(p_event);'),
    ('upt_private.own_register_request_correction(uuid,uuid,uuid,uuid,text)',
     'perform upt_private.own_register_assert_admin_event(p_event);'),
    ('upt_private.finish_maker_error_report(text,uuid,text,timestamptz,integer,boolean)',
     'if upt_private.god_session_valid(p_token) is not true then raise exception ''Invalid God Mode session'' using errcode=''42501''; end if;')
  ) AS internal(signature,guard_start) LOOP
    guard_oid := to_regprocedure(entry.signature);
    SELECT btrim(regexp_replace(regexp_replace(p.prosrc, '--[^
]*', '', 'g'), '[[:space:]]+', ' ', 'g'))
      INTO guard_body FROM pg_proc p
      WHERE p.oid=guard_oid AND p.prosecdef AND p.proconfig @> ARRAY['search_path=pg_catalog'];
    IF guard_body IS NULL
       OR has_function_privilege('public', guard_oid, 'EXECUTE')
       OR has_function_privilege('anon', guard_oid, 'EXECUTE')
       OR has_function_privilege('authenticated', guard_oid, 'EXECUTE')
       OR has_function_privilege('service_role', guard_oid, 'EXECUTE')
       OR strpos(split_part(guard_body, 'begin ', 2), entry.guard_start) <> 1
    THEN
      RAISE EXCEPTION 'FAIL: exact private authorization delegate is missing, exposed or does not guard first: %', entry.signature;
    END IF;
  END LOOP;

  -- Establish the nested Maker session boundary before accepting either
  -- closure RPC. An ordinary signed account or expired token is not enough.
  guard_oid := to_regprocedure('upt_private.god_session_valid(text)');
  SELECT btrim(regexp_replace(p.prosrc, '[[:space:]]+', ' ', 'g'))
    INTO guard_body FROM pg_proc p WHERE p.oid=guard_oid AND p.prosecdef
    AND EXISTS (SELECT 1 FROM unnest(p.proconfig) setting WHERE setting LIKE 'search_path=pg_catalog%');
  IF guard_body IS NULL
     OR has_function_privilege('public', guard_oid, 'EXECUTE')
     OR has_function_privilege('anon', guard_oid, 'EXECUTE')
     OR has_function_privilege('authenticated', guard_oid, 'EXECUTE')
     OR guard_body IS DISTINCT FROM
        $maker_auth$select auth.uid() is not null and upt_private.is_app_owner(auth.uid()) and p_token is not null and length(p_token) between 32 and 256 and exists( select 1 from upt_private.god_mode_sessions s where s.token_hash=extensions.digest(p_token,'sha256') and s.expires_at>now() );$maker_auth$
  THEN
    RAISE EXCEPTION 'FAIL: Maker closure does not use a private owner-and-expiry-bound session verifier';
  END IF;

  FOR entry IN SELECT * FROM (VALUES
    ('public.upt_admin_paper_token_tariff_save(uuid,integer,integer,boolean,integer,integer[],integer)',
     'select upt_private.save_paper_token_tariff(p_event,p_voucher,p_strip,p_half,p_minimum,p_tiles,p_revision,null,true)'),
    ('public.upt_admin_paper_token_tariff_eco_save(uuid,integer,integer,boolean,integer,integer[],integer,integer)',
     'select upt_private.save_paper_token_tariff(p_event,p_voucher,p_strip,p_half,p_minimum,p_tiles,p_revision,p_cup_cents,false)'),
    ('public.upt_god_error_report_resolve_verified(text,uuid,text,timestamptz,integer)',
     'select upt_private.finish_maker_error_report(p_token,p_report,p_note,p_expected_last_reported_at,p_expected_reported_count,true)'),
    ('public.upt_god_error_report_resolve(text,uuid,text)',
     $body$begin if not upt_private.finish_maker_error_report(p_token,p_report,p_note,null,null,false) then raise exception 'Foutrapport niet meer open.' using errcode='55000'; end if; end$body$),
    ('public.upt_own_register_admin_request_review(uuid,uuid,uuid,uuid,text,boolean)',
     $body$begin if p_confirmed is distinct from true then raise exception 'own_register_review_confirmation_required' using errcode='22023'; end if; return upt_private.own_register_request_correction(p_event,p_workplace,p_receipt,p_request,p_reason); end$body$)
  ) AS delegated(signature,exact_body) LOOP
    entry_oid := to_regprocedure(entry.signature);
    SELECT btrim(regexp_replace(regexp_replace(p.prosrc, '--[^
]*', '', 'g'), '[[:space:]]+', ' ', 'g'))
      INTO entry_body FROM pg_proc p WHERE p.oid=entry_oid AND p.prosecdef
      AND p.proconfig @> ARRAY['search_path=pg_catalog'];
    IF entry_body IS DISTINCT FROM entry.exact_body THEN
      RAISE EXCEPTION 'FAIL: signed RPC must delegate exactly to the verified boundary: %', entry.signature;
    END IF;
    INSERT INTO register_verified_delegates VALUES (entry_oid);
  END LOOP;

END
$candidate_delegates$;

DO $surface$
DECLARE
  v_count integer;
  v_unauthorized_rpc_list text;
  staff_guard regprocedure := to_regprocedure('upt_private.own_register_signed_staff()');
  staff_entry regprocedure := to_regprocedure('public.upt_own_register_staff_operational(text,text,uuid,uuid,uuid,uuid,integer,jsonb,integer,integer,boolean)');
  staff_body text;
BEGIN
  -- Ordinary cashier: prove the private actor/role predicate and the exact
  -- first executable statement in its public entry point before accepting it.
  SELECT btrim(regexp_replace(p.prosrc, '[[:space:]]+', ' ', 'g'))
    INTO staff_body FROM pg_proc p WHERE p.oid=staff_guard AND p.prosecdef
    AND p.proconfig=ARRAY['search_path=pg_catalog'];
  IF staff_body IS DISTINCT FROM
      $staff$select auth.uid() is not null and upt_private.is_app_owner(auth.uid()) is false and exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='staff' and p.approved is true and coalesce(p.account_blocked,false) is false);$staff$
     OR has_function_privilege('public',staff_guard,'EXECUTE')
     OR has_function_privilege('anon',staff_guard,'EXECUTE')
     OR has_function_privilege('authenticated',staff_guard,'EXECUTE')
     OR has_function_privilege('service_role',staff_guard,'EXECUTE')
  THEN
    RAISE EXCEPTION 'FAIL: ordinary cashier staff predicate is missing, unscoped or directly callable';
  END IF;

  SELECT btrim(regexp_replace(regexp_replace(p.prosrc, '--[^
]*', '', 'g'), '[[:space:]]+', ' ', 'g'))
    INTO staff_body FROM pg_proc p WHERE p.oid=staff_entry AND p.prosecdef
    AND p.proconfig=ARRAY['search_path=pg_catalog'];
  IF staff_body IS NULL OR
     strpos(staff_body, $staff$declare discovered jsonb; begin if upt_private.own_register_signed_staff() is not true then raise exception 'own_register_transport_unavailable' using errcode='42501'; end if;$staff$) <> 1
     OR NOT has_function_privilege('authenticated',staff_entry,'EXECUTE')
  THEN
    RAISE EXCEPTION 'FAIL: ordinary cashier must check the exact staff predicate before dispatch';
  END IF;
  INSERT INTO register_verified_delegates VALUES (staff_entry);

  SELECT count(*) INTO v_count
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.prosecdef
    AND has_function_privilege('public', p.oid, 'EXECUTE');

  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: % public SECURITY DEFINER function(s) are executable by PUBLIC', v_count;
  END IF;

  SELECT count(*) INTO v_count
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.prosecdef
    AND has_function_privilege('anon', p.oid, 'EXECUTE')
;

  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: % unexpected SECURITY DEFINER function(s) are executable by anon', v_count;
  END IF;

  IF has_function_privilege('anon','public.upt_admin_login_guard(text)','EXECUTE')
     OR has_function_privilege('anon','public.upt_admin_login_failure(text,text,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: retired anonymous admin lockout RPC remains executable';
  END IF;

  IF EXISTS(
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public'
      AND p.prosecdef
      AND has_function_privilege('anon',p.oid,'EXECUTE')
      AND p.proname LIKE 'upt_god_%'
  ) THEN
    RAISE EXCEPTION 'FAIL: anonymous caller can execute a God Mode RPC';
  END IF;

  SELECT count(*) INTO v_count
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.prosecdef
    AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
    AND NOT EXISTS (
      SELECT 1
      FROM unnest(coalesce(p.proconfig, '{}'::text[])) setting
      WHERE setting LIKE 'search_path=%'
    );

  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: % authenticated SECURITY DEFINER function(s) do not pin search_path', v_count;
  END IF;

  -- Preserve the exact deny-by-default predicates while reporting the
  -- offending signature(s). Fresh-isolated replays can expose drift that a
  -- long-lived hosted database no longer contains; never suppress this gate.
  SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.proname)
    INTO v_unauthorized_rpc_list
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.prosecdef
    AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
    AND p.proname LIKE 'upt_%'
    AND position('auth.uid()' in pg_get_functiondef(p.oid)) = 0
    AND position('upt_is_approved' in pg_get_functiondef(p.oid)) = 0
    AND position('upt_is_admin' in pg_get_functiondef(p.oid)) = 0
    AND position('god_session_valid' in pg_get_functiondef(p.oid)) = 0
    -- Delegated authorization is valid only for these explicit internal
    -- workflow boundaries whose callees enforce caller identity/scope.
    AND position('upt_respond_shift' in pg_get_functiondef(p.oid)) = 0
    AND position('inventory_can_view' in pg_get_functiondef(p.oid)) = 0
    AND NOT EXISTS (SELECT 1 FROM register_verified_delegates d WHERE d.rpc=p.oid);
  IF v_unauthorized_rpc_list IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: authenticated Uptilldawn SECURITY DEFINER entry point lacks an explicit authorization primitive: %', v_unauthorized_rpc_list;
  END IF;
END
$surface$;

DO $bootstrap_closed$
BEGIN
  IF to_regprocedure('public.upt_promote_confirmed_info_admin()') IS NOT NULL
     OR to_regprocedure('public.upt_info_admin_bootstrap_open()') IS NOT NULL
     OR to_regprocedure('public.upt_password_change_required()') IS NOT NULL
     OR to_regprocedure('public.upt_mark_password_changed()') IS NOT NULL
     OR to_regclass('upt_private.password_change_required') IS NOT NULL
     OR EXISTS(
       SELECT 1
       FROM pg_trigger t
       JOIN pg_class c ON c.oid=t.tgrelid
       JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE NOT t.tgisinternal
         AND n.nspname='auth'
         AND c.relname='users'
         AND t.tgname='upt_promote_confirmed_info_admin'
     ) THEN
    RAISE EXCEPTION 'FAIL: legacy info-admin bootstrap artifact remains';
  END IF;
END
$bootstrap_closed$;

DO $god_gate$
BEGIN
  IF has_table_privilege('authenticated','upt_private.god_mode_config','SELECT')
     OR has_table_privilege('authenticated','upt_private.god_mode_sessions','SELECT')
     OR has_table_privilege('authenticated','upt_private.god_mode_attempts','SELECT')
     OR has_table_privilege('anon','upt_private.god_mode_config','SELECT')
     OR has_table_privilege('anon','upt_private.god_mode_sessions','SELECT')
     OR has_table_privilege('anon','upt_private.god_mode_attempts','SELECT') THEN
    RAISE EXCEPTION 'FAIL: browser roles can read private God Mode state';
  END IF;

  IF has_function_privilege('anon','public.upt_god_is_configured()','EXECUTE')
     OR has_function_privilege('anon','public.upt_god_set_credentials(text,text)','EXECUTE')
     OR has_function_privilege('anon','public.upt_god_login(text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: anonymous caller can access a retired God Mode credential RPC';
  END IF;

  IF has_function_privilege('authenticated','public.upt_god_is_configured()','EXECUTE')
     OR has_function_privilege('authenticated','public.upt_god_set_credentials(text,text)','EXECUTE')
     OR has_function_privilege('authenticated','public.upt_god_login(text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: retired standalone God Mode credential RPC is still client-executable';
  END IF;

  IF NOT has_function_privilege('authenticated','public.upt_god_login_owner()','EXECUTE')
     OR position(
       'is_app_owner'
       in pg_get_functiondef('public.upt_god_login_owner()'::regprocedure)
     )=0 THEN
    RAISE EXCEPTION 'FAIL: permanent-maker God Mode entry is unavailable or unguarded';
  END IF;

  IF EXISTS(
    SELECT 1
    FROM information_schema.role_table_grants
    WHERE table_schema='public'
      AND table_name='role_ui_rules'
      AND grantee='authenticated'
      AND privilege_type IN ('INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER')
  ) THEN
    RAISE EXCEPTION 'FAIL: authenticated retains direct role_ui_rules mutation privileges';
  END IF;

  IF NOT has_table_privilege('authenticated','public.role_ui_rules','SELECT') THEN
    RAISE EXCEPTION 'FAIL: authenticated cannot read role_ui_rules';
  END IF;
END
$god_gate$;

-- The closure RPCs have no direct session call in the public body. Accept
-- only signatures with exact forwarding and private session proof above.
DO $god_session_surface$
DECLARE
  v_unguarded text;
BEGIN
  SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.oid::regprocedure::text)
  INTO v_unguarded
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public'
    AND p.prosecdef
    AND p.proname LIKE 'upt_god_%'
    AND has_function_privilege('authenticated',p.oid,'EXECUTE')
    AND p.oid <> coalesce(to_regprocedure('public.upt_god_login_owner()')::oid,0)
    AND position('god_session_valid' in pg_get_functiondef(p.oid))=0
    AND position('is_app_owner' in pg_get_functiondef(p.oid))=0
    AND NOT (
      p.oid IN (
        'public.upt_god_error_report_resolve(text,uuid,text)'::regprocedure,
        'public.upt_god_error_report_resolve_verified(text,uuid,text,timestamptz,integer)'::regprocedure
      )
      AND EXISTS (SELECT 1 FROM register_verified_delegates d WHERE d.rpc=p.oid)
    );
  IF v_unguarded IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: authenticated God Mode RPC is not owner/session guarded: %', v_unguarded;
  END IF;
END
$god_session_surface$;

SELECT 'PASS: SECURITY DEFINER surface, closed anonymous admin login mutation surface, permanent-maker-only God Mode and retired standalone credential flow are locked down' AS result;
ROLLBACK;
