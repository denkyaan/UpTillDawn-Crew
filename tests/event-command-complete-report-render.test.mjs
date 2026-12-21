import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'
import {renderToStaticMarkup} from 'react-dom/server'

const file=new URL('../components/events/event-command.tsx',import.meta.url).href
const slot=Symbol.for('upt.event.complete.report.fixture')
const state='globalThis[Symbol.for("upt.event.complete.report.fixture")]'
const fixtures={
 'next/link':'import {createElement} from '+JSON.stringify(import.meta.resolve('react'))+';export default props=>createElement("a",props)',
 'next/navigation':'export function redirect(path){throw Error("REDIRECT:"+path)}',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>'+state+'.actor',
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+state+'.db',
 '@/lib/server-locale':'export const requestUiLocale=async()=>'+state+'.locale',
 '@/components/events/close-event-form':'export function CloseEventForm(){return null}',
 '@/components/events/archive-event-button':'export function ArchiveEventButton(){return null}',
 '@/components/admin/platform-ai-assistant':'export function PlatformAiAssistant(){return null}',
 '@/components/events/event-lifecycle-panel':'export function EventLifecyclePanel(){return null}',
 '@/components/events/event-register-total':'export function EventRegisterTotal(){return null}',
 '@/components/administration/administration-unavailable':'export function AdministrationUnavailable(){return null}',
}
const root=new URL('../',import.meta.url)
const hook=registerHooks({
 resolve(id,context,next){
  if(context.parentURL===file&&Object.hasOwn(fixtures,id))return {url:'data:text/javascript,'+encodeURIComponent(fixtures[id]),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL(id.slice(2)+'.ts',root).href,context)
  if(id.startsWith('.')&&!/\.[a-z]+$/i.test(id)&&context.parentURL?.startsWith(root.href)){
   const candidate=new URL(id+'.ts',context.parentURL)
   if(existsSync(candidate))return next(candidate.href,context)
  }
  return next(id,context)
 },
 load(url,context,next){
  if(url!==file)return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:{
   jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
  }}).outputText}
 },
})
const {EventCommand}=await import(file).finally(()=>hook.deregister())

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
async function fixture({locale='en',role='admin',workspace='crew',change,shiftRows=planned,sessionRows=sessions}={}){
 const reports={shifts:shiftRows,work_sessions:sessionRows}
 const other={
  upt_event_command_snapshot:{data:snapshot,error:null},
  upt_event_readiness_details:{data:{missingResponsibles:[],missingBriefings:[],missingOpeningChecklists:[]},error:null},
  upt_operational_alerts:ack([]),upt_admin_event_lifecycle_get:{data:{},error:null},workplaces:ack([]),
  operational_checklists:ack([]),incidents:{data:null,count:3,error:null},upt_own_register_admin_report:{data:null,error:null},
 }
 const reads=[]
 const query=table=>{
  const filters=[], order=[]
  let range=null,retry=null,signal
  const q={select(){return q},eq(...args){filters.push(['eq',...args]);return q},
   neq(...args){filters.push(['neq',...args]);return q},order(...args){order.push(args);return q},
   range(...args){range=args;return q},retry(value){retry=value;return q},
   abortSignal(value){signal=value;return q},then(resolve,reject){
    assert.ok(signal instanceof AbortSignal)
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
 globalThis[slot]={actor:{role,isAdmin:role==='admin'},locale,db:{from:query,rpc:query}}
 try{
  return {html:renderToStaticMarkup(await EventCommand({params:Promise.resolve({id:eventId}),workspace})),reads}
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
