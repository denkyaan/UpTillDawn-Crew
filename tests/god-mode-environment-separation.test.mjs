import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {godReportHref,GOD_ENVIRONMENTS} from '../lib/god-mode-environments.ts'

const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8')

test('Maker environment selector keeps test and production Supabase sessions isolated',async()=>{
 const [config,page,studio]=await Promise.all([
  read('lib/god-mode-environments.ts'),read('app/god-mode/page.tsx'),
  read('components/god-mode/god-studio.tsx'),
 ])
 assert.match(config,/npbjrtiolqperdgljnhi/)
 assert.match(config,/eakoavcieossazqzplke/)
 assert.match(config,/uptilldawn-main\.uptilldawn\.workers\.dev/)
 assert.match(config,/crew\.uptilldawn\.workers\.dev/)
 assert.match(page,/upt_god_session_valid/)
 assert.match(page,/GodStudio/)
 assert.match(page,/requiredGodEnvironment/)
 assert.match(studio,/GOD_ENVIRONMENTS\[environment\]\.origin\+'\/god-mode'/)
 assert.doesNotMatch(page,/item\.origin\+'\/god-mode'/)
 assert.match(studio,/environment!==localEnvironment/)
 assert.match(studio,/GOD_ENVIRONMENTS\[environment\]\.origin/)
 assert.match(studio,/MakerOverview/)
 assert.match(studio,/MakerLogs/)
})
test('SQL writes require an authenticated matching environment and a double-confirmation for production',async()=>{
 const [route,editor]=await Promise.all([
  read('app/api/god/sql/route.ts'),read('components/god-mode/god-sql-editor.tsx'),
 ])
 assert.match(route,/requiredGodEnvironment\(process\.env\.NEXT_PUBLIC_SUPABASE_URL\)/)
 assert.match(route,/GOD_ENVIRONMENTS\[target\]\.supabaseProject/)
 assert.match(route,/body\.write&&target!==project\.id/)
 assert.match(route,/body\.write&&project\.id==='production'/)
 assert.match(route,/body\.productionConfirmation!=='PRODUCTION'/)
 assert.match(route,/read_only:readOnly/)
 assert.match(editor,/write&&inProduction/)
 assert.match(editor,/productionConfirmation!=='PRODUCTION'/)
})
test('Cross-environment logs stay read only and never forward a different Supabase JWT',async()=>{
 const route=await read('app/api/god/logs/route.ts')
 assert.match(route,/authorizeStudio/)
 assert.match(route,/upt_god_maker_log_snapshot/)
 assert.match(route,/GOD_ENVIRONMENTS\[target\]\.supabaseProject/)
 assert.match(route,/read_only:true/)
 assert.match(route,/upt_god_database_secret/)
 assert.doesNotMatch(route,/SUPABASE_SERVICE_ROLE_KEY/)
 assert.doesNotMatch(route,/\/auth\/v1\/user/)
})
test('God Mode change publication validates exact CI main PR SHA, not production CI',async()=>{
 const source=await read('app/api/god/source/route.ts')
 assert.match(source,/fast-change-validation\.yml/)
 assert.match(source,/head_sha === body\.sha/)
 assert.match(source,/head_branch === pull\.branch/)
 const receipt=await read('lib/god-source-proposal-receipt.ts')
 assert.match(receipt,/const head=record\(pull\.head\).*branch=head\?\.ref/)
 assert.match(receipt,/status:'confirmed',branch/)
 assert.match(source,/event === 'pull_request'/)
 assert.doesNotMatch(source,/\/actions\/workflows\/ci\.yml\/runs/)
 assert.match(source,/Cloudflare|main-test/)
})


test('a remote diagnosis links only the exact report to the selected authenticated environment',()=>{
 const id='40f46f8d-fa4f-4cab-bd35-ddc611a1d942'
 for(const environment of ['main','production']){
  const url=new URL(godReportHref(environment,id.toUpperCase()))
  assert.equal(url.origin,GOD_ENVIRONMENTS[environment].origin)
  assert.equal(url.pathname,'/god-mode')
  assert.deepEqual([...url.searchParams],[['error-report',id]])
  for(const candidate of [null,'','unknown report',id.slice(0,-1),id.replace('-bd35-','-3d35-'),id.replace('-4cab-','-0cab-'),{id}])
   assert.equal(godReportHref(environment,candidate),null)
 }
})
