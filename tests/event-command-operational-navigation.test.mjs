import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {eventCommandDestination,eventCommandPath} from '../lib/events/event-command-navigation.ts'
import {eventLifecycleDestination} from '../lib/events/event-lifecycle-navigation.ts'
import {eventSteps} from '../lib/events/event-lifecycle-checklist.ts'
import {pages,routePath,clientSource} from '../modern/tooling/main-source.mjs'

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')
const eventId='33fa1d46-53af-4b6e-8893-e582211a41bc'
const original='app/(app)/events/[id]/command/page.tsx'
const office='app/(app)/portals/administration/modules/events/[id]/command/page.tsx'
const shared='components/events/event-command.tsx'

test('both event command routes render the same signed source and keep the original mutations',()=>{
 assert.match(read(original),/<EventCommand params=\{params\}\/>/)
 assert.match(read(office),/<EventCommand params=\{params\} workspace="administration"\/>/)
 const page=read(shared)
 assert.match(page,/const current=await getCurrentUser\(\)/)
 assert.match(page,/const isAdmin=current\.isAdmin===true/)
 assert.match(page,/s\.rpc\('upt_event_command_snapshot',\{p_event:id\}\)/)
 assert.match(page,/if\(error&&!mayRetryEventDossier\(error\)\)redirect\(events\)/)
 assert.match(page,/const snapshot=error===null\?parseEventCommandSnapshot\(data,id\):null/)
 assert.ok(page.indexOf('if(!snapshot)return')<page.indexOf('<EventLifecyclePanel'),'no lifecycle controls for an unverified event')
 assert.match(page,/{isAdmin&&!closed&&<CloseEventForm key=\{id\} eventId=\{id\} locale=\{locale\}/)
 const form=read('components/events/close-event-form.tsx')
 assert.match(form,/from '@\/lib\/actions\/events'/)
 assert.match(form,/Post-event afsluiting/)
 assert.match(form,/await withRequestDeadline\(11_000,\(\)=>closeEvent\(body\)\)/)
 assert.match(form,/aria-describedby=\{descriptionId\}/)
 assert.match(page,/workspace=\{workspace\}/)
 assert.match(read('components/events/event-lifecycle-panel.tsx'),/upt_admin_event_lifecycle_set/)
 assert.ok(pages.includes(office),'native route catalogue must register the Office entry')
 assert.equal(routePath(office),'/portals/administration/modules/events/:id/command')
 assert.match(clientSource(office),/workspace: "administration"/)
 assert.match(clientSource(shared),/__originalView\("components\/events\/event-command\.tsx#EventCommand"/)
})

test('command center keeps event scope and does not send Office users to Admin',()=>{
 assert.equal(eventCommandPath('crew',eventId),'/events/'+eventId+'/command')
 assert.equal(eventCommandPath('administration',eventId),'/portals/administration/modules/events/'+eventId+'/command')
 assert.equal(eventCommandDestination('crew','workplaces',eventId),'/workplaces?event='+eventId)
 assert.equal(eventCommandDestination('crew','timesheets',eventId),'/timesheets?event='+eventId)
 assert.equal(eventCommandDestination('crew','incidents',eventId),'/incidents?event='+eventId+'&scope=dossier')
 assert.equal(eventLifecycleDestination('administration','incidentHandover',eventId),'/portals/administration/modules/incidents?event='+eventId+'&scope=dossier')
 assert.equal(eventCommandDestination('administration','events'),'/portals/administration/modules/events')
 for(const destination of ['briefings','timesheets','inventory','guestlist','incidents','sales','workplaces']){
  const href=eventCommandDestination('administration',destination,eventId)
  assert.ok(href.startsWith('/portals/administration/'),href)
  assert.equal(new URL(href,'https://uptilldawn.invalid').searchParams.get('event'),eventId)
 }
 for(const step of Object.keys(eventSteps)){
  const href=eventLifecycleDestination('administration',step,eventId)
  if(href)assert.ok(href.startsWith('/portals/administration/'),step+' '+href)
 }
 assert.equal(eventLifecycleDestination('administration','catalogueStock',eventId),'/portals/administration/sales?event='+eventId+'&tab=register')
 assert.equal(eventLifecycleDestination('administration','defaultTiles',eventId),'/portals/administration/sales?tab=register&scope=template')
 assert.equal(eventLifecycleDestination('administration','workplaces',eventId),'/portals/administration/modules/workplaces?event='+eventId)
 assert.equal(eventCommandDestination('administration','timesheets','a&event=other'),'/portals/administration/timesheets?event=a%26event%3Dother')
})

test('Admin checklist register links keep the available Admin surface and exact event scope',()=>{
 assert.equal(eventLifecycleDestination('crew','defaultTiles',eventId),'/sales?tab=register&scope=template')
 assert.equal(eventLifecycleDestination('crew','catalogueStock',eventId),'/sales?event='+eventId+'&tab=register')
 const sales=read('app/(app)/sales/page.tsx')
 assert.match(sales,/<SalesReport searchParams=\{searchParams\} view="admin"\/>/)
 const shared=read('components/sales/sales-report.tsx')
 assert.match(shared,/if\(!current.isAdmin\)redirect/)
})

test('all four artist checklist links preserve the exact event and Admin workspace',()=>{
 for(const step of ['artistShortlist','artistAvailability','artistOffer','artistContract']){
  assert.equal(eventLifecycleDestination('crew',step,eventId),'/events/'+eventId+'/command?artists=list')
  assert.equal(eventLifecycleDestination('crew',step,'https://example.invalid'),null)
  assert.equal(eventLifecycleDestination('administration',step,eventId),'/portals/administration/modules/contracts?event='+eventId)
 }
})
