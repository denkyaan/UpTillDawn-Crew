import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'
import {renderToStaticMarkup} from 'react-dom/server'

const file=new URL('../components/crew/operational-checklists.tsx',import.meta.url).href
const templatePanel=new URL('../components/crew/checklist-template-panel.tsx',import.meta.url).href
const slot=Symbol.for('upt.checklist.render.fixture')
const state='globalThis[Symbol.for("upt.checklist.render.fixture")]'
const jsx=JSON.stringify(import.meta.resolve('react/jsx-runtime'))
const actions=['applyOperationalChecklistTemplate','addOperationalChecklistItem','closeOperationalChecklist','completeOperationalChecklistItem','createOperationalChecklist',
 'removeOperationalChecklistItem','reopenOperationalChecklist','reopenOperationalChecklistItem']
const stubs={
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+state+'.db',
 '@/lib/actions/uptilldawn':actions.map(name=>'export const '+name+'=()=>{throw Error("unexpected checklist write")}').join(';'),
 './task-create-form':'import {jsx} from '+jsx+';export function ConfirmedWriteForm({children,submitLabel}){return jsx("form",{children:[children,jsx("button",{children:submitLabel})]})}',
 './checklist-template-panel':'import {jsx} from '+jsx+';import {ChecklistTemplatePanel as Actual} from '+JSON.stringify(templatePanel)+';export function ChecklistTemplatePanel(props){return jsx("output",{"data-template-locale":props.locale,"data-template-failed":props.failed,"data-template-count":props.templates.length,children:jsx(Actual,props)})}',
}
const root=new URL('../',import.meta.url)
const hook=registerHooks({
 resolve(id,context,next){
  if((context.parentURL===file||context.parentURL===templatePanel)&&Object.hasOwn(stubs,id))return {url:'data:text/javascript,'+encodeURIComponent(stubs[id]),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL(id.slice(2)+'.ts',root).href,context)
  if(id.startsWith('.')&&!/\.[a-z]+$/i.test(id)&&context.parentURL?.startsWith(root.href)){
   const candidate=new URL(id+'.ts',context.parentURL)
   if(existsSync(candidate))return next(candidate.href,context)
  }
  return next(id,context)
 },
 load(url,context,next){
  if(url!==file&&url!==templatePanel)return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:{
   jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
  }}).outputText}
 },
})
const {OperationalChecklistPanel}=await import(file).finally(()=>hook.deregister())

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,other,event,workplace,list,item,template]=[1,2,3,4,5,6,7].map(id)
const stamp='2030-01-03T19:00:00Z'
const checklist={id:list,event_id:event,workplace_id:workplace,kind:'opening',title:'Fixture opening',status:'open',description:'Fixture operating procedure'}
const done={id:item,checklist_id:list,label:'Fixture inspect opening',required:true,requires_photo:false,completed_at:stamp,completed_by:actor,photo_path:null}
const pending={...done,id:id(8),label:'Fixture inspect stock',completed_at:null,completed_by:null}
const ack=(data,count=data.length)=>({data,count,error:null})
const failed={data:null,count:null,error:{code:'timeout'}}
const standard={operational_checklists:ack([checklist]),
 operational_checklist_templates:ack([{id:template,catalog_workplace_id:null,kind:'opening',title:'Fixture template'}]),
 workplaces:ack([{id:workplace,name:'Fixture Bar',catalog_workplace_id:null}]),events:ack([{id:event,name:'Fixture event'}]),
 checklist_items:ack([done,pending]),
}
async function render({locale='nl',canManage=true,canClose=canManage,overrides={},noScope=false,signed=[]}={}){
 const replies={...standard,...overrides},reads=[],media=[]
 const db={from(table){
  assert.ok(Object.hasOwn(replies,table),table)
  const filters=[]
  let signal
  const q={
   select(...args){filters.push(['select',...args]);return q},
   eq(...args){filters.push(['eq',...args]);return q},
   in(...args){filters.push(['in',...args]);return q},
   order(...args){filters.push(['order',...args]);return q},
   range(...args){filters.push(['range',...args]);return q},
   retry(value){assert.equal(value,false);return q},
   abortSignal(value){signal=value;return q},
   then(resolve,reject){
    assert.ok(signal instanceof AbortSignal,table)
    reads.push({table,filters})
    const response=replies[table]
    return Promise.resolve(typeof response==='function'?response(filters):response).then(resolve,reject)
   },
  }
  return q
 },storage:{from(bucket){assert.equal(bucket,'work-media');return {
  async createSignedUrls(paths,seconds){media.push(paths);assert.equal(seconds,300);return ack(signed)},
 }}}}
 globalThis[slot]={db}
 try {
  const view=await OperationalChecklistPanel({userId:actor,canManage,canClose,locale,
   workplaceOptions:canManage?[{id:workplace,eventId:event,label:'Fixture workplace'}]:[],
   kinds:['opening'],scope:noScope?undefined:{eventId:event,workplaceId:workplace}})
  return {html:renderToStaticMarkup(view),reads,media}
 }finally{delete globalThis[slot]}
}

