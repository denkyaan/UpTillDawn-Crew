import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'
import {renderToStaticMarkup} from 'react-dom/server'

const file=new URL('../components/crew/operational-checklists.tsx',import.meta.url).href
const slot=Symbol.for('upt.checklist.render.fixture')
const state='globalThis[Symbol.for("upt.checklist.render.fixture")]'
const jsx=JSON.stringify(import.meta.resolve('react/jsx-runtime'))
const actions=['addOperationalChecklistItem','closeOperationalChecklist','completeOperationalChecklistItem','createOperationalChecklist',
 'removeOperationalChecklistItem','reopenOperationalChecklist','reopenOperationalChecklistItem']
const stubs={
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+state+'.db',
 '@/lib/actions/uptilldawn':actions.map(name=>'export const '+name+'=()=>{throw Error("unexpected checklist write")}').join(';'),
 './task-create-form':'import {jsx} from '+jsx+';export function ConfirmedWriteForm({children,submitLabel}){return jsx("form",{children:[children,jsx("button",{children:submitLabel})]})}',
 './checklist-template-panel':'import {jsx} from '+jsx+';export function ChecklistTemplatePanel({templates,failed,locale}){return jsx("output",{"data-template-locale":locale,"data-template-failed":failed,"data-template-count":templates.length})}',
}
const root=new URL('../',import.meta.url)
const hook=registerHooks({
 resolve(id,context,next){
  if(context.parentURL===file&&Object.hasOwn(stubs,id))return {url:'data:text/javascript,'+encodeURIComponent(stubs[id]),shortCircuit:true}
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
async function render({locale='en',canManage=true,canClose=canManage,overrides={},noScope=false,signed=[]}={}){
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
 const {html}=await render({overrides:{checklist_items:ack([done],2)}})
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
   assert.doesNotMatch(blocked.html,/Fixture inspect opening|PUNT VOLTOOIEN|CHECKLIST AFRONDEN/)
  }
  const emptyList=await render({...opts,overrides:{operational_checklists:ack([])}})
  assert.match(emptyList.html,/Nog geen operationele checklists/)
  assert.doesNotMatch(emptyList.html,/data-operational-checklist-error/)
  assert.ok(!emptyList.reads.some(query=>query.table==='checklist_items'))
  const emptyItems=await render({...opts,overrides:{checklist_items:ack([])}})
  assert.match(emptyItems.html,/0\/0 · 0%/)
  assert.match(emptyItems.html,/Fixture opening/)
  assert.doesNotMatch(emptyItems.html,/data-operational-checklist-error/)
  assert.equal(emptyItems.html.includes('CHECKLIST AFRONDEN'),canManage)
  if(canManage)assert.match(emptyItems.html,/<button disabled=""[^>]*>CHECKLIST AFRONDEN/)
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
  assert.match(panel.html,/Fixture operating procedure/)
  assert.match(panel.html,/Fixture event · Fixture Bar/)
  assert.match(panel.html,/2\/3 · 67%/)
  assert.match(panel.html,/PUNT VOLTOOIEN/)
  assert.ok(panel.html.includes(photoLabel))
  assert.equal(panel.html.includes(create),canManage)
  assert.equal(panel.html.includes('Punt verwijderen'),canManage)
  assert.equal((panel.html.match(/PUNT HEROPENEN/g)||[]).length,canManage?2:1)
  assert.doesNotMatch(panel.html,/Fixture wrong/)
  if(canManage)assert.match(panel.html,/<button disabled=""[^>]*>CHECKLIST AFRONDEN/)
  else{
   assert.doesNotMatch(panel.html,/CHECKLIST AFRONDEN|data-template-locale/)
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
