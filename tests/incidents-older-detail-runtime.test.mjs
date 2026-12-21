import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'
import {renderToStaticMarkup} from 'react-dom/server'

const file=new URL('../app/(app)/incidents/page.tsx',import.meta.url)
const slot=Symbol.for('upt.older.incident.fixture')
const state='globalThis[Symbol.for("upt.older.incident.fixture")]'
const jsxRuntime=JSON.stringify(import.meta.resolve('react/jsx-runtime'))
const fixtures={
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+state+'.db',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>'+state+'.actor',
 '@/lib/server-locale':'export const requestUiLocale=async()=>'+state+'.locale',
 'next/navigation':'export const redirect=path=>{throw Error("REDIRECT:"+path)}',
 '@/components/responsible/responsible-notification-focus':'import {jsx} from '+jsxRuntime+';export function ResponsibleNotificationFocus({anchor}){return jsx("output",{"data-fixture-incident-focus":anchor})}',
 '@/components/crew/incident-form':'import {jsx} from '+jsxRuntime+';export function IncidentForm({events,defaultEventId,defaultWorkplaceId}){return jsx("select",{disabled:!events.length,defaultValue:defaultEventId,"data-fixture-report-workplace":defaultWorkplaceId,children:events.map(event=>jsx("option",{value:event.id,children:event.name},event.id))})}',
 '@/components/crew/incident-controls':'import {jsx} from '+jsxRuntime+';export function IncidentControls({id,resolved}){return jsx("output",{"data-fixture-incident-control":id,"data-fixture-incident-resolved":resolved})}',
 '@/components/crew/emergency-information-panel':'import {jsx} from '+jsxRuntime+';export function EmergencyInformationPanel({info}){return jsx("output",{"data-fixture-emergency-event":info.eventId,"data-fixture-emergency-updated":info.updatedAt,children:info.eventName})}',
}
const hooks=registerHooks({
 resolve(id,context,next){
  if(context.parentURL!==file.href)return next(id,context)
  if(Object.hasOwn(fixtures,id))return {url:'data:text/javascript,'+encodeURIComponent(fixtures[id]),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
  return next(id,context)
 },
 load(url,context,next){
  if(url!==file.href)return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{
   jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
  }}).outputText}
 },
})
const {default:IncidentPage}=await import(file.href).finally(()=>hooks.deregister())

const id=n=>'6ebe57fe-949f-4e31-bb5f-'+String(n).padStart(12,'0')
const [event,workplace,older,actor]=[1,2,3,4].map(id)
const row=(identity,message)=>({id:identity,event_id:event,workplace_id:workplace,message,
 status:'open',created_at:'2034-01-02T18:35:00Z',category:'safety',urgency:'normal'})
const recent=row(id(5),'Synthetic recent report'),selected=row(older,'Synthetic older report')
const complete=Array.from({length:500},(_,index)=>row(id(index+100),'Filler report'))
const firstDossierSample=[recent,...complete.slice(0,99)]
const reply=(data,count=Array.isArray(data)?data.length:null)=>({data,count,error:null})
function render(hold,locale='fr'){
 const pages=[]
 const db={
  rpc(name){assert.equal(name,'upt_current_work_context');return {abortSignal:async()=>reply([])}},
  from(table){
   let signal
   const q={select:()=>q,neq:()=>q,limit:()=>q,order:()=>q,lte:()=>q,gte:()=>q,
    eq:()=>q,retry(value){assert.equal(value,false);return q},
    abortSignal(value){signal=value;return q},
    range(from,to){
     assert.equal(table,'incidents');assert.equal(to,from+499)
     pages.push({from,signal})
     if(from===0)return Promise.resolve(reply(complete,501))
     assert.equal(from,500)
     return hold?hold(signal):Promise.resolve(reply([selected],501))
    },
    then(resolve,reject){
     const result=table==='events'?reply([{id:event,name:'Synthetic event'}]):
      table==='incidents'?reply(firstDossierSample,501):reply([])
     return Promise.resolve(result).then(resolve,reject)
    },
   }
   return q
  },
 }
 globalThis[slot]={db,actor:{id:actor,role:'admin'},locale}
 const output=IncidentPage({searchParams:Promise.resolve({event,workplace,scope:'dossier',incident:older})})
  .then(renderToStaticMarkup).finally(()=>delete globalThis[slot])
 return {output,pages}
}

