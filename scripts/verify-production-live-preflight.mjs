import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {requiredPreflightChecks} from '../modern/tests/required-preflight-checks.mjs'
import {productionRegisterPreflightSql} from './production-register-release-mode.mjs'

const project='eakoavcieossazqzplke'
const reader='upt_production_preflight'
const declarations=new URL('./production-preflight-readonly.sql',import.meta.url)
// Independent policy inventory. SQL may implement these checks, but cannot
// silently decide that one of them is optional or replace it with a new name.
// Adding/removing a required release contract must explicitly update both.
const productionRequiredContracts=Object.freeze([
 'admin_event_lifecycle_checklist_is_private',
 'administration_checks_verified_leadership',
 'administration_event_draft_location_is_signed',
 'administration_event_draft_rpc',
 'administration_payroll_readiness_contract',
 'administration_register_catalog_is_signed_and_dormant',
 'administration_timesheet_label_rpc',
 'approved_gate_rejects_blocked_accounts',
 'artist_signature_cancellation_requires_authenticated_rpc',
 'atomic_available_crew_shift_contract',
 'atomic_responsible_assignment_rpc',
 'automation_scheduler_and_timesheet_trigger_are_private',
 'backstage_checklist_updates_are_independent',
 'chat_read_hotpaths_are_non_mutating',
 'draft_briefings_do_not_notify',
 'draft_rpc_checks_approval_and_revocation',
 'draft_rpc_rejects_unauthenticated',
 'driver_supervisor_binds_actor_to_session',
 'driver_trip_status_is_serialized',
 'event_command_revenue_is_admin_only',
 'event_onboarding_requires_current_briefings',
 'finance_records_exist',
 'integration_permission_rpc',
 'integrations_have_separate_private_store',
 'inventory_asset_form_rpc',
 'maker_error_attempt_lease_contract',
 'maker_error_closure_checks_latest_occurrence',
 'maker_sql_diagnostics_are_owner_bound',
 'own_register_admin_receipt_is_exact_read_only',
 'own_register_admin_report_is_signed_read_only',
 'own_register_correction_evidence_is_private',
 'own_register_operator_catalogue_is_private',
 'own_register_operator_photo_remains_private',
 'own_register_receipt_foundation_is_private',
 'own_register_report_remains_private',
 'own_register_review_disposition_is_admin_confirmed',
 'own_register_review_intake_requires_confirmation',
 'own_register_review_pages_are_scoped_read_only',
 'own_register_settlement_remains_private',
 'owner_mode_is_separate_from_head_admin',
 'owner_mode_rejects_unauthenticated',
 'owner_mode_supports_three_portals',
 'owner_role_mode_setter_present',
 'paper_eco_cup_tariff_is_scoped',
 'paper_token_tariffs_are_scoped_and_checkout_dormant',
 'pending_register_layout_is_generation_bound',
 'personnel_role_revision_guard_is_signed_invoker',
 'private_chat_attachment_types_and_quarantine',
 'private_work_media_document_types',
 'promotion_assignment_scope_is_installed',
 'provider_transaction_records_exist',
 'register_global_templates_use_signed_rpc_only',
 'register_layout_library_and_scoped_stock_trigger',
 'responsible_binds_actor_to_session',
 'retired_pre_qr_attendance_closed_and_qr_flow_enabled',
 'role_watcher_health_checks_are_private',
 'scoped_profiles_and_portal_role_reads',
 'signed_notification_inbox',
 'successful_admin_login_audit_is_own_account_only',
 'task_read_and_manage_bind_actor_to_session',
 'verified_self_scoped_session_context',
])
function requireExactProductionContracts(sql){
 const declared=[...sql.matchAll(/^\s*SELECT '([a-z0-9_]+)', true,/gmi)].map(match=>match[1]).sort()
 if(declared.length!==productionRequiredContracts.length||
   declared.some((name,index)=>name!==productionRequiredContracts[index]))
  throw Error('Production preflight SQL does not declare the exact required contracts')
}
const guard=`SELECT 'ROLE_GUARD', current_user = 'upt_production_preflight' AND
  current_setting('transaction_read_only') = 'on' AND EXISTS (
   SELECT 1 FROM pg_catalog.pg_roles r WHERE r.rolname=current_user AND r.rolcanlogin
    AND NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication)
    AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members m WHERE m.member=r.oid)
  );`


