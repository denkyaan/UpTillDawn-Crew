import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {administrationModules} from '../lib/administration/modules.ts'
import {administrationNavigationGroups,administrationRoute} from '../lib/administration/navigation.ts'
import {adminAdministrationHref,adminAdministrationLabel,adminAdministrationSubtabs} from '../lib/admin-administration-navigation.ts'
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')
test('Administration, crew and promotion use the same mobile bottom-tab styling',()=>{
 const [administration,crew,promotion]=['components/administration/administration-navigation.tsx','components/layout/mobile-nav.tsx','components/promotion/promotion-bottom-nav.tsx'].map(read)
 for(const source of [administration,crew,promotion]){
  assert.match(source,/fixed inset-x-0 bottom-0/)
  assert.match(source,/bg-card pb-\[env\(safe-area-inset-bottom\)\]/)
  assert.match(source,/bg-violet-500\/15 text-violet-400/)
 }
 for(const source of [administration,crew]){
  assert.match(source,/grid-cols-3 gap-1\.5 max-h-\[38dvh\]/)
  assert.match(source,/mb-2 block text-xs/)
 }
 assert.match(crew,/active\?"border-violet-500 text-violet-400":"border-border"/)
})
test('distinct Administration tools are assigned to existing Admin groups only once',()=>{
 const navigationConfig=read('lib/admin-administration-navigation.ts')
 const nav=read('components/layout/mobile-nav.tsx')
 const sidebar=read('components/layout/sidebar.tsx')
 const entries=[...navigationConfig.matchAll(/\{key:"(admin-[^"]+)",slug:"([^"]+)",group:"([^"]+)"\}/g)]
 assert.equal(entries.length,19)
 assert.equal(new Set(entries.map(item=>item[1])).size,entries.length)
 assert.equal(new Set(entries.map(item=>item[2])).size,entries.length)
 for(const group of ['events','work','team','support','manage']){
  assert.ok(nav.includes('...adminAdministrationGroupKeys.'+group))
  assert.ok(sidebar.includes('...adminAdministrationGroupKeys.'+group))
 }
 for(const slug of ['artists','contracts','rosters','permits','timesheets','staff','logistics','promotion-tasks','promotion-discipline','finance','invoices','banking','ticketing','reports','documents','automations','counterparties','sponsors','marketing'])
  assert.ok(entries.some(item=>item[2]===slug),slug)
 assert.ok(!entries.some(item=>item[2]==='contacts'),'Contacts is a canonical alias only')
 for(const slug of ['events','tasks','sales','inventory','chat','settings','ai','notifications','personnel'])
  assert.ok(!entries.some(item=>item[2]===slug),'duplicate '+slug)
 const navItems=read('components/layout/navigation-items.ts')
 assert.match(navItems,/\.\.\.adminAdministrationSubtabs\.map/)
 assert.match(navItems,/roles:\["admin"\]/)
})
test('payroll and automations keep unique localized entries and payroll has an Admin view',()=>{
 const navigationConfig=read('lib/admin-administration-navigation.ts')
 const navItems=read('components/layout/navigation-items.ts')
 const entries=[...navigationConfig.matchAll(/\{key:"(admin-[^"]+)",slug:"([^"]+)",group:"([^"]+)"\}/g)]
 for(const [key,slug,adminGroup,administrationGroup,icon,titles] of [
  ['admin-payroll','staff','work','planning','UserRoundCheck',{nl:'Loonexport',fr:'Export paie',en:'Payroll export',de:'Lohnexport'}],
  ['admin-automations','automations','manage','management','Workflow',{nl:'Automatiseringen',fr:'Automatisations',en:'Automations',de:'Automatisierungen'}],
 ]){
  assert.deepEqual(entries.filter(entry=>entry[2]===slug).map(entry=>entry.slice(1)),[[key,slug,adminGroup]])
  assert.match(navItems,new RegExp('"'+key+'":'+icon))
  assert.deepEqual(administrationModules.find(module=>module.slug===slug)?.title,titles)
  assert.deepEqual(administrationNavigationGroups.filter(group=>group.slugs.includes(slug)).map(group=>group.key),[administrationGroup])
  assert.equal(administrationRoute(slug),'/portals/administration/modules/'+slug)
 }
 assert.equal(adminAdministrationHref('admin-payroll'),'/admin/management/payroll')
 assert.equal(adminAdministrationHref('admin-automations'),'/admin/management/automations')
 assert.match(navItems,/\{ key:"exports", href:"\/exports"/)
})
test('Admin promotion shortcuts open their existing Admin pages and preserve in-portal actions',()=>{
 const prefix='app/(app)/admin/management/'
 const tasks=read('app/(app)/portals/administration/promotion-tasks/page.tsx')
 const discipline=read('app/(app)/portals/administration/promotion-discipline/page.tsx')
 for(const slug of ['promotion-tasks','promotion-discipline']){
  assert.equal(adminAdministrationHref('admin-'+slug),'/admin/management/'+slug)
  assert.equal(administrationRoute(slug),'/portals/administration/'+slug)
 }
 assert.match(read(prefix+'promotion-tasks/page.tsx'),/<AdministrationPromotionTasks[^>]+ adminView\/>/)
 assert.match(read(prefix+'promotion-discipline/page.tsx'),/<PromotionDisciplinePage entry="admin" searchParams=\{searchParams\}\/>/)
 assert.match(read(prefix+'payroll/page.tsx'),/return AdministrationModulePage\(\{params:Promise\.resolve\(\{slug:"staff"\}\),searchParams,adminTool:true\}\)/)
 for(const slug of ['reports','automations','marketing']){
  assert.equal(adminAdministrationHref('admin-'+slug),'/admin/management/'+slug)
  assert.equal(administrationRoute(slug),'/portals/administration/modules/'+slug)
  assert.ok(read(prefix+slug+'/page.tsx').includes('return AdministrationModulePage({params:Promise.resolve({slug:"'+slug+'"}),adminTool:true})'))
 }
 assert.match(tasks,/const basePath=adminView\?"\/admin\/management\/promotion-tasks":/)
 assert.match(tasks,/method="get" action=\{basePath\}/)
 assert.match(tasks,/adminView\?"\/admin\/management\/promotion-discipline":/)
 assert.match(tasks,/Link href=\{adminView\?"\/tasks":/)
 assert.match(discipline,/redirect\(entry==="admin"\?"\/unauthorized":"\/portals\/administration"\)/)
 assert.match(discipline,/entry==="admin"\?"\/admin\/management":"\/portals\/administration\/modules\/marketing"/)
 for(const action of ['unblock','reviewEvidence'])assert.ok(discipline.includes('createAction={'+action+'}'))
 assert.ok(discipline.includes('action={registerReference}'))
})
test('chat is lower and respects iOS safe area above bottom navigation',()=>{
 const chat=read('components/layout/floating-chat-button.tsx')
 assert.match(chat,/bottom: stackedAboveAdminAi \? "calc\(5\.5rem \+ env\(safe-area-inset-bottom\)\)" : "calc\(5rem \+ env\(safe-area-inset-bottom\)\)"/)
 assert.match(chat,/touch-none select-none/)
})

test('every Admin shortcut resolves to a real page in Admin with a label in all four languages',()=>{
 const locales=['nl','fr','en','de']
 const urls=new Set()
 for(const {key,slug} of adminAdministrationSubtabs){
  const href=adminAdministrationHref(key)
  assert.equal(href,'/admin/management/'+(slug==='staff'?'payroll':slug))
  assert.ok(read('app/(app)'+href+'/page.tsx').trim(),key)
  assert.equal(urls.has(href),false,key)
  urls.add(href)
  for(const locale of locales){
   assert.ok(adminAdministrationLabel(key,locale)?.trim(),key+' '+locale)
  }
 }
 assert.equal(adminAdministrationHref('unknown'),null)
 assert.equal(adminAdministrationLabel('unknown','nl'),null)
 assert.deepEqual(locales.map(locale=>adminAdministrationLabel('admin-timesheets',locale)),
  ['Ingediende werkuren','Heures soumises','Submitted timesheets','Eingereichte Stunden'])
 assert.deepEqual(locales.map(locale=>adminAdministrationLabel('admin-payroll',locale)),
  ['Loonexport','Export paie','Payroll export','Lohnexport'])
})