test('older incident recovery aborts its held second page, renders the recent report and permits the same dossier to reload',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const entered=Promise.withResolvers(),transport=Promise.withResolvers()
 try{
  const stalled=render(signal=>{entered.resolve(signal);return transport.promise})
  const signal=await entered.promise
  assert.ok(signal instanceof AbortSignal)
  assert.equal(signal.aborted,false)
  t.mock.timers.tick(4200)
  const html=await stalled.output
  assert.equal(signal.aborted,true)
  assert.deepEqual(stalled.pages.map(page=>page.from),[0,500])
  assert.match(html,/Synthetic recent report/)
  assert.match(html,/data-incident-target-retry/)
  assert.match(html,/Impossible de charger le signalement sélectionné/)
  assert.match(html,/href=""[^>]*>Réessayer/)
  assert.doesNotMatch(html,/Synthetic older report/)
  transport.resolve(reply([selected],501))

  const restored=render()
  const fresh=await restored.output
  assert.deepEqual(restored.pages.map(page=>page.from),[0,500])
  assert.match(fresh,/Synthetic recent report/)
  assert.match(fresh,/Synthetic older report/)
  assert.doesNotMatch(fresh,/data-incident-target-retry/)
 }finally{transport.resolve(reply([selected],501));t.mock.timers.reset()}
})

const ownShift={id:id(6),event_id:event,workplace_id:workplace,events:{name:'Synthetic event'},workplaces:{name:'Bar'}}
const liveContext={shift_id:ownShift.id,event_id:event,workplace_id:workplace,event_name:'Synthetic event',workplace_name:'Bar'}
const otherEvent=id(7),otherWorkplace=id(8)
const otherShift={...ownShift,id:id(9),event_id:otherEvent,workplace_id:otherWorkplace}
const members=[{id:event,name:'Synthetic event',address:'Fixture street'},{id:otherEvent,name:'Next workspace'}]
const ownReport={...recent,reporter_id:actor}
const unavailable={data:null,error:{code:'timeout'},count:null}
function scenario({role='staff',locale='en',params={},officeHelp=false,promotionHelp=false,result={},signed=[]}={}){
 const reads=[],media=[]
 const tableRows={
  events:reply(members),shifts:reply([ownShift]),incidents:reply([ownReport],1),
  event_emergency_information:reply([]),upt_current_work_context:reply([]),
  responsible_assignments:reply([{event_id:event,workplace_id:workplace}]),...result,
 }
 function read(table){
  assert.ok(Object.hasOwn(tableRows,table),table)
  const filters=[]
  let signal
  const q={select(...args){filters.push(['select',...args]);return q},
   eq(...args){filters.push(['eq',...args]);return q},
   in(...args){filters.push(['in',...args]);return q},
   or(...args){filters.push(['or',...args]);return q},
   neq(...args){filters.push(['neq',...args]);return q},
   retry(value){assert.equal(value,false);return q},
   limit(n){filters.push(['limit',n]);return q},order(...args){filters.push(['order',...args]);return q},lte(){return q},gte(){return q},
   abortSignal(value){signal=value;return q},
   then(resolve,reject){
    assert.ok(signal instanceof AbortSignal)
    reads.push({table,filters})
    const receipt=tableRows[table]
    return Promise.resolve(typeof receipt==='function'?receipt(filters):receipt).then(resolve,reject)
   },
  }
  return q
 }
 const db={from:read,rpc:read,storage:{from(bucket){assert.equal(bucket,'incident-photos');return {
  async createSignedUrls(paths,seconds){media.push(paths);assert.equal(seconds,300);return reply(signed)},
 }}}}
 globalThis[slot]={db,actor:role?{id:actor,role}:null,locale}
 const output=IncidentPage({searchParams:Promise.resolve(params),officeHelp,promotionHelp})
  .then(renderToStaticMarkup).finally(()=>delete globalThis[slot])
 return {output,reads,media}
}

test('live work keeps the active event selectable when no scheduled shift choice is available',async()=>{
 for(const locale of ['nl','en','fr','de'])for(const officeHelp of [false,true])for(const shifts of [reply([]),unavailable]){
  const view=scenario({locale,officeHelp,result:{shifts,upt_current_work_context:reply([liveContext])}})
  const html=await view.output
  assert.match(html,new RegExp('<select data-fixture-report-workplace="'+workplace+'"><option value="'+event+'" selected="">Synthetic event</option>'))
  assert.doesNotMatch(html,/Next workspace|data-incident-read-retry="context"/)
 }
})

