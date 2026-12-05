import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')

test('only the canonical Administration Sales route uses the dedicated database role check',()=>{
 const navigation=read('lib/administration/navigation.ts')
 const admin=read('app/(app)/sales/page.tsx')
 const office=read('app/(app)/portals/administration/sales/page.tsx')
 const report=read('components/sales/sales-report.tsx')
 const access=read('lib/administration/access.ts')
 assert.match(navigation,/slugs:\[[^\]]*"sales"/)
 assert.match(navigation,/if\(\["personnel","chat","finance","rosters","promotion-discipline","timesheets","profile","sales"\]/)
 assert.match(admin,/<SalesReport searchParams=\{searchParams\} view="admin"/)
 assert.match(office,/<SalesReport searchParams=\{searchParams\} view="administration"/)
 assert.match(report,/if\(view==='administration'\)\{\s*const access=await administrationAccess\(\)\s*if\(!access\.ok\)\{\s*if\(access\.status===503\)return null\s*redirect\(access\.status===401\?'\/login\/administration':'\/portals'\)\s*\}\s*return \{current:access\.user,db:access\.db\}/)
 assert.match(report,/if\(!current\.isAdmin\)redirect\('\/'\)/)
 assert.match(access,/db\.rpc\("upt_can_manage_administration"\)/)
})
test('Administration Sales renders only scoped sales and does not grant Admin controls',()=>{
 const report=read('components/sales/sales-report.tsx')
 assert.match(report,/from\('event_members'\)\.select\('event_id'\)\.eq\('user_id',current\.id\)/)
 assert.match(report,/from\('sales_transactions'\)/)
 assert.match(report,/<p data-sales-scope="assigned"/)
 assert.match(report,/\{isAdmin&&selected&&canShowSales&&<section[^>]*data-tour="price-lists"/)
 assert.match(report,/\{isAdmin&&selected&&canShowSales&&<PlatformAiAssistant/)
 assert.doesNotMatch(report,/service.role|createAdminClient/i)
})

test('the authoritative Main bundle adapts only the reviewed Sales report readiness read',()=>{
 const source=read('modern/tooling/main-source.mjs')
 assert.match(source,/browserSafeServerModules=new Set\(\[[^\]]*'components\/sales\/sales-report\.tsx'/)
 assert.ok(source.includes("const workspace=file==='components/sales/sales-report.tsx'?f.createStringLiteral('sales')"))
 assert.match(source,/Private server module blocked from candidate/)
 assert.match(source,/Private environment variable blocked/)
})
