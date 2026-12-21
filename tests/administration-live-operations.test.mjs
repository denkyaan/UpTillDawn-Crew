import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {operationsAlertHref,operationsDestination} from '../lib/operations/workspace-navigation.ts'
import {clientSource,pages,routePath} from '../modern/tooling/main-source.mjs'

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')
const office='app/(app)/portals/administration/modules/operations/page.tsx'
const workspace='app/(app)/operations/operations-workspace.tsx'

test('Office live operations reuses the crew screen behind both verified role gates',()=>{
 const source=read(workspace)
 const guard=read('components/administration/office-admin-operation.tsx')
 assert.match(read('app/(app)/operations/page.tsx'),/<OperationsWorkspace searchParams=\{searchParams\}\/>/)
 assert.match(read(office),/<OfficeAdminOperation render=\{\(\)=>OperationsWorkspace\(\{searchParams,workspace:'administration'\}\)\}\/>/)
 assert.match(guard,/await administrationAccess\(\)/)
 assert.match(guard,/current\.role!=='admin'\|\|current\.account_blocked[\s\S]*?redirect\(target\.path\)/)
 assert.match(source,/const current=await getCurrentUser\(\)[\s\S]*?workspace==='administration'&&current\.role!=='admin'[\s\S]*?const s=await createClient\(\)/)
 assert.match(source,/s\.rpc\('upt_manager_live_sessions',undefined,\{count:'exact'\}\)/)
 assert.match(source,/manager=\{manager\}/)
 assert.match(source,/isAdmin=\{isAdmin\}/)
 const client=read('app/(app)/operations/operations-client.tsx')
 assert.match(client,/s\.rpc\('upt_decide_check_in'/)
 assert.match(client,/s\.rpc\('upt_decide_check_out'/)
 assert.equal([...client.matchAll(/href="\/qr"/g)].length,2)
 assert.ok(pages.includes(office))
 assert.equal(routePath(office),'/portals/administration/modules/operations')
 assert.match(clientSource(office),/__loadOriginalView\(OperationsWorkspace, \{ searchParams, workspace: 'administration' \}\)/)
 assert.match(clientSource(workspace),/__originalView\("app\/\(app\)\/operations\/operations-workspace\.tsx#OperationsWorkspace"/)
})

test('Office logistics actions remain scoped to Office with safe focus arguments',()=>{
 assert.equal(operationsDestination('administration','back'),'/portals/administration/modules/logistics')
 assert.equal(operationsDestination('administration','timeRecords'),'/portals/administration/timesheets?mode=corrections')
 assert.equal(operationsDestination('administration','export'),'/portals/administration/modules/staff')
 assert.equal(operationsDestination('crew','timeRecords'),'/admin/time-records')
 assert.equal(operationsDestination('crew','export'),'/exports')
 const alert={event_id:'event&id=not-a-query',workplace_id:'place',user_id:'user'}
 for(const [kind,dest] of [['responsible-missing','workplaces'],['briefing-unread','briefings'],['inventory-low','inventory'],['checklist-overdue','briefings']]){
  for(const scope of ['crew','administration']){
   const href=operationsAlertHref(scope,{...alert,kind})
   const url=new URL(href,'https://uptilldawn.invalid')
   assert.equal(url.pathname,scope==='crew'?'/'+dest:'/portals/administration/modules/'+dest)
   assert.deepEqual(Object.fromEntries(url.searchParams),{event:alert.event_id,focus:kind,workplace:'place',user:'user'})
  }
 }
 assert.equal(operationsAlertHref('administration',{...alert,kind:'constructor'}),null)
 const noWorkplace=operationsAlertHref('administration',{...alert,kind:'inventory-low',workplace_id:null,user_id:null})
 assert.ok(!new URL(noWorkplace,'https://uptilldawn.invalid').searchParams.has('workplace'))
})

test('all five Office routes cache the page before creating a suspended shared renderer',()=>{
 for(const route of ['briefings','guestlist','incidents','workplaces','operations']){
  const file='app/(app)/portals/administration/modules/'+route+'/page.tsx'
  const source=clientSource(file)
  assert.ok(source.includes('__originalView('+JSON.stringify(file+'#'+(route==='operations'?'AdministrationOperations':'AdministrationOperation'))),route)
  if(route==='incidents'){
   assert.match(source,/const params = await requested;\s*const searchParams = Promise\.resolve\(params\)/)
   assert.match(source,/params\.help === ["']1["']/)
  }else assert.match(source,route==='operations'?/const searchParams = Promise\.resolve\(\(await requested\) \?\? \{\}\)/:/const searchParams = Promise\.resolve\(await requested\)/,route)
  assert.match(source,/render: \(\) => __loadOriginalView\(/,route)
  if(route==='briefings')assert.match(source,/await __loadOriginalView\(OfficeAdminOperation,/)
 }
})

test('briefing instructions and signed operational checklists have independent load states',()=>{
 const file='app/(app)/briefings/page.tsx'
 assert.match(read(file),/data-briefing-workspace="true"/)
 assert.match(read(file),/manager&&checklistOptions\.length>0&&<div data-briefing-checklists="true">/)
 assert.match(clientSource(file),/jsx\)\(Suspense|_jsx\(Suspense/)
 assert.match(clientSource(file),/jsx\)\(OperationalChecklistPanel|_jsx\(OperationalChecklistPanel/)
 assert.match(read('components/crew/operational-checklists.tsx'),/browserTimeoutSignal\(7000\)/)
})