const emptyReportCopy={nl:'Geen help oproepen.',fr:'Aucune demande d’aide.',en:'No help requests.',de:'Keine Hilfeanfragen.'}

test('Original Help distinguishes known empty, incident outage and emergency information outage across all locales',async()=>{
 const copies={nl:'Opnieuw proberen',en:'Try again',fr:'Réessayer',de:'Erneut versuchen'}
 for(const [locale,retry] of Object.entries(copies)){
  const empty=await scenario({locale,officeHelp:true,result:{incidents:reply([])}}).output
  assert.ok(empty.includes(emptyReportCopy[locale]),locale)
  assert.doesNotMatch(empty,/data-incident-read-retry/)
  const incomplete=await scenario({locale,officeHelp:true,result:{incidents:unavailable,event_emergency_information:unavailable}}).output
  for(const kind of ['list','emergency'])assert.match(incomplete,new RegExp('data-incident-read-retry="'+kind+'"[^>]*>.*?href=""[^>]*>'+retry+'<'))
  assert.match(incomplete,/data-fixture-report-workplace/)
  assert.equal(incomplete.includes(emptyReportCopy[locale]),false)
  assert.doesNotMatch(incomplete,/data-fixture-emergency-event/)
  const recovered=await scenario({locale,officeHelp:true,params:{event,workplace,user:actor,incident:ownReport.id}}).output
  assert.match(recovered,new RegExp('data-fixture-incident-focus="incident-'+ownReport.id+'"'))
  assert.match(recovered,new RegExp('id="incident-'+ownReport.id+'" tabindex="-1"'))
  assert.doesNotMatch(recovered,/data-incident-read-retry/)
 }
})

test('personal Help presents a known no-shift result without falling back to other screens or loading records',async()=>{
 for(const mode of [{officeHelp:true},{promotionHelp:true}]){
  const noShift=scenario({...mode,result:{shifts:reply([])}})
  assert.match(await noShift.output,/No active shift/)
  if(mode.promotionHelp)assert.deepEqual(noShift.reads.map(row=>row.table).sort(),['shifts','upt_current_work_context'])
  const failed=scenario({...mode,result:{shifts:unavailable}})
  assert.match(await failed.output,/data-incident-read-retry="context"/)
  if(mode.promotionHelp)assert.deepEqual(failed.reads.map(row=>row.table).sort(),['shifts','upt_current_work_context'])
 }
 assert.equal(await scenario({role:null}).output,'')
 const staffWithoutShift=scenario({result:{shifts:reply([])}})
 await assert.rejects(staffWithoutShift.output,/REDIRECT:\/events/)
 const noEvent=await scenario({role:'admin',result:{events:reply([])}}).output
 assert.match(noEvent,/Incidents are available from the start/)
})

test('Promotion Help keeps its current assigned event and workplace in its personal reporting view',async()=>{
 const scoped=scenario({role:'responsible_lead',promotionHelp:true,params:{event:otherEvent,scope:'dossier'},result:{
  events:reply(members.slice(0,1)),shifts:reply([]),upt_current_work_context:reply([liveContext]),
  incidents:reply([ownReport,{...selected,reporter_id:actor,event_id:otherEvent,workplace_id:otherWorkplace}]),
 }})
 const html=await scoped.output
 assert.match(html,/Synthetic recent report/)
 assert.match(html,new RegExp('<option value="'+event+'" selected="">'))
 assert.doesNotMatch(html,/data-incident-dossier|Synthetic older report|data-fixture-incident-control/)
 for(const table of ['events','incidents','event_emergency_information']){
  assert.ok(scoped.reads.find(read=>read.table===table).filters.some(([method,,ids])=>method==='in'&&JSON.stringify(ids)===JSON.stringify([event])))
 }
})

