import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'
import {renderToStaticMarkup} from 'react-dom/server'

const file=new URL('../components/events/event-command.tsx',import.meta.url).href
const slot=Symbol.for('upt.event.complete.report.fixture')
const state='globalThis[Symbol.for("upt.event.complete.report.fixture")]'
const crewFile=new URL('../app/(app)/events/[id]/command/page.tsx',import.meta.url).href
const adminFile=new URL('../app/(app)/portals/administration/modules/events/[id]/command/page.tsx',import.meta.url).href
const observed=new Set([file,crewFile,adminFile])
const jsxRuntime=JSON.stringify(import.meta.resolve('react/jsx-runtime'))
const fixtures={
 'next/link':'import {createElement} from '+JSON.stringify(import.meta.resolve('react'))+';export default props=>createElement("a",props)',
 'next/navigation':'export function redirect(path){throw Error("REDIRECT:"+path)};export function notFound(){throw Error("NOT_FOUND")}',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>'+state+'.actor',
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+state+'.db',
 '@/lib/server-locale':'export const requestUiLocale=async()=>'+state+'.locale',
 '@/components/events/close-event-form':'import {jsx} from '+jsxRuntime+';export function CloseEventForm(props){return jsx("output",{"data-fixture-close":props.eventId??props.reportPath})}',
 '@/components/events/archive-event-button':'import {jsx} from '+jsxRuntime+';export function ArchiveEventButton(props){return jsx("output",{"data-fixture-archive":props.eventId??props.reportPath})}',
 '@/components/admin/platform-ai-assistant':'import {jsx} from '+jsxRuntime+';export function PlatformAiAssistant(props){return jsx("output",{"data-fixture-ai":props.eventId??props.reportPath})}',
 '@/components/events/event-lifecycle-panel':'import {jsx} from '+jsxRuntime+';export function EventLifecyclePanel(props){return jsx("output",{"data-fixture-lifecycle-unavailable":props.unavailable,"data-fixture-lifecycle-workspace":props.workspace})}',
 '@/components/events/event-register-total':'import {jsx} from '+jsxRuntime+';export function EventRegisterTotal(props){return jsx("output",{"data-fixture-register":props.eventId??props.reportPath})}',
 '@/components/administration/administration-unavailable':'import {jsx} from '+jsxRuntime+';export function AdministrationUnavailable({locale}){return jsx("a",{href:"","data-fixture-office-retry":locale})}',
}
const root=new URL('../',import.meta.url)
const hook=registerHooks({
 resolve(id,context,next){
  if(id==='@/components/events/event-command')return next(file,context)
  if(context.parentURL&&observed.has(decodeURI(context.parentURL))&&Object.hasOwn(fixtures,id))return {url:'data:text/javascript,'+encodeURIComponent(fixtures[id]),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL(id.slice(2)+'.ts',root).href,context)
  if(id.startsWith('.')&&!/\.[a-z]+$/i.test(id)&&context.parentURL?.startsWith(root.href)){
   const candidate=new URL(id+'.ts',context.parentURL)
   if(existsSync(candidate))return next(candidate.href,context)
  }
  return next(id,context)
 },
 load(url,context,next){
  if(!observed.has(decodeURI(url)))return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:{
   jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
  }}).outputText}
 },
})
const [{EventCommand},{default:CrewCommandPage},{default:AdminCommandPage}]=await Promise.all([
 import(file),import(crewFile),import(adminFile),
]).finally(()=>hook.deregister())

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const eventId=id(1)
const snapshot={
 event:{id:eventId,name:'Fixture event',status:'closed',startAt:'2030-01-03T19:00:00Z',endAt:'2030-01-03T21:00:00Z',
  ended:true,registrationDeadline:null,maxJoiners:null},
 staffing:{workplaces:0,responsibles:0,targetStaff:0,scheduledCrew:0,confirmedMembers:0,waitlist:0},
 briefing:{required:0,acknowledged:0},checklists:{openingTotal:0,openingCompleted:0,closingTotal:0,closingCompleted:0},
 inventory:{items:0,lowStock:0,missing:0,damaged:0,assets:0,consumables:0},
 operations:{openIncidents:0,activeSessions:0,guestlistEntries:0,guestSpots:0,guestCheckedIn:0},sales:{netCents:0,merchCents:0,tokenCents:0},
 readiness:{responsiblesReady:false,staffingReady:false,briefingReady:false,openingReady:false,inventoryReady:false,noOpenIncidents:true},
}
const planned=Array.from({length:521},(_,i)=>({id:id(2000+i),event_id:eventId,user_id:id(4000+i%21)}))
const sessions=Array.from({length:1021},(_,i)=>({id:id(5000+i),event_id:eventId,user_id:id(7000+i%13),
 started_at:'2030-01-03T19:00:00Z',ended_at:'2030-01-03T19:01:00Z'}))