test('a short item page cannot make a partially read checklist look ready to close',async()=>{
 const {html}=await render({locale:'en',overrides:{checklist_items:ack([done],2)}})
 assert.match(html,/Could not load checklist items/)
 assert.match(html,/href=""[^>]*>Try again</)
 assert.doesNotMatch(html,/CHECKLIST AFRONDEN|100%|Fixture inspect opening/)
})

test('Original manager and staff checklists distinguish acknowledged zeroes from retry in each locale',async()=>{
 for(const [locale,readError,itemError,retry] of [
  ['nl','Checklists konden niet worden geladen.','Checklistpunten konden niet worden geladen.','Opnieuw proberen'],
  ['en','Could not load checklists.','Could not load checklist items.','Try again'],
  ['fr','Impossible de charger les checklists.','Impossible de charger les points de la checklist.','Réessayer'],
  ['de','Checklisten konnten nicht geladen werden.','Checklistenpunkte konnten nicht geladen werden.','Erneut versuchen'],
 ])for(const canManage of [false,true]){
  const opts={locale,canManage}
  const [empty,close,complete]={nl:['Nog geen operationele checklists.','CHECKLIST AFRONDEN','PUNT VOLTOOIEN'],
   en:['No operational checklists yet.','CLOSE CHECKLIST','COMPLETE ITEM'],
   fr:['Aucune checklist opérationnelle pour le moment.','CLÔTURER LA CHECKLIST','TERMINER LE POINT'],
   de:['Noch keine betrieblichen Checklisten.','CHECKLISTE ABSCHLIESSEN','PUNKT ABSCHLIESSEN']}[locale]
  for(const receipt of [failed,{data:[checklist],count:1},ack([null])]){
   const blocked=await render({...opts,overrides:{operational_checklists:receipt}})
   assert.ok(blocked.html.includes(readError))
   assert.ok(blocked.html.includes(retry))
   assert.ok(!blocked.reads.some(query=>query.table==='checklist_items'))
  }
  for(const receipt of [failed,{data:[done],count:1},{data:[done],error:null},ack([done],2),ack([done,done])]){
   const blocked=await render({...opts,overrides:{checklist_items:receipt}})
   assert.ok(blocked.html.includes(itemError))
   assert.ok(blocked.html.includes(retry))
   assert.doesNotMatch(blocked.html,new RegExp('Fixture inspect opening|'+complete+'|'+close))
  }
  const emptyList=await render({...opts,overrides:{operational_checklists:ack([])}})
  assert.ok(emptyList.html.includes(empty))
  assert.doesNotMatch(emptyList.html,/data-operational-checklist-error/)
  assert.ok(!emptyList.reads.some(query=>query.table==='checklist_items'))
  const emptyItems=await render({...opts,overrides:{checklist_items:ack([])}})
  assert.match(emptyItems.html,/0\/0 · 0%/)
  assert.match(emptyItems.html,/Fixture opening/)
  assert.doesNotMatch(emptyItems.html,/data-operational-checklist-error/)
  assert.equal(emptyItems.html.includes(close),canManage)
  if(canManage)assert.match(emptyItems.html,new RegExp('<button disabled=""[^>]*>'+close))
 }
})