test('Original dossier labels missing and unconfirmed results separately before offering the same-dossier retry',async()=>{
 const title='data-incident-dossier-unavailable'
 const options={role:'admin',params:{scope:'dossier',event}}
 for(const [params,result,failed] of [
  [{scope:'dossier'},{},false],[{scope:'dossier',event},{events:reply([])},false],
  [{scope:'dossier',event},{events:unavailable},true],[{scope:'dossier',event},{incidents:unavailable},true],
  [{scope:'dossier',event},{incidents:reply([ownReport],null)},true],
  [{scope:'dossier',event},{incidents:reply([ownReport],Infinity)},true],
  [{scope:'dossier',event},{incidents:reply([ownReport],0)},true],
 ]){
  const view=scenario({...options,params,result})
  const html=await view.output
  assert.match(html,new RegExp(title))
  assert.match(html,failed?/href=""[^>]*>Try again</:/href="\?"/)
  assert.doesNotMatch(html,/data-fixture-report-workplace|Synthetic recent report/)
 }
 const empty=await scenario({...options,result:{incidents:reply([],0)}}).output
 assert.match(empty,/data-incident-dossier="true"/)
 assert.match(empty,/No help requests/)
 assert.doesNotMatch(empty,/data-incident-read-retry|data-fixture-emergency-event/)
})

test('confirmed manager reports preserve live incident text during partial media recovery',async()=>{
 const video={...ownReport,photo_path:'fixture/clip.MOV?preview=1',escalated_at:'2034-01-02T18:40:00Z',people_involved:'Fixture people',action_taken:'Fixture action'}
 const photo={...selected,photo_path:'fixture/picture.png',status:'resolved',escalated_at:'2034-01-02T18:40:00Z',
  acknowledged_at:'2034-01-02T18:39:00Z',resolved_at:'2034-01-02T18:42:00Z'}
 const options={role:'admin',locale:'de',params:{event,workplace},result:{incidents:reply([video,photo],2)}}
 const partial=scenario({...options,signed:[{path:video.photo_path,signedUrl:'/fixture-video'}]})
 const html=await partial.output
 assert.deepEqual(partial.media,[[video.photo_path,photo.photo_path]])
 assert.match(html,/data-incident-media-retry/)
 assert.match(html,/href=""[^>]*>Erneut versuchen/)
 assert.match(html,/<video src="\/fixture-video"/)
 assert.match(html,/Vorfallmedium wird geprüft oder ist nicht verfügbar/)
 assert.match(html,/Fixture people/)
 assert.match(html,/Fixture action/)
 assert.match(html,/ESKALIERT/)
 assert.match(html,/Bestätigt:/)
 assert.match(html,/Gelöst:/)
 assert.match(html,/id="help-focus"/)
 const green=await scenario({...options,signed:[{path:video.photo_path,signedUrl:'/fixture-video'},{path:photo.photo_path,signedUrl:'/fixture-image'}]}).output
 assert.match(green,/<img src="\/fixture-image"/)
 assert.match(green,/data-fixture-incident-resolved="true"/)
 assert.doesNotMatch(green,/data-incident-media-retry/)
})

test('responsible incident workspace retains known report context when its workplace directory read recovers',async()=>{
 const unreachable=scenario({role:'responsible_lead',result:{responsible_assignments:unavailable}})
 assert.match(await unreachable.output,/data-incident-read-retry="list"/)
 const restored=scenario({role:'responsible_lead',params:{event,workplace},result:{shifts:reply([ownShift,otherShift]),incidents:reply([ownReport])}})
 const fresh=await restored.output
 assert.match(fresh,/Synthetic recent report/)
 assert.match(fresh,/data-fixture-incident-control/)
 assert.doesNotMatch(fresh,/data-incident-read-retry/)
 const fromDossier={role:'responsible_lead',params:{scope:'dossier',event}}
 assert.match(await scenario({...fromDossier,result:{responsible_assignments:unavailable}}).output,/data-incident-dossier-unavailable/)
 assert.match(await scenario(fromDossier).output,/data-incident-dossier="true"/)
})

test('event dossier confirms a complete first sample before calling it empty or capped',async()=>{
 const reports=Array.from({length:100},(_,index)=>row(id(1000+index),'Verified dossier report '+index))
 for(const locale of ['nl','fr','en','de']){
  const options={role:'admin',locale,params:{scope:'dossier',event}}
  for(const [sample,count] of [[[],1],[[ownReport],2],[reports.slice(0,99),101]]){
   const {output}=scenario({...options,result:{incidents:reply(sample,count)}})
   const html=await output
   assert.match(html,/data-incident-dossier-unavailable/)
   assert.match(html,/href=""/)
   assert.equal(html.includes(emptyReportCopy[locale]),false)
   assert.doesNotMatch(html,/Synthetic recent report|Verified dossier report/)
  }
  const exact=await scenario({...options,result:{incidents:reply(reports,100)}}).output
  assert.match(exact,/data-incident-dossier="true"/)
  assert.equal((exact.match(/<article\b/g)||[]).length,100)
  const capped=await scenario({...options,result:{incidents:reply(reports,101)}}).output
  assert.match(capped,/data-incident-dossier="true"/)
  assert.match(capped,/role="status"/)
  assert.equal((capped.match(/<article\b/g)||[]).length,100)
 }
})