const ack=data=>({data,count:data.length,error:null})
async function fixture({locale='en',role='admin',workspace='crew',change,shiftRows=planned,sessionRows=sessions,overrides={},entry=false}={}){
 const reports={shifts:shiftRows,work_sessions:sessionRows}
 const other={
  upt_event_command_snapshot:{data:snapshot,error:null},
  upt_event_readiness_details:{data:{missingResponsibles:[],missingBriefings:[],missingOpeningChecklists:[]},error:null},
  upt_operational_alerts:ack([]),upt_admin_event_lifecycle_get:{data:{},error:null},workplaces:ack([]),
  operational_checklists:ack([]),incidents:{data:null,count:3,error:null},upt_own_register_admin_report:{data:null,error:null},...overrides,
 }
 const reads=[],observedReads=[]
 const query=table=>{
  const filters=[], order=[]
  let range=null,retry=null,signal
  const q={select(){return q},eq(...args){filters.push(['eq',...args]);return q},
   neq(...args){filters.push(['neq',...args]);return q},order(...args){order.push(args);return q},
   range(...args){range=args;return q},retry(value){retry=value;return q},
   abortSignal(value){signal=value;return q},then(resolve,reject){
    assert.ok(signal instanceof AbortSignal)
    observedReads.push({table,filters})
    if(!Object.hasOwn(reports,table))return Promise.resolve(other[table]).then(resolve,reject)
    reads.push({table,range,filters,order,retry})
    const rows=reports[table]
    // Model an ordinary server cap of 500 regardless of the requested maximum.
    const from=range?.[0]??0,to=Math.min(range?.[1]??Infinity,from+499)
    const page={data:rows.slice(from,to+1),count:rows.length,error:null}
    return Promise.resolve(change?.(table,from,page)??page).then(resolve,reject)
   }}
  return q
 }
 globalThis[slot]={actor:role===null?null:{role,isAdmin:role==='admin'},locale,db:{from:query,rpc:query}}
 try{
  const params=Promise.resolve({id:eventId})
  const view=!entry?await EventCommand({params,workspace}):await (async()=>{
   const page=workspace==='administration'?AdminCommandPage:CrewCommandPage
   const child=await page({params})
   assert.equal(child.type,EventCommand)
   return child.type(child.props)
  })()
  return {html:renderToStaticMarkup(view),reads,observedReads}
 }finally{delete globalThis[slot]}
}
function figures(html){
 const panel=html.split('data-event-end-report')[1]?.split('</section>')[0]??''
 return [...panel.matchAll(/<b>(.*?)<\/b>/g)].map(([,value])=>value).slice(0,4)
}
test('Closed event dossier retrieves complete staffing and worked totals beyond the server cap without partial totals',async()=>{
 for(const [locale,minutes] of [['nl','17 u 1 m'],['en','17 h 1 m'],['fr','17 h 1 min'],['de','17 Std. 1 Min.']]){
  const {html,reads}=await fixture({locale})
  assert.deepEqual(figures(html),['21','13',minutes,'3'],locale)
  for(const [table,ranges] of [['shifts',[[0,499],[500,999]]],['work_sessions',[[0,499],[500,999],[1000,1499]]]]){
   const pages=reads.filter(read=>read.table===table)
   assert.deepEqual(pages.map(page=>page.range),ranges)
   for(const page of pages){
    assert.deepEqual(page.order,[['id']])
    assert.equal(page.retry,false)
    assert.deepEqual(page.filters,[['eq','event_id',eventId],...(table==='shifts'?[['neq','status','cancelled'],['neq','response_status','declined']]:[])])
   }
  }
 }
})
test('Changed, duplicated or incomplete later pages preserve confirmed sibling figures and offer same-dossier retry',async t=>{
 for(const [name,alter] of [
  ['shift count drift',(table,page)=>({...page,count:page.count+1})],
  ['missing acknowledgement',(table,page)=>({...page,error:undefined})],
  ['session duplicates',(table,page)=>({...page,data:[sessions[0],...page.data.slice(1)]})],
  ['session row not returned',(table,page)=>({...page,data:page.data.slice(1)})],
  ['unbounded data count',(table,page)=>({...page,count:15001})],
 ])await t.test(name,async()=>{
  const target=name.startsWith('shift')?'shifts':'work_sessions'
  const {html,reads}=await fixture({workspace:'administration',change:(table,from,page)=>table===target&&from===500?alter(table,page):page})
  assert.deepEqual(figures(html),target==='shifts'?['Unavailable','13','17 h 1 m','3']:['21','Unavailable','Unavailable','3'])
  const panel=html.split('data-event-end-report')[1].split('</section>')[0]
  assert.match(panel,new RegExp('href="/portals/administration/modules/events/'+eventId+'/command"'))
  assert.match(panel,/Part of this report is unavailable/)
  assert.equal(reads.filter(read=>read.table===target).length,2)
 })
})
test('Complete empty reports and open sessions stay distinct; a non-admin dossier never runs report reads',async()=>{
 const confirmed=await fixture({shiftRows:[],sessionRows:[]})
 assert.deepEqual(figures(confirmed.html),['0','0','0 h 0 m','3'])
 const open=await fixture({shiftRows:[planned[0]],sessionRows:[{...sessions[0],ended_at:null}]})
 assert.deepEqual(figures(open.html),['1','1','Unavailable','3'])
 assert.match(open.html,/Incomplete: a work session is still open/)
 const staff=await fixture({role:'staff'})
 assert.doesNotMatch(staff.html,/data-event-end-report/)
 assert.deepEqual(staff.reads,[])
})

