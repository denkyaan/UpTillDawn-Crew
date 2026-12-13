import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync as file} from 'node:fs'
import ts from 'typescript'
import {portalWorkspaceLinks} from '../lib/portal-workspace-links.ts'

test('slow-load navigation and sync details keep the exact Administration and Promotion portals',()=>{
 for(const route of ['/portals/administration','/portals/administration/modules/inventory','/portals/administration/sales']){
  assert.deepEqual(portalWorkspaceLinks(route),{
   home:'/portals/administration',events:'/portals/administration/modules/events',chat:'/portals/administration/chat',sync:'/portals/administration/sync',
  })
 }
 for(const route of ['/portals/promotion','/portals/promotion/tasks','/portals/promotion/profile']){
  assert.deepEqual(portalWorkspaceLinks(route),{
   home:'/portals/promotion',events:'/portals/promotion/tasks',chat:'/portals/promotion/chats',sync:'/portals/promotion/sync',
  })
 }
 for(const route of ['/events','/portals/promotion-other','/portals/administration-other']){
  assert.deepEqual(portalWorkspaceLinks(route),{home:'/',events:'/events',chat:'/chat',sync:'/sync'})
 }
 assert.match(file('components/layout/lazy-app-layout.tsx','utf8'),/portalWorkspaceLinks\(pathname\)/)
 assert.match(file('components/crew/queue-status.tsx','utf8'),/href=\{syncHref\}/)
 assert.match(file('app/(app)/portals/administration/sync/page.tsx','utf8'),/export default SyncPage/)
 assert.match(file('app/(app)/portals/promotion/sync/page.tsx','utf8'),/export default SyncPage/)
})
test('promotion moderation returns to its source, and standalone templates do not require stock or leave Administration',()=>{
 const page=file('app/(app)/portals/administration/promotion-discipline/page.tsx','utf8')
 const admin=file('app/(app)/admin/management/promotion-discipline/page.tsx','utf8')
 const template=file('components/administration/global-register-template.tsx','utf8')
 const catalogue=file('app/(app)/portals/administration/modules/inventory/page.tsx','utf8')
 assert.match(page,/entry="administration"/)
 assert.match(page,/entry==="admin"\?"\/admin\/management":"\/portals\/administration\/modules\/marketing"/)
 assert.match(admin,/<PromotionDisciplinePage entry="admin" searchParams=\{searchParams\}\/>/)
 assert.doesNotMatch(template,/\/portals\/administration\/modules\/inventory\?scope=standard/)
 assert.match(template,/upt_register_layout_library_save/)
 assert.match(template,/stockIndependent/)
 assert.match(catalogue,/access.user.realIsAdmin===true/)
 assert.match(catalogue,/<WorkplaceCatalogInventory/)
 assert.match(catalogue,/\/portals\/administration\/sales\?tab=register&scope=template/)
})
test('transient Administration entitlement failure renders retry, never page data or takes the denied branch',()=>{
 for(const source of [
  'app/(app)/portals/administration/layout.tsx',
  'app/(app)/portals/administration/modules/[slug]/page.tsx',
  'app/(app)/portals/administration/profile/page.tsx',
  'app/(app)/portals/administration/timesheets/page.tsx',
  'app/(app)/portals/administration/modules/notifications/page.tsx',
  'app/(app)/portals/administration/modules/inventory/page.tsx',
 ]){
  assert.match(file(source,'utf8'),/if\((?:error|access.status===503)\)return <AdministrationUnavailable/)
 }
 const sales=file('components/sales/sales-report.tsx','utf8')
 assert.match(sales,/if\(access.status===503\)return null/)
 assert.match(sales,/if\(!access\)return <AdministrationUnavailable/)
 const fallback=file('components/administration/administration-unavailable.tsx','utf8')
 for(const locale of ['nl','fr','en','de'])assert.ok(fallback.includes(locale+':['))
 assert.match(fallback,/role="alert"/)
 assert.match(fallback,/href=""/)
})

test('Admin dashboard and Administration pages accept the required Next route props object',()=>{
 for(const path of [
  'app/(app)/admin/page.tsx',
  'app/(app)/portals/administration/page.tsx',
  'app/(app)/portals/administration/personnel/page.tsx',
 ]){
  const tree=ts.createSourceFile(path,file(path,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX)
  const route=tree.statements.find(node=>ts.isFunctionDeclaration(node)&&node.modifiers?.some(modifier=>modifier.kind===ts.SyntaxKind.DefaultKeyword))
  assert.ok(route,path)
  const props=route.parameters[0]
  assert.ok(props&&ts.isObjectBindingPattern(props.name),path)
  assert.equal(props.questionToken,undefined,path)
  assert.equal(props.initializer,undefined,path)
 }
})