test('same-second focused incident reports retain backend microsecond timestamps and stable ties',async()=>{
 const report=(identity,message,created_at)=>({...ownReport,id:id(identity),message,created_at})
 const earlier=report(201,'Earlier radio report','2034-01-02T18:35:00.123101Z')
 const later=report(202,'Latest bar report','2034-01-02T19:35:00.123902+01:00')
 const tied=report(203,'Latest gate report','2034-01-02T18:35:00.123902Z')
 for(const role of ['admin','responsible_lead']){
  const view=scenario({role,params:{event,workplace},result:{incidents:reply([earlier,later,tied],3)}})
  const html=await view.output
  assert.ok(html.indexOf('Latest gate report')<html.indexOf('Latest bar report'))
  assert.ok(html.indexOf('Latest bar report')<html.indexOf('Earlier radio report'))
  const listRead=view.reads.find(read=>read.table==='incidents')
  assert.deepEqual(listRead.filters.filter(([method])=>method==='order'),[
   ['order','created_at',{ascending:false}],['order','id',{ascending:false}],
  ])
 }
})

test('opening a specific acknowledged report focuses it ahead of recently resolved work without changing its state',async()=>{
 const olderAcknowledged={...ownReport,id:id(304),message:'Earlier acknowledged report',status:'acknowledged',
  created_at:'2034-01-02T18:35:00Z',acknowledged_at:'2034-01-02T18:37:00Z'}
 const freshResolved={...ownReport,id:id(305),message:'Newer completed report',status:'resolved',
  created_at:'2034-01-02T18:40:00Z',acknowledged_at:'2034-01-02T18:41:00Z',resolved_at:'2034-01-02T18:42:00Z'}
 for(const role of ['admin','responsible_lead']){
  const options={role,result:{incidents:reply([freshResolved,olderAcknowledged],2)}}
  const scoped=await scenario({...options,params:{event,workplace,user:actor,incident:olderAcknowledged.id}}).output
  assert.ok(scoped.indexOf(olderAcknowledged.message)<scoped.indexOf(freshResolved.message))
  assert.ok(scoped.includes('data-fixture-incident-focus="incident-'+olderAcknowledged.id+'"'))
  assert.ok(scoped.includes('data-fixture-incident-control="'+olderAcknowledged.id+'" data-fixture-incident-resolved="false"'))
  assert.ok(scoped.includes('data-fixture-incident-control="'+freshResolved.id+'" data-fixture-incident-resolved="true"'))
  const plain=await scenario(options).output
  assert.ok(plain.indexOf(freshResolved.message)<plain.indexOf(olderAcknowledged.message))
  assert.doesNotMatch(plain,/data-fixture-incident-focus/)
 }
})


test('an older incident with incomplete timeline data offers an exact dossier retry without hiding recent work',async()=>{
 for(const locale of ['nl','fr','en','de']){
  for(const receipt of [{data:[selected],count:501},reply([{...selected,created_at:'2034-02-31T12:00:00Z'}],501),
   reply([{...selected,resolved_at:'unknown'}],501)]){
   const {output}=render(()=>Promise.resolve(receipt),locale)
   const html=await output
   assert.match(html,/Synthetic recent report/)
   assert.match(html,/data-incident-target-retry/)
   assert.match(html,/href=""/)
   assert.doesNotMatch(html,/Synthetic older report|data-fixture-incident-focus/)
  }
  const healed=await render(undefined,locale).output
  assert.match(healed,/Synthetic older report/)
  assert.match(healed,/data-fixture-incident-focus/)
 }
})