const activeSnapshot={...snapshot,event:{...snapshot.event,status:'published',ended:false}}
const activeReceipt={data:activeSnapshot,error:null}
const fixtureAlert={id:id(67),event_id:eventId,kind:'understaffed',detected_at:'2030-01-03T19:00:00Z',workplace_id:id(68),
 active_staff:2,minimum_staff:3,observed_minutes:null,threshold_minutes:null}
test('incomplete alert display data does not crash Event Command or erase its other controls',async()=>{
 const {html}=await fixture({role:'responsible_lead',entry:true,overrides:{
  upt_event_command_snapshot:activeReceipt,upt_operational_alerts:ack([{id:fixtureAlert.id,event_id:eventId}]),
 }})
 assert.match(html,/data-event-alerts="unverified"/)
 assert.match(html,/Reload alerts/)
 assert.match(html,/Fixture event/)
 assert.match(html,/Event readiness/)
})

test('ordinary Event Command routes preserve navigation, independent retries, and confirmed empty panels in four locales',async()=>{
 const texts={
  nl:['Opnieuw proberen','Meldingen opnieuw laden','Werkpleknoden konden niet worden gecontroleerd.'],
  en:['Try again','Reload alerts','Workplace requirements could not be checked.'],
  fr:['Réessayer','Recharger les alertes','Les besoins des postes n’ont pas pu être vérifiés.'],
  de:['Erneut versuchen','Meldungen neu laden','Die Anforderungen an die Arbeitsplätze konnten nicht geprüft werden.'],
 }
 for(const [locale,[retry,alertsRetry,details]] of Object.entries(texts))for(const workspace of ['crew','administration']){
  const base=workspace==='crew'?'/events':'/portals/administration/modules/events'
  const route=base+'/'+eventId+'/command'
  const opts={locale,workspace,entry:true}
  const fixtureState=(values)=>fixture({...opts,overrides:{upt_event_command_snapshot:activeReceipt,...values}})
  for(const receipt of [{data:activeSnapshot},{data:null,error:{code:'timeout'}},{data:{},error:null}]){
   const {html}=await fixtureState({upt_event_command_snapshot:receipt})
   if(workspace==='crew'){
    assert.ok(html.includes('href="'+route+'"'))
    assert.ok(html.includes(retry))
   }else assert.ok(html.includes('data-fixture-office-retry="'+locale+'"'))
   assert.doesNotMatch(html,/Fixture event|data-fixture-lifecycle/)
  }
  const recovered=await fixtureState({})
  assert.ok(recovered.html.includes('href="'+base+'"'))
  assert.match(recovered.html,/Fixture event/)
  assert.match(recovered.html,/data-fixture-close=/)
  assert.match(recovered.html,/data-fixture-lifecycle-unavailable="false"/)
  assert.doesNotMatch(recovered.html,/data-event-alerts=|Nog te regelen per werkplek|data-event-end-report=/)

  const unavailable=await fixtureState({
   upt_event_readiness_details:{data:{missingResponsibles:[],missingBriefings:[],missingOpeningChecklists:[]}},
   upt_operational_alerts:{data:[],count:null,error:null},upt_admin_event_lifecycle_get:{data:{}},
  })
  assert.ok(unavailable.html.includes(details))
  assert.ok(unavailable.html.includes(alertsRetry))
  assert.match(unavailable.html,/data-fixture-lifecycle-unavailable="true"/)
  assert.ok(unavailable.html.includes('href="'+route+'"'))
  assert.match(unavailable.html,/Fixture event/)

  const confirmed=await fixtureState({
   workplaces:ack([{id:fixtureAlert.workplace_id,name:'Fixture post'}]),
   upt_event_readiness_details:{data:{
    missingResponsibles:[{workplaceId:fixtureAlert.workplace_id,name:'Fixture post'}],missingBriefings:[],missingOpeningChecklists:[],
   },error:null},
   upt_operational_alerts:ack([
    fixtureAlert,{...fixtureAlert,id:id(69),kind:'long-break',workplace_id:null,active_staff:null,minimum_staff:null,observed_minutes:73,threshold_minutes:70},
    {...fixtureAlert,id:id(70),kind:'understaffed',minimum_staff:null,observed_minutes:53,threshold_minutes:null},
   ]),
  })
  assert.match(confirmed.html,/data-event-alerts="verified"/)
  assert.match(confirmed.html,/Bezetting: 2\/3/)
  assert.match(confirmed.html,/73 min gemeten · grens 70 min/)
  assert.match(confirmed.html,/Fixture post/)
  assert.match(confirmed.html,/Nog te regelen per werkplek/)
  assert.doesNotMatch(confirmed.html,/data-event-workplace-details="unavailable"/)
  const target=workspace==='crew'?'/briefings':'/portals/administration/modules/briefings'
  assert.ok(confirmed.html.includes('href="'+target+'?event='+eventId+'"'))
  const activeFilters=confirmed.observedReads.find(row=>row.table==='upt_operational_alerts').filters
  assert.deepEqual(activeFilters,[['eq','event_id',eventId]])
 }
})

