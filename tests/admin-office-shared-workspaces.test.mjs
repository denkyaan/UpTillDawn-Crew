import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {administrationCategoryForPath,administrationNotificationHref} from '../lib/administration/navigation.ts'

import {eventManagementPath} from '../lib/events/event-command-navigation.ts'
import {adminDashboardHref, officeDashboardSearch, usesOfficeDashboard} from '../lib/admin-dashboard-workspace.ts'
const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8')
const modulePath='app/(app)/portals/administration/modules/'
const uuid='00000000-0000-4000-8000-000000000001'

test('Office Admin operations preserve original authorization and destinations',()=>{
 const guard=read('components/administration/office-admin-operation.tsx')
 assert.match(guard,/await administrationAccess\(\)/)
 assert.match(guard,/current\.role!=='admin'\|\|current\.account_blocked\|\|!\(current\.realIsAdmin&&current\.approved\|\|current\.isOwner\)/)
 assert.ok(guard.indexOf('redirect(target.path)')<guard.indexOf('{await render()}'))
 for(const slug of ['briefings','guestlist','incidents','workplaces']){
  const source=read(modulePath+slug+'/page.tsx')
  if(slug==='briefings')assert.match(source,/await OfficeAdminOperation\(\{render:/)
  else assert.match(source,/<OfficeAdminOperation render=/)
  const canonical='/portals/administration/modules/'+slug
  assert.equal(administrationCategoryForPath(canonical),'operations')
  assert.equal(administrationNotificationHref('/'+slug+'?event='+uuid),canonical+'?event='+uuid)
 }
 const workplaces=read('components/crew/workplace-workspace.tsx')
 assert.match(workplaces,/workspace==="administration"\?administrationRoute\(slug\):"\/"\+slug/)
 assert.equal(administrationNotificationHref('/events/'+uuid+'/command#lifecycle'),'/portals/administration/modules/events/'+uuid+'/command#lifecycle')
 assert.equal(administrationNotificationHref('/events/not-a-uuid/command'),null)
})

test('reuse the same official time, profile and sales controls without broadening access',()=>{
 const time=read('app/(app)/portals/administration/timesheets/page.tsx')
 const profile=read('app/(app)/portals/administration/profile/page.tsx')
 const sale=read('components/sales/sales-report.tsx')
 assert.match(time,/const canCorrect=canReview&&access\.user\.isAdmin&&!access\.user\.account_blocked/)
 assert.match(time,/canCorrect&&params\.mode==='corrections'/)
 assert.match(time,/await TimeRecordsPage\(\{searchParams,returnHref:modeHref\("corrections",eventFilter\)\}\)/)
 assert.match(time,/modeHref=.*=>administrationTimesheetHref\(null,1,eventId,null,workspace,mode\)/)
 assert.match(profile,/<PushNotificationSettings locale=\{locale\}\/>/)
 assert.match(sale,/salesBase=view==='admin'\?'\/sales':'\/portals\/administration\/sales'/)
 assert.match(sale,/isAdmin&&!current\.account_blocked&&\(current\.realIsAdmin&&current\.approved\|\|current\.isOwner\)/)
 assert.match(sale,/workspace=\{view\}/)
 assert.match(sale,/<GlobalRegisterTemplate locale=\{locale\}\/>/)
 const settings=read(modulePath+'settings/page.tsx')
 const modules=read(modulePath+'[slug]/page.tsx')
 assert.match(settings,/params\.audit==="1"\)return <OfficeAdminOperation back="settings" render=\{AuditPage\}/)
 assert.match(modules,/canUseAdminTools&&<VerifiedXlsxDownload href="\/api\/uptilldawn\/export" filename="uptilldawn-uren\.xlsx" locale=\{locale\}/)
 assert.match(modules,/canUseAdminTools&&<Link prefetch=\{false\} href="\/portals\/administration\/modules\/settings\?audit=1"/)
})

test('Office full event management reuses original controls and event-scoped destinations',()=>{
 const office=read(modulePath+'events/page.tsx')
 const original=read('app/(app)/events/manager-page.tsx')
 const archive=read('components/events/archive-center.tsx')
 assert.match(office,/params.view==='management'\)return <OfficeAdminOperation back="events"/)
 assert.match(office,/<ManagementPage searchParams=\{searchParams\} workspace="administration"/)
 assert.match(original,/workspace==='administration'&&\(!user.isAdmin\|\|user.account_blocked\)/)
 assert.match(original,/eventCommandPath\(workspace,event.id\)/)
 for(const tool of ['briefings','timesheets','workplaces'])assert.ok(original.includes("eventCommandDestination(workspace,'"+tool+"')"))
 assert.match(original,/<ArchiveCenter workspace=\{workspace\}/)
 assert.match(archive,/eventCommandPath\(workspace,event.id\)/)
})