test('only a single confirmed active event supplies unambiguous default emergency info for Admin',async()=>{
 const confirmed={event_id:event,emergency_number:'112',first_aid_contact:null,security_contact:null,
  assembly_point:null,procedure:null,updated_at:'2034-01-02T18:35:00.123456Z'}
 for(const locale of ['nl','fr','en','de']){
  const options={role:'admin',locale}
  const out=(events,info,params={})=>scenario({...options,params,result:{events:reply(events),shifts:reply([]),event_emergency_information:info}}).output
  const html=await out(members.slice(0,1),reply([confirmed]))
  assert.ok(html.includes('data-fixture-emergency-event="'+event+'"'))
  assert.match(html,/data-fixture-emergency-updated="2034-01-02T18:35:00.123456Z"/)
  assert.match(html,/Synthetic recent report/)
  assert.doesNotMatch(await out(members,reply([confirmed])),/data-fixture-emergency-event/)
  assert.ok((await out(members,reply([confirmed]),{event})).includes('data-fixture-emergency-event="'+event+'"'))
  for(const unavailable of [{data:[]},reply([{...confirmed,updated_at:'2034-02-31T18:35:00Z'}])]){
   const problem=await out(members.slice(0,1),unavailable)
   assert.match(problem,/data-incident-read-retry="emergency"/)
   assert.doesNotMatch(problem,/data-fixture-emergency-event/)
   assert.match(problem,/Synthetic recent report/)
  }
 }
})

test('Admin sees localized incident availability only when the event list is confirmed empty',async()=>{
 for(const [locale,copy,retry] of [
  ['nl','Incidenten zijn beschikbaar vanaf de start van een lopend evenement.','Opnieuw proberen'],
  ['fr','Les incidents sont disponibles dès le début d’un événement en cours.','Réessayer'],
  ['en','Incidents are available from the start of an active event.','Try again'],
  ['de','Vorfälle sind ab dem Start einer laufenden Veranstaltung verfügbar.','Erneut versuchen'],
 ]){
  const confirmed=await scenario({locale,role:'admin',result:{events:reply([])}}).output
  assert.ok(confirmed.includes(copy),locale)
  assert.doesNotMatch(confirmed,/data-incident-read-retry|data-fixture-incident-control/)
  const interrupted=await scenario({locale,role:'admin',result:{events:unavailable}}).output
  assert.ok(!interrupted.includes(copy),locale)
  assert.ok(interrupted.includes(retry),locale)
  assert.match(interrupted,/data-incident-read-retry="context"/)
 }
})

test('Original live incident views verify the latest scoped sample without losing independent help controls',async()=>{
 const copies={nl:'Opnieuw proberen',en:'Try again',fr:'Réessayer',de:'Erneut versuchen'}
 const completeSample=Array.from({length:100},(_,i)=>({...row(id(1000+i),'Fixture live report '+i),reporter_id:actor}))
 for(const [role,promotionHelp,officeHelp] of [
  ['admin',false,false],['responsible_lead',false,false],['staff',false,true],['staff',true,false],
 ])for(const [locale,retry] of Object.entries(copies)){
  const opts={role,locale,promotionHelp,officeHelp}
  const scoped=scenario({...opts,result:{events:reply(members.slice(0,1)),incidents:filters=>{
   assert.ok(filters.some(([method,column,ids])=>method==='in'&&column==='event_id'&&JSON.stringify(ids)===JSON.stringify([event])))
   assert.ok(filters.some(([method,columns,options])=>method==='select'&&columns.includes('created_at')&&options?.count==='exact'))
   assert.ok(filters.some(([method,size])=>method==='limit'&&size===100))
   if(role==='staff')assert.ok(filters.some(([method,expression])=>method==='or'&&expression.includes('reporter_id.eq.'+actor)))
   return reply(completeSample,104)
  }}})
  const completeHtml=await scoped.output
  assert.match(completeHtml,/Fixture live report 99/)
  assert.match(completeHtml,/data-fixture-emergency-event/)
  assert.doesNotMatch(completeHtml,/data-incident-read-retry="list"/)
  for(const receipt of [reply([],1),reply([ownReport],2),reply([],null),reply([ownReport,ownReport],2),reply(completeSample.slice(0,99),104)]){
   const {output}=scenario({...opts,result:{events:reply(members.slice(0,1)),incidents:receipt}})
   const html=await output
   assert.match(html,new RegExp('data-incident-read-retry="list"[^>]*>.*?href=""[^>]*>'+retry+'<'))
   assert.match(html,/data-fixture-emergency-event/)
   assert.equal(html.includes(emptyReportCopy[locale]),false)
   assert.doesNotMatch(html,/Synthetic recent report|Fixture live report/)
   if(role!=='admin')assert.match(html,/data-fixture-report-workplace/)
  }
  const empty=await scenario({...opts,result:{events:reply(members.slice(0,1)),incidents:reply([],0)}}).output
  assert.ok(empty.includes(emptyReportCopy[locale]),locale)
  assert.doesNotMatch(empty,/data-incident-read-retry="list"/)
 }
 const unconfirmed=scenario({role:'admin',result:{events:unavailable}})
 assert.match(await unconfirmed.output,/data-incident-read-retry="context"/)
 assert.ok(!unconfirmed.reads.some(read=>read.table==='incidents'))
})