test('verified checklist roles preserve scoping, ownership, required evidence and independent template information',async()=>{
 const photoRequirement={...pending,id:id(71),label:'Fixture evidence required',requires_photo:true}
 const secondOwner={...done,id:id(72),completed_by:other,label:'Fixture another owner'}
 const unsupported={...checklist,id:id(73),kind:'closing',title:'Fixture wrong kind'}
 const otherWorkplace={...checklist,id:id(74),workplace_id:id(76),title:'Fixture wrong station'}
 const rules={operational_checklists:ack([checklist,unsupported,otherWorkplace]),checklist_items:ack([done,photoRequirement,secondOwner])}
 for(const [locale,photoLabel,create] of [['nl','Bewijsfoto','Nieuwe checklist'],['en','Evidence photo','New checklist'],
  ['fr','Photo justificative','Nouvelle checklist'],['de','Nachweisfoto','Neue Checkliste']])for(const canManage of [false,true]){
  const panel=await render({locale,canManage,overrides:rules})
  const [complete,remove,reopen,close]={nl:['PUNT VOLTOOIEN','Punt verwijderen','PUNT HEROPENEN','CHECKLIST AFRONDEN'],
   en:['COMPLETE ITEM','Remove item','REOPEN ITEM','CLOSE CHECKLIST'],
   fr:['TERMINER LE POINT','Supprimer le point','ROUVRIR LE POINT','CLÔTURER LA CHECKLIST'],
   de:['PUNKT ABSCHLIESSEN','Punkt entfernen','PUNKT WIEDER ÖFFNEN','CHECKLISTE ABSCHLIESSEN']}[locale]
  assert.match(panel.html,/Fixture operating procedure/)
  assert.match(panel.html,/Fixture event · Fixture Bar/)
  assert.match(panel.html,/2\/3 · 67%/)
  assert.ok(panel.html.includes(complete))
  assert.ok(panel.html.includes(photoLabel))
  assert.equal(panel.html.includes(create),canManage)
  assert.equal(panel.html.includes(remove),canManage)
  assert.equal((panel.html.match(new RegExp(reopen,'g'))||[]).length,canManage?2:1)
  assert.doesNotMatch(panel.html,/Fixture wrong/)
  if(canManage)assert.match(panel.html,new RegExp('<button disabled=""[^>]*>'+close))
  else{
   assert.doesNotMatch(panel.html,new RegExp(close+'|data-template-locale'))
   assert.ok(!panel.reads.some(query=>query.table==='operational_checklist_templates'))
  }
  const listRead=panel.reads.find(query=>query.table==='checklist_items')
  assert.deepEqual(listRead.filters.find(([kind,field])=>kind==='in'&&field==='checklist_id'),['in','checklist_id',[list]])
  assert.deepEqual(listRead.filters[0][2],{count:'exact'})
 }
 const stored={...photoRequirement,completed_at:stamp,completed_by:actor,photo_path:'fixture/example.webp'}
 const confirmed=await render({signed:[{path:stored.photo_path,signedUrl:'/fixture-image'}],overrides:{
  operational_checklist_templates:failed,checklist_items:ack([done,stored]),
 }})
 assert.match(confirmed.html,/data-template-failed="true"/)
 assert.match(confirmed.html,/2\/2 · 100%/)
 assert.match(confirmed.html,/href="\/fixture-image"/)
 assert.match(confirmed.html,/<button class="[^"]+">CHECKLIST AFRONDEN/)
 assert.deepEqual(confirmed.media,[[stored.photo_path]])

 const archived=await render({overrides:{operational_checklists:ack([{...checklist,status:'completed'}]),checklist_items:ack([done])}})
 assert.match(archived.html,/CHECKLIST HEROPENEN/)
 assert.doesNotMatch(archived.html,/CHECKLIST AFRONDEN|PUNT HEROPENEN|PUNT VOLTOOIEN/)
})

test('confirmed checklist pages retain the last required item after the server page boundary',async()=>{
 const rows=Array.from({length:101},(_,index)=>({...done,id:id(200+index),label:'Fixture completed item '+index}))
 rows[100]={...pending,label:'Fixture final required item'}
 const {html,reads}=await render({overrides:{checklist_items:filters=>{
  const [,from,to]=filters.find(([name])=>name==='range')
  return ack(rows.slice(from,to+1),rows.length)
 }}})
 assert.match(html,/Fixture final required item/)
 assert.match(html,/<button disabled=""[^>]*>CHECKLIST AFRONDEN/)
 assert.deepEqual(reads.filter(row=>row.table==='checklist_items').map(row=>row.filters.find(([method])=>method==='range')),[
  ['range',0,99],['range',100,199],
 ])
})

