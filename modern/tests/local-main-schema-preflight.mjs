// Adapt only the disposable replay's catalog expectation. Hosted Production
// keeps its original dormant requirement; no live preflight imports this file.
import assert from 'node:assert/strict'

const check="'administration_register_catalog_is_signed_and_dormant'"
const dormant=`position('own_register_checkout_not_available' IN pg_get_functiondef(
       to_regprocedure('public.upt_own_register_configure(uuid,uuid,text,text,boolean)'))) > 0`
const active=`EXISTS (SELECT 1 FROM installed_release_migrations WHERE version='20261210164858')
      AND public.upt_ordinary_staff_cashier_ready()
      AND position('public.upt_is_admin() is not true' IN pg_get_functiondef(
       to_regprocedure('public.upt_own_register_configure(uuid,uuid,text,text,boolean)'))) > 0`

export function localMainSchemaPreflight(sql,env){
 assert.equal(env.BOT_DB_URL,'postgresql://postgres:postgres@127.0.0.1:54322/postgres')
 assert.equal(env.BOT_SUPABASE_URL,'http://127.0.0.1:54321')
 const marker=sql.indexOf('SELECT '+check)
 const stop=sql.indexOf('UNION ALL',marker)
 assert.ok(marker>=0&&stop>marker,'MISSING_LOCAL_CASHIER_CATALOG_CHECK')
 const branch=sql.slice(marker,stop)
 assert.equal(branch.split(dormant).length,2,'UNEXPECTED_LOCAL_CASHIER_CATALOG_CHECK')
 return sql.slice(0,marker)+branch.replace(check,"'administration_register_catalog_is_signed_for_main'").replace(dormant,active)+sql.slice(stop)
}