test('Office Admin dashboard and platform keep priority, approvals and template results in their own portal',()=>{
 const home=read('app/(app)/portals/administration/page.tsx')
 const dashboard=read('app/(app)/admin/page.tsx')
 const settings=read(modulePath+'settings/page.tsx')
 const platform=read('components/admin/platform-workspace.tsx')
 assert.match(home,/params.view==='operations'\)return <OfficeAdminOperation back="overview"/)
 assert.match(dashboard,/usesOfficeDashboard\(/)
 assert.match(dashboard,/items=\{scopedActionQueue\}/)
 assert.match(dashboard,/eventCommandPath\(office\?'administration':'crew',event.id\)/)
 assert.match(settings,/params.platform==="1"\)return <OfficeAdminOperation back="settings"/)
 assert.match(platform,/<input type="hidden" name="platform_origin" value="administration"/)
 assert.match(platform,/\{!office&&!automationResult\.error&&<AutomationManager/)
 assert.match(read('modern/src/api/native-platform-actions.ts'),/redirectOnData:platformEventTemplateDestination\(fd.get\("platform_origin"\)\)/)
})

test('Office dashboard links cannot escape to an Admin or invented dynamic route',()=>{
 assert.equal(usesOfficeDashboard(officeDashboardSearch),true)
 assert.equal(usesOfficeDashboard({view:'operations',office:true}),false)
 assert.equal(adminDashboardHref(true,'/personnel'),'/portals/administration/personnel?view=approvals')
 assert.equal(adminDashboardHref(true,'/admin#actiecentrum'),'#actiecentrum')
 assert.equal(adminDashboardHref(true,'/events#event-aanmaken'),'/portals/administration/modules/events?view=management#event-aanmaken')
 assert.equal(adminDashboardHref(true,'/operations'),'/portals/administration/modules/operations')
 assert.equal(adminDashboardHref(true,'/unknown'),undefined)
 assert.equal(adminDashboardHref(true,'//example.invalid'),undefined)
 assert.equal(adminDashboardHref(false,'/operations'),'/operations')
})

test('Administration event rows open their exact editor rather than the Admin portal',()=>{
 const modules=read(modulePath+'[slug]/page.tsx')
 assert.match(modules,/canUseAdminTools&&<Link prefetch=\{false\} href=\{eventManagementPath\('administration',item.id\)\}/)
 assert.ok(!modules.includes('/events?event='))
 assert.equal(eventManagementPath('administration',uuid),'/portals/administration/modules/events?view=management&event='+uuid)
 assert.equal(eventManagementPath('crew',uuid),'/events?event='+uuid)
 const injected=new URL(eventManagementPath('administration','&view=elsewhere'), 'https://uptilldawn.invalid')
 assert.deepEqual(Object.fromEntries(injected.searchParams),{view:'management',event:'&view=elsewhere'})
 assert.match(read('app/(app)/admin/management/event-tasks/page.tsx'),/redirect\(office\?officeEventTasksPath:"\/"\)/)
})
