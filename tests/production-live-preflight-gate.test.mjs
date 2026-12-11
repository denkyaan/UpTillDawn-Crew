import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {productionLivePreflight} from '../scripts/verify-production-live-preflight.mjs'

const project='eakoavcieossazqzplke'
const exact='a'.repeat(40)
const secret='private-not-in-any-log'
const location='postgresql://upt_production_preflight:'+secret+'@db.'+project+'.supabase.co/postgres'
const workflow=readFileSync(new URL('../.github/workflows/deploy-cloudflare.yml',import.meta.url),'utf8')
const sql=readFileSync(new URL('../scripts/production-preflight-readonly.sql',import.meta.url),'utf8')
const completeRows=[...sql.matchAll(/^\s*SELECT '([a-z0-9_]+)', true,/gmi)]
 .map(m=>m[1]+'|t|t|PASS')
const wrongInputs=[undefined,location.replace(project,'another'),location.replace('upt_production_preflight','postgres'),location+'?options=other']

test('the exact full live check binds the same release before secret updates and Worker publication',()=>{
 const gate=workflow.indexOf('node scripts/verify-production-live-preflight.mjs')
 assert.ok(gate>0&&gate<workflow.indexOf('bash scripts/deploy-production-worker-with-secrets.sh')&&gate<workflow.indexOf('npx wrangler deploy --config wrangler.alias.jsonc'))
 assert.match(workflow,/PRODUCTION_PREFLIGHT_DATABASE_URL: \$\{\{ secrets\.PRODUCTION_PREFLIGHT_DATABASE_URL \}\}/)
 const report=productionLivePreflight({connection:location,release:exact,execute:(bin,args,options)=>{
  assert.equal(bin,'psql')
  assert.ok(args.includes('--no-password'))
  assert.ok(!args.some(value=>value.includes(secret)))
  assert.equal(options.env.PGSSLMODE,'verify-full')
  assert.match(options.env.PGOPTIONS,/default_transaction_read_only=on/)
  assert.match(options.input,/^BEGIN READ ONLY;\n/)
  assert.match(options.input,/\nROLLBACK;\n$/)
  assert.match(options.input,/current_setting\('transaction_read_only'\) = 'on'/)
  return 'ROLE_GUARD|t\n'+completeRows.join('\n')+'\n'
 }})
 assert.equal(report.passed,completeRows.length)
 assert.equal(report.passed,60)
 assert.equal(report.release,exact)
 assert.doesNotMatch(JSON.stringify(report),new RegExp(secret))
})

test('production gate denies missing access, incomplete/failed gates and connection errors',()=>{
 for(const connection of wrongInputs)assert.throws(()=>productionLivePreflight({connection,release:exact,execute:assert.fail}),/production preflight/i)
 for(const result of [
  completeRows.slice(1).join('\n'),
  completeRows.join('\n')+'\n'+completeRows[0],
  completeRows.join('\n').replace('|t|t|PASS','|t|f|BLOCK RELEASE'),
  completeRows.join('\n').replace('|t|t|PASS','|t|t|BLOCK RELEASE'),
 ])assert.throws(()=>productionLivePreflight({connection:location,release:exact,execute:()=>'ROLE_GUARD|t\n'+result}))
 assert.throws(()=>productionLivePreflight({connection:location,release:exact,execute:()=>{throw Error(secret)}}),
  error=>error.message.includes('did not complete')&&!error.message.includes(secret))
})


test('the SQL cannot omit, downgrade or replace a required contract even with a matching all-green transcript',()=>{
 const name='pending_register_layout_is_generation_bound'
 const other='own_register_admin_report_is_signed_read_only'
 assert.ok(completeRows.includes(name+'|t|t|PASS'))
 const without=completeRows.filter(row=>!row.startsWith(name+'|'))
 const variants=[
  [sql.replace(`SELECT '${name}', true,`,`SELECT '${name}', false,`),without.concat(name+'|f|t|PASS')],
  [sql.replace(`SELECT '${name}', true,`,`SELECT 'unrelated_green_probe', true,`),without.concat('unrelated_green_probe|t|t|PASS')],
  [sql.replace(`SELECT '${name}', true,`,`SELECT '${other}', true,`),completeRows],
 ]
 for(const [candidate,rows] of variants){
  assert.notEqual(candidate,sql)
  let calls=0
  assert.throws(()=>productionLivePreflight({connection:location,release:exact,sql:candidate,
   execute:()=>{calls++;return 'ROLE_GUARD|t\n'+rows.join('\n')}}),/exact required contracts/)
  assert.equal(calls,0,'a changed contract must fail before attempting database access')
 }
})

test('ordinary mode is explicit and requires the independently pinned cashier metadata',()=>{
 const response='ROLE_GUARD|t\n'+completeRows.join('\n')
 const base=productionLivePreflight({connection:location,release:exact,execute:(_bin,_args,{input})=>{
  assert.doesNotMatch(input,/ordinary_register_release_checks/)
  return response
 }})
 const active=productionLivePreflight({connection:location,release:exact,registerMode:'ordinary',
  execute:(_bin,_args,{input})=>{
   assert.match(input,/count\(DISTINCT name\)=17 AND bool_and\(passed IS TRUE\)/)
   assert.match(input,/legacy_refund/)
   assert.match(input,/retained_site_workplace_unique_index/)
   assert.match(input,/own_register_reject_closed_drawer_receipt/)
   assert.match(input,/administration_register_catalog_is_signed_and_dormant', true/)
   assert.doesNotMatch(input,/position\('own_register_checkout_not_available' IN/)
   return response
  }})
 assert.equal(active.passed,base.passed)
 assert.notEqual(active.preflightSha256,base.preflightSha256)
 assert.throws(()=>productionLivePreflight({connection:location,release:exact,registerMode:'automatic',execute:assert.fail}),/Unrecognized/)
})