test('Original incident administrators retain the confirmed queue when personal work context is interrupted',async()=>{
 for(const [locale,emptyCopy] of [
  ['nl','Incidenten zijn beschikbaar vanaf de start van een lopend evenement.'],
  ['fr','Les incidents sont disponibles dès le début d’un événement en cours.'],
  ['en','Incidents are available from the start of an active event.'],
  ['de','Vorfälle sind ab dem Start einer laufenden Veranstaltung verfügbar.'],
 ]){
  const options={role:'admin',locale}
  const interrupted=await scenario({...options,result:{shifts:reply([]),upt_current_work_context:unavailable}}).output
  assert.match(interrupted,/Synthetic recent report/)
  assert.match(interrupted,/data-incident-read-retry="context"/)
  assert.match(interrupted,/data-fixture-incident-control/)
  assert.doesNotMatch(interrupted,/data-fixture-emergency-event/)
  const sole=await scenario({...options,result:{events:reply(members.slice(0,1)),upt_current_work_context:unavailable}}).output
  assert.match(sole,/data-fixture-emergency-event/)
  assert.match(sole,/Synthetic recent report/)
  const empty=await scenario({...options,result:{events:reply([]),upt_current_work_context:unavailable}}).output
  assert.ok(empty.includes(emptyCopy),locale)
  assert.doesNotMatch(empty,/data-incident-read-retry|Synthetic recent report/)
  const restored=await scenario(options).output
  assert.match(restored,/Synthetic recent report/)
  assert.doesNotMatch(restored,/data-incident-read-retry="context"/)
 }
 const staff=await scenario({result:{shifts:reply([]),upt_current_work_context:unavailable}}).output
 assert.match(staff,/data-incident-read-retry="context"/)
 assert.doesNotMatch(staff,/Synthetic recent report|data-fixture-incident-control/)
})

test('Original incident emergency details use only the verified live event scope and recover independently of the queue',async()=>{
 const confirmed={event_id:event,emergency_number:'112',first_aid_contact:null,security_contact:null,
  assembly_point:null,procedure:null,updated_at:'2034-01-02T18:35:00.123456Z'}
 const unrelated={...confirmed,event_id:otherEvent,updated_at:'2034-02-31T19:00:00Z'}
 for(const locale of ['nl','en','fr','de'])for(const [role,officeHelp] of [['admin',false],['responsible_lead',false],['staff',true]]){
  const view=(info,params={event},events=reply(members))=>scenario({role,locale,officeHelp,params,result:{events,event_emergency_information:info}})
  const recovered=view(filters=>{
   const ids=filters.find(([method,column])=>method==='in'&&column==='event_id')?.[2]
   return reply(ids?.length===1&&ids[0]===event?[confirmed]:[confirmed,unrelated])
  })
  const html=await recovered.output
  assert.match(html,new RegExp('data-fixture-emergency-event="'+event+'"'))
  assert.match(html,/data-fixture-emergency-updated="2034-01-02T18:35:00.123456Z"/)
  assert.match(html,/Synthetic recent report/)
  assert.doesNotMatch(html,/data-incident-read-retry="emergency"/)
  const interrupted=view(unavailable)
  const lost=await interrupted.output
  assert.match(lost,/data-incident-read-retry="emergency".*href=""/)
  assert.doesNotMatch(lost,/data-fixture-emergency-event/)
  assert.match(lost,/Synthetic recent report/)
  const knownEmpty=await view(reply([])).output
  assert.match(knownEmpty,/data-fixture-emergency-event/)
  assert.doesNotMatch(knownEmpty,/data-fixture-emergency-updated|data-incident-read-retry="emergency"/)
  const wait=view(()=>assert.fail('Unverified events cannot supply an emergency-information request'),{event},unavailable)
  assert.match(await wait.output,/data-incident-read-retry="context"/)
  assert.ok(!wait.reads.some(read=>read.table==='event_emergency_information'))
 }
})