export function productionPreflightConnection(connection){
 // Only the project-bound role with limited metadata reads can be used.
 // Never inherit connection inputs, options or credentials from the host.
 let url
 try{url=new URL(connection)}catch{throw Error('Missing or invalid production preflight connection')}
 const direct=url.hostname==='db.'+project+'.supabase.co'
 const pooler=/^aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(url.hostname)
 const user=direct?reader:reader+'.'+project
 if(url.protocol!=='postgresql:'||(!direct&&!pooler)||url.pathname!=='/postgres'||
    url.search||url.hash||decodeURIComponent(url.username)!==user||
    !url.password||(url.port!==''&&url.port!=='5432'))throw Error('Production preflight must use the dedicated role on the pinned database')
 return {PGHOST:url.hostname,PGPORT:'5432',PGDATABASE:'postgres',PGUSER:user,PGPASSWORD:decodeURIComponent(url.password),
  PGSSLMODE:'verify-full',PGSSLROOTCERT:'system',PGCONNECT_TIMEOUT:'12',
  PGOPTIONS:'-c default_transaction_read_only=on -c statement_timeout=20000 -c lock_timeout=5000'}
}

export function productionLivePreflight({connection,release,registerMode='dormant',execute=execFileSync,sql=readFileSync(declarations,'utf8')}){
 if(!/^[a-f0-9]{40}$/.test(release??''))throw Error('Production preflight requires exact release SHA')
 requireExactProductionContracts(sql)
 const preflight=productionRegisterPreflightSql(sql,registerMode)
 requireExactProductionContracts(preflight)
 const env=productionPreflightConnection(connection)
 let result
 try{
  result=execute('psql',['-X','--no-password','-qAt','-F','|','-v','ON_ERROR_STOP=1'],{
   input:'BEGIN READ ONLY;\n'+guard+'\n'+preflight+'\nROLLBACK;\n',timeout:45_000,maxBuffer:512_000,encoding:'utf8',
   env:{...env,PATH:process.env.PATH??'/usr/bin:/bin',LC_ALL:'C'},stdio:['pipe','pipe','pipe'],
  })
 }catch{
  // Do not surface transport stderr, it may contain connection details.
  throw Error('Production preflight query did not complete successfully')
 }
 if(typeof result!=='string')throw Error('Malformed Production preflight result')
 const [guardResult,...rows]=result.trim().split(/\r?\n/)
 if(guardResult!=='ROLE_GUARD|t')throw Error('Production preflight database role is not read-only and isolated')
 if(rows.some(line=>!/^[a-z0-9_]+\|(?:t\|t\|PASS|t\|f\|BLOCK RELEASE|f\|t\|PASS|f\|f\|REVIEW ALIGNMENT)$/.test(line)))throw Error('Malformed Production preflight result')
 const {required}=requiredPreflightChecks(preflight,rows.join('\n'))
 return {release,registerMode,required:required.length,passed:required.length,preflightSha256:createHash('sha256').update(preflight).digest('hex')}
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{
  const result=productionLivePreflight({connection:process.env.PRODUCTION_PREFLIGHT_DATABASE_URL,release:process.env.RELEASE_SHA,registerMode:process.env.UPT_PRODUCTION_REGISTER_RELEASE_MODE??'dormant'})
  console.log('PRODUCTION_LIVE_PREFLIGHT '+JSON.stringify(result))
 }catch(error){console.error(error.message);process.exitCode=1}
}
