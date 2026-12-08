import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const ci=readFileSync('.github/workflows/ci.yml','utf8')
const plan=JSON.parse(readFileSync('supabase/upgrades/production-platform-plan.json','utf8'))
const quarantine='20261109102345'
const historical=ci.indexOf('- name: Verify existing-data production platform upgrade')
const restore=ci.indexOf('- name: Restore latest isolated database after historical upgrade proof')
const lifecycle=ci.indexOf('- name: Full event lifecycle release gate')
const source=ci.slice(restore,lifecycle)

test('historical platform upgrade is validated separately from current security lifecycle',()=>{
 assert.ok(historical>=0&&restore>historical&&lifecycle>restore)
 assert.ok(plan.targetVersion<quarantine,'historical upgrade cannot contain November 9 quarantine')
 assert.match(source,/supabase@2\.117\.0 db reset --local --no-seed/)
 assert.doesNotMatch(source,/db reset[^\n]*(?:--remote|--linked|--db-url)/)
})
test('current isolated database tip and restrictive quarantine must be verified before lifecycle suites',()=>{
 assert.match(source,/expected_latest=/)
 assert.match(source,/actual_latest=/)
 assert.match(source,/supabase_migrations\.schema_migrations/)
 assert.match(source,/actual_latest.*expected_latest/)
 assert.match(source,/upt_all_operational_media_scans_required/)
 assert.match(source,/RESTRICTIVE/)
 assert.match(ci.slice(lifecycle),/tests\/sql\/storage-security\.sql/)
})
test('production deploy is not modified or made dependent on an unvalidated epoch',()=>{
 const deployment=readFileSync('.github/workflows/deploy-cloudflare.yml','utf8')
 assert.match(deployment,/Require successful full CI for exact release commit/)
 assert.match(deployment,/Production Supabase RPC contract/)
})

test('fast validation catches missing or misplaced public RPC types for the new migration bundle',()=>{
 const migrations=[
  '20261205131000_distinguish_new_promotion_task_assignments.sql',
  '20261205140000_owner_bound_god_sql_diagnostics.sql',
  '20261205232000_admin_own_register_report_read.sql',
  '20261206080600_private_own_register_operator_catalogue.sql',
  '20261208005200_admin_register_review_pages.sql',
  '20261208012200_admin_register_review_disposition.sql',
  '20261208175001_administration_event_draft_location.sql',
  '20261208191937_maker_error_closure_requires_current_occurrence.sql',
 ].map(file=>readFileSync('supabase/migrations/'+file,'utf8')).join('\n')
 const declared=[...migrations.matchAll(/^create function public\.([a-z0-9_]+)\(/gmi)].map(match=>match[1])
 assert.equal(declared.length,11)
 const types=readFileSync('types/crew-database.ts','utf8')
 const functions=types.slice(types.indexOf('    Functions: {'),types.indexOf('    Enums: {'))
 const names=[...functions.matchAll(/^      ([a-z0-9_]+):/gm)].map(match=>match[1])
 assert.deepEqual(names,[...new Set(names)].sort(),'public RPCs must follow generated order, without duplicates')
 for(const name of declared)assert.ok(names.includes(name),name+' missing from checked-in public database types')
 assert.match(functions,/upt_own_register_admin_report: \{\n +Args: \{ p_event: string; p_workplace\?: string \}\n +Returns: Json\n/)
 assert.match(functions,/upt_own_register_admin_review_page: \{\n +Args: \{ p_after_case: string; p_event: string; p_workplace\?: string \}\n +Returns: Json\n/)
 assert.match(functions,/upt_own_register_admin_close_review: \{\n +Args: \{\n +p_confirmed: boolean\n +p_event: string\n +p_receipt: string\n +p_workplace: string\n +\}\n +Returns: Json\n/)
 assert.match(functions,/upt_own_register_staff_transport: \{\n +Args: \{\n +p_command: string\n +p_event\?: string\n +p_half_pieces\?: number\n +p_received\?: number\n +p_request\?: string\n +p_session\?: string\n +p_station\?: string\n +p_tariff\?: number\n +p_tender_clear\?: boolean\n +p_tiles\?: Json\n +p_workplace\?: string\n +\}\n +Returns: Json\n/)
 const rpcReference=JSON.parse(readFileSync('modern/scripts/rpc-reference.json','utf8'))
 assert.ok(!rpcReference.requiredPublicRpcNames.includes('upt_own_register_staff_transport'),
  'generation lists public-schema routines regardless of execute grants')
 assert.match(functions,/upt_god_open_error_report: \{\n +Args: \{ p_report: string; p_token: string \}\n +Returns: Json\n/)
 assert.match(functions,/upt_god_sql_diagnostics: \{\n +Args: \{ p_check: string; p_token: string \}\n +Returns: Json\n/)
 assert.match(functions,/upt_my_promotion_assignment_summary: \{\n +Args: never\n +Returns: \{\n +in_progress: number\n +not_started: number\n +unclassified: number\n +\}\[\]/)
})