test('workplace metadata outages never make a site-specific checklist template look genuinely absent',async()=>{
 const catalog=id(41),scoped={id:template,catalog_workplace_id:catalog,kind:'opening',title:'Fixture Bar opening template'}
 const global={...scoped,id:id(42),catalog_workplace_id:null,title:'Fixture global template'}
 const translations={
  nl:['De checklisttemplates konden niet worden geladen.','Voor deze werkplek is geen passend template beschikbaar.','Opnieuw proberen'],
  fr:['Impossible de charger les modèles de checklist.','Aucun modèle correspondant n’est disponible pour ce poste.','Réessayer'],
  en:['Could not load checklist templates.','No matching template is available for this workplace.','Try again'],
  de:['Checklistenvorlagen konnten nicht geladen werden.','Für diesen Arbeitsplatz ist keine passende Vorlage verfügbar.','Erneut versuchen'],
 }
 for(const [locale,[unavailable,none,retry]] of Object.entries(translations)){
  for(const workplaces of [failed,ack([]),{data:[{id:workplace,name:'Fixture Bar'}]},ack([{id:workplace,name:'Fixture Bar'}]),
   ()=>Promise.reject(Error('Fixture connection interrupted'))]){
   const {html}=await render({locale,overrides:{workplaces,operational_checklist_templates:ack([scoped,global])}})
   assert.ok(html.includes(unavailable),locale)
   assert.ok(html.includes('>'+retry+'</a>'))
   assert.ok(!html.includes(none))
   assert.match(html,/Fixture opening|Fixture operating procedure/)
   assert.match(html,/Fixture inspect stock/)
   assert.match(html,/Fixture global template/)
   assert.doesNotMatch(html,/Fixture Bar opening template|Fixture connection interrupted/)
  }
  const knownNotMapped=await render({locale,overrides:{operational_checklist_templates:ack([scoped])}})
  assert.ok(knownNotMapped.html.includes(none))
  assert.ok(!knownNotMapped.html.includes(unavailable))
  const recovered=await render({locale,overrides:{
   workplaces:ack([{id:workplace,name:'Fixture Bar',catalog_workplace_id:catalog}]),
   operational_checklist_templates:ack([scoped,global]),
  }})
  assert.match(recovered.html,/Fixture Bar opening template/)
  assert.match(recovered.html,/Fixture global template/)
  assert.ok(!recovered.html.includes(unavailable))
  const eventLabelUnavailable=await render({locale,overrides:{events:()=>Promise.reject(Error('Fixture unavailable labels'))}})
  assert.match(eventLabelUnavailable.html,/Fixture inspect stock/)
  assert.doesNotMatch(eventLabelUnavailable.html,/Fixture unavailable labels/)
 }
})

test('a slow optional workplace catalogue cannot hold checklist work past its retry window',async t=>{
 const started=Promise.withResolvers(),transport=Promise.withResolvers()
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const catalog=id(43)
  const rendering=render({locale:'en',overrides:{
   workplaces:()=>{started.resolve();return transport.promise},
   operational_checklist_templates:ack([{id:template,catalog_workplace_id:catalog,kind:'opening',title:'Fixture mapped checklist'}]),
  }})
  await started.promise
  await new Promise(setImmediate)
  t.mock.timers.tick(3500)
  const view=await rendering
  assert.match(view.html,/Could not load checklist templates/)
  assert.match(view.html,/Fixture inspect stock/)
  assert.doesNotMatch(view.html,/Fixture mapped checklist/)
  transport.resolve(ack([{id:workplace,name:'Fixture Bar',catalog_workplace_id:catalog}]))
  await new Promise(setImmediate)
  assert.doesNotMatch(view.html,/Fixture mapped checklist/)
 }finally{
  transport.resolve(ack([]))
  t.mock.timers.reset()
 }
})

