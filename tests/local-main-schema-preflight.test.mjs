import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {localMainSchemaPreflight} from '../modern/tests/local-main-schema-preflight.mjs'
const source=readFileSync(new URL('../scripts/production-preflight-readonly.sql',import.meta.url),'utf8')
const env={BOT_DB_URL:'postgresql://postgres:postgres@127.0.0.1:54322/postgres',BOT_SUPABASE_URL:'http://127.0.0.1:54321'}
test('only disposable Main substitutes its exact signed and active cashier contract',()=>{
 const sql=localMainSchemaPreflight(source,env)
 const names=s=>[...s.matchAll(/SELECT '([^']+)', true,/g)].map(m=>m[1])
 assert.deepEqual(names(sql),names(source).map(v=>v==='administration_register_catalog_is_signed_and_dormant'?'administration_register_catalog_is_signed_for_main':v))
 assert.match(sql,/public\.upt_ordinary_staff_cashier_ready\(\)/)
 assert.doesNotMatch(source,/public\.upt_ordinary_staff_cashier_ready\(\)/)
 assert.throws(()=>localMainSchemaPreflight(source,{...env,BOT_SUPABASE_URL:'https://outside.invalid'}))
 assert.throws(()=>localMainSchemaPreflight(source.replace('own_register_checkout_not_available','changed_expectation'),env),/UNEXPECTED_LOCAL_CASHIER/)
})
