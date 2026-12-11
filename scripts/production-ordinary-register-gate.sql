-- Active unique-ledger cutover, metadata only. It is not a permission grant,
-- an activation switch, or a replacement for the independent dormant proof.
WITH expected_function(name, signature, fingerprint, service_allowed) AS (VALUES
 ('legacy_sale','public.upt_sales_record(uuid,integer,text)','4c270ed82fbb629917f541a2ab42e60f',true),
 ('legacy_refund','public.upt_sales_refund(uuid,integer,text)','1149074a3ebccefbd763579afae84415',true),
 ('own_configure','public.upt_own_register_configure(uuid,uuid,text,text,boolean)','a076d4cd9fb522c7db70d8262c3a60eb',NULL::boolean),
 ('own_operator','public.upt_own_register_staff_operational(text,text,uuid,uuid,uuid,uuid,integer,jsonb,integer,integer,boolean)',NULL::text,false),
 ('drawer_list','public.upt_own_register_admin_drawer_windows(uuid,uuid)',NULL::text,false),
 ('drawer_plan','public.upt_own_register_admin_plan_drawer(uuid,uuid,text,uuid,timestamptz,timestamptz)',NULL::text,false),
 ('drawer_change','public.upt_own_register_admin_change_drawer(uuid,uuid,text,uuid,uuid,timestamptz,timestamptz,boolean)',NULL::text,false),
 ('drawer_count','public.upt_own_register_admin_drawer_count(text,uuid,uuid,text,uuid,uuid,text,integer,integer,boolean)',NULL::text,false)
), function_checks AS (
 SELECT expected.name, COALESCE(p.prosecdef AND
    has_function_privilege('authenticated',p.oid,'EXECUTE')
    AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
    AND (expected.service_allowed IS NULL OR has_function_privilege('service_role',p.oid,'EXECUTE')=expected.service_allowed)
    AND (expected.fingerprint IS NULL OR md5(pg_get_functiondef(p.oid))=expected.fingerprint),false) AS passed
 FROM expected_function expected LEFT JOIN pg_proc p ON p.oid=to_regprocedure(expected.signature)
), private_tables AS (
 SELECT tables.name,c.oid
 FROM (VALUES ('own_register_drawer_windows'),('own_register_drawer_counts'),('own_register_receipts'),('production_ordinary_register_release')) tables(name)
 LEFT JOIN pg_namespace n ON n.nspname='upt_private'
 LEFT JOIN pg_class c ON c.relnamespace=n.oid AND c.relname=tables.name
), table_checks AS (
 SELECT t.name, COALESCE(c.relrowsecurity AND NOT EXISTS (
   SELECT 1 FROM (VALUES ('authenticated'),('anon'),('service_role')) r(name)
   WHERE has_table_privilege(r.name,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      OR has_any_column_privilege(r.name,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
 ),false) AS passed
 FROM private_tables t LEFT JOIN pg_class c ON c.oid=t.oid
), structure_checks AS (
 SELECT 'drawer_window_exclusion' AS name, EXISTS (
   SELECT FROM pg_constraint c
   JOIN pg_index i ON i.indexrelid=c.conindid
   WHERE c.conrelid=(SELECT oid FROM private_tables WHERE name='own_register_drawer_windows')
     AND c.conname='own_register_drawer_windows_no_overlap' AND c.contype='x' AND c.convalidated
     AND i.indisvalid AND i.indisready
     AND pg_get_expr(i.indpred,i.indrelid)='(cancelled_at IS NULL)'
 ) AS passed
 UNION ALL
 SELECT 'receipt_exact_drawer', EXISTS (
   SELECT FROM pg_constraint c
   WHERE c.conrelid=(SELECT oid FROM private_tables WHERE name='own_register_receipts')
     AND c.confrelid=(SELECT oid FROM private_tables WHERE name='own_register_drawer_windows')
     AND c.conname='own_register_receipts_exact_drawer_window' AND c.contype='f' AND c.convalidated
 )
 UNION ALL
 SELECT 'drawer_receipt_triggers', count(*)=2
 FROM (VALUES
   ('own_register_receipt_drawer_window','own_register_assign_drawer_window'),
   ('own_register_receipt_drawer_window_closed','own_register_reject_closed_drawer_receipt')
 ) expected(trigger_name,fn_name)
 JOIN pg_trigger t ON t.tgname=expected.trigger_name
 JOIN pg_proc fn ON fn.oid=t.tgfoid AND fn.proname=expected.fn_name AND fn.pronargs=0
 JOIN pg_namespace n ON n.oid=fn.pronamespace AND n.nspname='upt_private'
 WHERE t.tgrelid=(SELECT oid FROM private_tables WHERE name='own_register_receipts')
   AND t.tgtype=7 -- row, before, insert
   AND t.tgenabled IN ('O','A') AND NOT t.tgisinternal
   AND fn.prosecdef AND fn.proconfig @> ARRAY['search_path=pg_catalog']
   AND NOT has_function_privilege('authenticated',fn.oid,'EXECUTE')
   AND NOT has_function_privilege('anon',fn.oid,'EXECUTE')
   AND NOT has_function_privilege('service_role',fn.oid,'EXECUTE')
 UNION ALL
 SELECT 'ordinary_stage_hold', count(*)=4
 FROM (VALUES
   ('own_register_token_desks','own_register_gate_prod_enable',23),
   ('paper_register_bars','own_register_gate_prod_enable',23),
   ('own_register_merch_desks','own_register_gate_prod_enable',23),
   ('own_register_receipts','own_register_gate_prod_receipt',7)
 ) expected(table_name, trigger_name, trigger_type)
 JOIN pg_namespace n ON n.nspname='upt_private'
 JOIN pg_class c ON c.relnamespace=n.oid AND c.relname=expected.table_name
 JOIN pg_trigger t ON t.tgrelid=c.oid AND t.tgname=expected.trigger_name AND t.tgtype=expected.trigger_type
 JOIN pg_proc fn ON fn.oid=t.tgfoid AND fn.pronamespace=n.oid AND fn.proname='check_production_ordinary_register_hold' AND fn.pronargs=0
 WHERE t.tgenabled IN ('O','A') AND NOT t.tgisinternal
   AND (expected.trigger_type=7 OR t.tgattr::text=(SELECT a.attnum::text FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='enabled'))
   AND fn.prosecdef AND fn.proconfig @> ARRAY['search_path=pg_catalog']
   AND NOT has_function_privilege('authenticated',fn.oid,'EXECUTE')
   AND NOT has_function_privilege('anon',fn.oid,'EXECUTE')
   AND NOT has_function_privilege('service_role',fn.oid,'EXECUTE')
 UNION ALL
 SELECT 'retained_site_workplace_unique_index', EXISTS (
   SELECT FROM pg_index i JOIN pg_class idx ON idx.oid=i.indexrelid
   WHERE i.indrelid=to_regclass('public.workplaces')
   AND i.indexrelid=to_regclass('public.idx_upt_workplaces_event_name')
   AND i.indisvalid AND i.indisready AND i.indisunique AND i.indpred IS NULL AND i.indexprs IS NULL
   AND i.indnkeyatts=2 AND i.indnatts=2
   AND pg_get_indexdef(idx.oid,1,true)='event_id' AND pg_get_indexdef(idx.oid,2,true)='name'
 )
)
SELECT * FROM function_checks UNION ALL SELECT * FROM table_checks UNION ALL SELECT * FROM structure_checks
ORDER BY name;