test('incomplete optional alert values keep the authorized dossier visible and do not manufacture a label or count',async()=>{
 const options={role:'responsible_lead',entry:true,overrides:{upt_event_command_snapshot:activeReceipt}}
 for(const subset of [
  {...fixtureAlert,kind:''},{...fixtureAlert,detected_at:'invalid'},
  {...fixtureAlert,workplace_id:17},{...fixtureAlert,observed_minutes:-2},
  {...fixtureAlert,active_staff:undefined},
 ]){
  const failed=await fixture({...options,overrides:{...options.overrides,upt_operational_alerts:ack([subset])}})
  assert.match(failed.html,/data-event-alerts="unverified"/)
  assert.doesNotMatch(failed.html,/Bezetting: 2\/3/)
  assert.match(failed.html,/Fixture event/)
 }
 const partialLabels=await fixture({...options,overrides:{...options.overrides,
  workplaces:{data:[null,{id:fixtureAlert.workplace_id,name:'Provisional label'}],error:{code:'timeout'}},
  upt_operational_alerts:ack([fixtureAlert]),
 }})
 assert.match(partialLabels.html,/data-event-alerts="verified"/)
 assert.doesNotMatch(partialLabels.html,/Provisional label/)
 const staff=await fixture({...options,role:'staff'})
 assert.doesNotMatch(staff.html,/data-event-alerts|data-fixture-lifecycle|data-fixture-close/)
 assert.ok(!staff.observedReads.some(row=>row.table==='upt_operational_alerts'||row.table==='upt_admin_event_lifecycle_get'))
})

test('archived Event Command shows its read-only dossier/report without close, archive or assistant actions',async()=>{
 const value={...snapshot,event:{...snapshot.event,status:'archived'}}
 const {html,observedReads}=await fixture({entry:true,workspace:'administration',shiftRows:[],sessionRows:[],overrides:{
  upt_event_command_snapshot:{data:value,error:null},incidents:{count:0,data:null},
 }})
 assert.match(html,/Gearchiveerd · alleen-lezen/)
 assert.match(html,/data-event-end-report/)
 assert.match(html,/Part of this report is unavailable/)
 assert.deepEqual(figures(html),['0','0','0 h 0 m','Unavailable'])
 assert.doesNotMatch(html,/data-fixture-close|data-fixture-archive|data-fixture-ai/)
 assert.ok(!observedReads.some(row=>row.table==='upt_own_register_admin_report'))
})