test('Original checklist and template registers distinguish short or missing counts from confirmed empty and recover on the same page',async()=>{
 for(const [locale,readError,templateError] of [
  ['nl','Checklists konden niet worden geladen.','De checklisttemplates konden niet worden geladen.'],
  ['fr','Impossible de charger les checklists.','Impossible de charger les modèles de checklist.'],
  ['en','Could not load checklists.','Could not load checklist templates.'],
  ['de','Checklisten konnten nicht geladen werden.','Checklistenvorlagen konnten nicht geladen werden.'],
 ]){
  for(const canManage of [false,true])for(const receipt of [ack([],1),ack([checklist],2),{data:[],error:null}]){
   const blocked=await render({locale,canManage,overrides:{operational_checklists:receipt}})
   assert.ok(blocked.html.includes(readError),locale)
   assert.match(blocked.html,/href=""/)
   assert.doesNotMatch(blocked.html,/Nog geen operationele checklists|Fixture opening/)
   assert.ok(!blocked.reads.some(query=>query.table==='checklist_items'))
  }
  for(const receipt of [ack([],1),{data:[],error:null}]){
   const partial=await render({locale,overrides:{operational_checklist_templates:receipt}})
   assert.ok(partial.html.includes(templateError),locale)
   assert.match(partial.html,/href=""/)
   assert.match(partial.html,/Fixture opening.*Fixture inspect stock/)
  }
  const recovered=await render({locale})
  assert.match(recovered.html,/Fixture template.*Fixture inspect stock/)
  assert.ok(!recovered.html.includes(templateError),locale)
 }
 const items=Array.from({length:501},(_,n)=>({...checklist,id:id(1000+n),title:'Fixture checklist '+n}))
 const distant={...standard.operational_checklist_templates.data[0],id:id(3000),title:'Fixture late template'}
 const templates=Array.from({length:500},(_,n)=>({...distant,id:id(3500+n),title:'Fixture template '+n})).concat(distant)
 const paged=rows=>filters=>{
  const [,start,end]=filters.find(([method])=>method==='range')??['range',0,499]
  return ack(rows.slice(start,end+1),rows.length)
 }
 const found=await render({overrides:{operational_checklists:paged(items),operational_checklist_templates:paged(templates),checklist_items:ack([])}})
 assert.match(found.html,/Fixture checklist 500/)
 assert.match(found.html,/Fixture late template/)
 for(const table of ['operational_checklists','operational_checklist_templates']){
  const reads=found.reads.filter(r=>r.table===table)
  assert.deepEqual(reads.map(r=>r.filters.find(([kind])=>kind==='range')),[['range',0,499],['range',500,999]])
  assert.ok(reads.every(r=>r.filters.some(([kind,column])=>kind==='order'&&column==='id')))
 }
})

test('operational checklist success and empty views display checked-in crew controls in their selected language',async()=>{
 const copies={
  nl:['Operationele checklists','Nog geen operationele checklists.','PUNT VOLTOOIEN','CHECKLIST AFRONDEN','Nieuw checklistpunt','AFGEROND'],
  en:['Operational checklists','No operational checklists yet.','COMPLETE ITEM','CLOSE CHECKLIST','New checklist item','COMPLETED'],
  fr:['Checklists opérationnelles','Aucune checklist opérationnelle pour le moment.','TERMINER LE POINT','CLÔTURER LA CHECKLIST','Nouveau point de checklist','TERMINÉE'],
  de:['Betriebliche Checklisten','Noch keine betrieblichen Checklisten.','PUNKT ABSCHLIESSEN','CHECKLISTE ABSCHLIESSEN','Neuer Checklistenpunkt','ABGESCHLOSSEN'],
 }
 for(const [locale,[heading,empty,complete,close,label,completed]] of Object.entries(copies)){
  const manager=await render({locale})
  for(const copy of [heading,complete,close])assert.ok(manager.html.includes(copy),locale+': '+copy)
  assert.ok(manager.html.includes('aria-label="'+label+'"'),locale+' accessible item name')
  const crew=await render({locale,canManage:false,canClose:false})
  for(const copy of [heading,complete,'Fixture inspect stock'])assert.ok(crew.html.includes(copy),locale+': '+copy)
  assert.ok(!crew.html.includes(close),locale+' closing is not shown to crew')
  const emptyList=await render({locale,canManage:false,overrides:{operational_checklists:ack([])}})
  assert.ok(emptyList.html.includes(empty),locale+' confirmed empty list')
  const finished=await render({locale,overrides:{operational_checklists:ack([{...checklist,status:'completed',completed_at:stamp}]),checklist_items:ack([done])}})
  assert.ok(finished.html.includes(completed),locale+' completed state')
  assert.ok(!finished.html.includes(complete),locale+' finished list cannot complete a point')
 }
})