test('Help offers the live shift and its emergency information rather than an obsolete work context',async()=>{
 for(const locale of ['nl','fr','en','de']){
  const staleContext={...liveContext,event_id:otherEvent,workplace_id:otherWorkplace}
  for(const params of [{},{event:otherEvent}]){
   const view=scenario({locale,officeHelp:true,params,result:{events:reply(members.slice(0,1)),upt_current_work_context:reply([staleContext])}})
   const html=await view.output
   assert.match(html,new RegExp('data-fixture-report-workplace="'+workplace+'"'))
   assert.match(html,new RegExp('data-fixture-emergency-event="'+event+'"'))
   assert.doesNotMatch(html,new RegExp(otherWorkplace))
  }
  const unavailable=await scenario({locale,officeHelp:true,result:{events:reply(members.slice(0,1)),shifts:reply([]),upt_current_work_context:reply([staleContext])}}).output
  assert.doesNotMatch(unavailable,/data-fixture-report-workplace/)
 }
})

test('Help distinguishes a known second event, an obsolete work context and a failed current-context read',async()=>{
 const stale={...liveContext,event_id:id(19),workplace_id:id(20)}
 const explicit=scenario({role:'admin',params:{event:otherEvent},result:{upt_current_work_context:reply([stale,liveContext])}})
 assert.match(await explicit.output,new RegExp('data-fixture-emergency-event="'+otherEvent+'"'))
 assert.ok(explicit.reads.find(x=>x.table==='event_emergency_information').filters.some(([method,column,ids])=>
  method==='in'&&column==='event_id'&&JSON.stringify(ids)===JSON.stringify([otherEvent])))
 const recovered=await scenario({officeHelp:true,result:{shifts:reply([]),upt_current_work_context:reply([stale,liveContext])}}).output
 assert.match(recovered,new RegExp('data-fixture-emergency-event="'+event+'"'))
 assert.match(recovered,new RegExp('data-fixture-report-workplace="'+workplace+'"'))
 const unavailableContext=await scenario({role:'admin',params:{event},result:{upt_current_work_context:unavailable}}).output
 assert.match(unavailableContext,/data-incident-read-retry="context"/)
 assert.match(unavailableContext,/Synthetic recent report/)
 assert.match(unavailableContext,new RegExp('data-fixture-emergency-event="'+event+'"'))
})

test('incident details localize resolved and escalated timelines in all four languages without altering the report',async()=>{
 const entries=[
  ['nl','Opgelost','Erkend','GEËSCALEERD','Betrokken','Actie'],
  ['fr','Résolu','Pris en charge','TRANSMIS','Personnes impliquées','Action effectuée'],
  ['en','Resolved','Acknowledged','ESCALATED','People involved','Action taken'],
  ['de','Gelöst','Bestätigt','ESKALIERT','Beteiligte Personen','Maßnahme'],
 ]
 for(const [locale,resolved,acknowledged,escalated,people,action] of entries){
  const done={...selected,status:'resolved',resolved_at:'2034-01-02T18:43:00Z',acknowledged_at:'2034-01-02T18:41:00Z',
   people_involved:'Fixture people',action_taken:'Fixture action'}
  const pending={...selected,status:'in_progress',escalated_at:'2034-01-02T18:42:00Z'}
  const html=await render(()=>Promise.resolve(reply([done],501)),locale).output
  const unfinished=await render(()=>Promise.resolve(reply([pending],501)),locale).output
  assert.ok(html.includes('>'+resolved+'</span>'),locale)
  assert.ok(html.includes(acknowledged+': '),locale)
  assert.ok(html.includes(people+': Fixture people'),locale)
  assert.ok(html.includes(action+': Fixture action'),locale)
  assert.ok(html.includes('Synthetic older report'),locale)
  assert.ok(unfinished.includes('>'+escalated+'</span>'),locale)
  assert.ok(unfinished.includes('19:42:00'),locale)
 }
})
