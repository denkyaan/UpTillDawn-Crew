import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import * as navigation from '../lib/events/event-command-navigation.ts'
import * as readiness from '../lib/events/event-dossier-readiness.ts'
import * as lifecycle from '../lib/events/event-lifecycle-checklist.ts'
import {legacyEventRevenueLabel} from '../lib/events/event-register-copy.ts'

const require=createRequire(import.meta.url)
const component=readFileSync(new URL('../components/events/event-command.tsx',import.meta.url),'utf8')
const compiled=ts.transpileModule(component,{compilerOptions:{
 target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,esModuleInterop:true,
}}).outputText
const eventId='77aa86bc-306a-4f69-be21-2fcff741642d'
const snapshot={
 event:{id:eventId,name:'Fictief evenement',status:'active',startAt:'2026-01-01T10:00:00Z',endAt:'2026-01-01T12:00:00Z',ended:false,registrationDeadline:null,maxJoiners:null},
 staffing:{workplaces:0,responsibles:0,targetStaff:0,scheduledCrew:0,confirmedMembers:0,waitlist:0},
 briefing:{required:0,acknowledged:0},checklists:{openingTotal:0,openingCompleted:0,closingTotal:0,closingCompleted:0},
 inventory:{items:0,lowStock:0,missing:0,damaged:0,assets:0,consumables:0},
 operations:{openIncidents:0,activeSessions:0,guestlistEntries:0,guestSpots:0,guestCheckedIn:0},
 sales:{netCents:0,merchCents:0,tokenCents:0},
 readiness:{responsiblesReady:false,staffingReady:false,briefingReady:false,openingReady:false,inventoryReady:false,noOpenIncidents:true},
}
const empty=()=>null
const anchor=props=>createElement('a',props)

async function render(role,workspace='crew'){
 const responses={
  upt_event_command_snapshot:{data:snapshot,error:null},
  upt_event_readiness_details:{data:{missingResponsibles:[],missingBriefings:[],missingOpeningChecklists:[]},error:null},
  upt_operational_alerts:{data:[],count:0,error:null},upt_admin_event_lifecycle_get:{data:{},error:null},
  workplaces:{data:[],error:null},
 }
 const query=(source)=>{
  assert.ok(Object.hasOwn(responses,source),source)
  const chain={select:()=>chain,eq:()=>chain,abortSignal:async()=>responses[source]}
  return chain
 }
 const stubs={
  'next/link':anchor,'next/navigation':{redirect:href=>assert.fail('Unexpected redirect: '+href)},
  '@/lib/actions/auth':{getCurrentUser:async()=>({role,isAdmin:role==='admin'})},
  '@/lib/supabase/crew-server':{createClient:async()=>({rpc:query,from:query})},
  '@/lib/request-deadline':{withRequestDeadline:(_,load)=>load(AbortSignal.timeout(3400))},
  '@/lib/server-locale':{requestUiLocale:async()=>'nl'},
  '@/lib/events/operational-clock':{operationalClock:iso=>iso},
  '@/lib/events/event-command-navigation':navigation,'@/lib/events/event-dossier-readiness':readiness,
  '@/lib/events/event-lifecycle-checklist':lifecycle,'@/lib/events/event-register-copy':{legacyEventRevenueLabel},
  '@/lib/sales/own-register-admin-report':{parseOwnRegisterAdminReport:empty},
  '@/components/events/close-event-form':{CloseEventForm:empty},
  '@/components/events/archive-event-button':{ArchiveEventButton:empty},
  '@/components/admin/platform-ai-assistant':{PlatformAiAssistant:empty},
  '@/components/events/event-lifecycle-panel':{EventLifecyclePanel:empty},
  '@/components/events/event-register-total':{EventRegisterTotal:empty},
  '@/components/administration/administration-unavailable':{AdministrationUnavailable:empty},
 }
 const exports={}
 runInNewContext(compiled,{exports,require:name=>stubs[name]??require(name)})
 return renderToStaticMarkup(await exports.EventCommand({params:Promise.resolve({id:eventId}),workspace}))
}

for(const role of ['staff','responsible_lead']){
 test(role+' retains operational links but has no Admin Sales link',async()=>{
  const html=await render(role)
  assert.ok(html.includes('Fictief evenement'))
  assert.ok(html.includes('href="/briefings?event='+eventId+'"'))
  assert.ok(!html.includes('href="/sales?event='),role+' saw the Admin-only destination')
 })
}

test('authorized views preserve the exact event and active portal in Sales links',async()=>{
 assert.ok((await render('admin')).includes('href="/sales?event='+eventId+'"'))
 const office=await render('administrative_staff','administration')
 assert.ok(office.includes('href="/portals/administration/sales?event='+eventId+'"'))
 assert.ok(!office.includes('href="/sales?event='))
})
