import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {administrationNavigationGroups,administrationRoute} from '../lib/administration/navigation.ts'
import {adminAdministrationHref,adminAdministrationSubtabs} from '../lib/admin-administration-navigation.ts'

const overview=readFileSync(new URL('../components/administration/administration-overview-dashboard.tsx',import.meta.url),'utf8')
const workspace=readFileSync(new URL('../app/(app)/portals/administration/modules/[slug]/page.tsx',import.meta.url),'utf8')

const eventsPage=readFileSync(new URL('../app/(app)/portals/administration/modules/events/page.tsx',import.meta.url),'utf8')

test('Administration overview shows attention and upcoming events once, rather than a second management menu',()=>{
 assert.match(overview,/const priorityItems=\[/)
 assert.match(overview,/priorityItems\.filter\(item=>item\.group===group\.key\)\.map/)
 assert.doesNotMatch(overview,/\.filter\(item=>Boolean\(item\.error\)\|\|\(item\.count\?\?0\)>0\)/)
 assert.match(overview,/upcomingEvents\.length/)
 assert.match(overview,/data-administration-priority=\{item\.id\}/)
 assert.doesNotMatch(overview,/const pulse=\[/)
 assert.doesNotMatch(overview,/t\.createContract|t\.createEvent|t\.manageContracts|t\.manageEvents|t\.manageFinance|t\.manageStock|t\.manageHours/)
 assert.doesNotMatch(overview,/artists\/new\?contract=1|events\?create=1/)
 assert.match(overview,/href="\/portals\/administration\/modules\/events"/)
})

test('The existing Events subtab forwards create deep-links to the permission-scoped draft form',()=>{
 assert.match(eventsPage,/return AdministrationModulePage\(\{params:Promise\.resolve\(\{slug:"events"\}\),searchParams\}\)/)
 assert.match(workspace,/id="administration-event-draft" open=\{requestedCreate==="1"\}/)
 assert.match(workspace,/form action=\{saveAdministrationEventDraft\}/)
 assert.match(workspace,/upt_administration_save_event_draft/)
 assert.equal(administrationRoute('events'),'/portals/administration/modules/events')
})

test('Administration keeps one navigation entry per workflow, with full capabilities preserved',()=>{
 const slugs=administrationNavigationGroups.flatMap(group=>group.slugs)
 assert.equal(new Set(slugs).size,slugs.length)
 for(const slug of ['events','artists','contracts','rosters','timesheets','finance','invoices','banking','inventory','ticketing','personnel','counterparties','automations','ai','documents','reports','sales']){
  assert.ok(slugs.includes(slug),slug)
 }
 assert.equal(slugs.filter(slug=>slug==='counterparties').length,1)
 assert.ok(!slugs.includes('contacts'),'legacy Contacts must remain an alias, not a second workflow')
})

test('Admin-local shared tools reuse signed workflows; unrelated financial and contract routes stay canonical',()=>{
 const native={staff:'payroll',reports:'reports',automations:'automations',marketing:'marketing','promotion-tasks':'promotion-tasks','promotion-discipline':'promotion-discipline',rosters:'rosters',timesheets:'timesheets',logistics:'logistics',permits:'permits',ticketing:'ticketing',documents:'documents',counterparties:'counterparties',sponsors:'sponsors',artists:'artists',contracts:'contracts',finance:'finance',invoices:'invoices',banking:'banking'}
 for(const {key,slug} of adminAdministrationSubtabs)
  assert.equal(adminAdministrationHref(key),Object.hasOwn(native,slug)?'/admin/management/'+native[slug]:administrationRoute(slug),slug)
 assert.match(workspace,/adminTool&&\!\(\["staff","reports","automations","marketing","logistics","permits","inventory","ticketing","documents","sponsors","artists","contracts","invoices","banking"\]/)
 assert.match(workspace,/if\(adminTool&&\(current\.role!=="admin"[\s\S]*?redirect\("\/unauthorized"\)[\s\S]*?const supabase=await createClient\(\)/)
})
