import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'
import {renderToStaticMarkup} from 'react-dom/server'

const file=new URL('../app/(app)/briefings/page.tsx',import.meta.url)
const state='globalThis[Symbol.for("upt.original.briefing-list.fixture")]'
const slot=Symbol.for('upt.original.briefing-list.fixture')
const inert=names=>names.map(name=>'export const '+name+'=()=>null').join(';')
const mocks={
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+state+'.db',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>'+state+'.user',
 '@/lib/server-locale':'export const requestUiLocale=async()=>'+state+'.locale',
 '@/lib/crew/signed-work-media':'export const signedWorkMediaWithExpiry=async()=>({urls:new Map(),expiresAt:0})',
 '@/lib/actions/uptilldawn':inert(['acknowledgeBriefing','acknowledgeInstruction','createBriefing','createPersonalInstruction','updateBriefing','updatePersonalInstruction']),
 '@/components/auth/staff-availability':'export const StaffAvailability=({children,available})=>available?children:null;export const StaffUnavailableMessage=({children,available})=>available?null:children',
 '@/components/auth/manager-only':'export const ManagerOnly=({children})=>children',
 '@/components/crew/crew-confirmation-form':'export const CrewConfirmationForm=({children})=>children',
 ...Object.fromEntries(['briefing-analysis-fields','briefing-attachment-card','briefing-media-input','assignment-scope-fields','role-guide-briefing'].map(path=>[
  '@/components/crew/'+path,inert([path.split('-').map(part=>part.charAt(0).toUpperCase()+part.slice(1)).join('')]),
 ])),
 '@/components/crew/operational-checklists':inert(['OperationalChecklistPanel']),
 '@/components/admin/platform-ai-assistant':inert(['PlatformAiAssistant']),
}
const loader=registerHooks({
 resolve(id,context,next){
  if(context.parentURL!==file.href)return next(id,context)
  if(Object.hasOwn(mocks,id))return {url:'data:text/javascript,'+encodeURIComponent(mocks[id]),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
  return next(id,context)
 },
 load(url,context,next){
  if(url!==file.href)return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{
   target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,inlineSourceMap:true,inlineSources:true,
  }}).outputText}
 },
})
const {default:Page}=await import(file.href).finally(()=>loader.deregister())
const event='96000000-0000-4000-8000-000000000001',actor='96000000-0000-4000-8000-000000000002',general='96000000-0000-4000-8000-000000000003',personal='96000000-0000-4000-8000-000000000004'
const ok=data=>({data,error:null})
const base={event_id:event,workplace_id:null,version:2}
const documents={briefings:ok([{...base,id:general,title:'Fixture general briefing',body:'General instructions'}]),
 personal_instructions:ok([{...base,id:personal,user_id:actor,title:'Fixture personal instruction',body:'Personal instructions'}])}
async function render(overrides={},locale='en'){
 const reads=[]
 const tables={events:ok([{id:event}]),event_members:ok([{event_id:event}]),briefings:ok([]),personal_instructions:ok([]),
  briefing_acknowledgements:ok([]),personal_instruction_acknowledgements:ok([]),shifts:ok([]),workplaces:ok([]),work_attachments:ok([]),...overrides}
 const db={from(table){
  assert.ok(Object.hasOwn(tables,table),table)
  const filters=[]
  const q={select(){return q},order(){return q},neq(){return q},
   eq(...filter){filters.push(filter);return q},lte(){return q},gte(){return q},in(...filter){filters.push(filter);return q},
   retry(value){assert.equal(value,false);return q},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
   then(resolve,reject){reads.push([table,filters]);return Promise.resolve(tables[table]).then(resolve,reject)},
  }
  return q
 }}
 globalThis[slot]={locale,user:{id:actor,role:'staff'},db}
 try{return {html:renderToStaticMarkup(await Page({searchParams:Promise.resolve({event})})),reads}}
 finally{delete globalThis[slot]}
}

test('Original briefing list distinguishes known empty from temporary failure and keeps the available sibling instruction',async()=>{
 const failure={data:null,error:{code:'timeout',message:'private fixture'}}
 for(const row of [
  {name:'personal instructions unavailable',reads:{personal_instructions:failure}},
  {name:'general instructions unavailable',reads:{briefings:failure}},
  {name:'membership cannot be determined',reads:{event_members:failure}},
  {name:'active event cannot be determined',reads:{events:failure}},
  {name:'partial response without acknowledgement',reads:{personal_instructions:{data:[]}}},
  {name:'complete empty reads',reads:{},empty:true},
  {name:'retain known general instructions',reads:{...documents,personal_instructions:failure},visible:'Fixture general briefing'},
  {name:'retain known personal instructions',reads:{...documents,briefings:failure},visible:'Fixture personal instruction'},
 ]){
  const {html,reads}=await render(row.reads)
  assert.equal(html.includes('Nog geen instructies voor jouw evenement.'),Boolean(row.empty),row.name)
  assert.equal(html.includes('data-briefing-list-unavailable="true"'),!row.empty,row.name)
  if(!row.empty)assert.match(html,/href=""[^>]*>Try again</,row.name)
  if(row.visible){
   assert.ok(html.includes(row.visible),row.name)
   assert.equal(reads.filter(([table])=>table==='work_attachments').length,1,row.name)
  }else assert.equal(reads.filter(([table])=>table==='work_attachments').length,0,row.name)
  assert.doesNotMatch(html,/private fixture/,row.name)
 }
 const fixed=await render(documents)
 assert.match(fixed.html,/Fixture general briefing/)
 assert.match(fixed.html,/Fixture personal instruction/)
 assert.doesNotMatch(fixed.html,/data-briefing-list-unavailable/)
})

test('Original briefing recovery stays in the same workspace across four languages',async()=>{
 for(const [locale,copy,retry] of [
  ['nl','Instructies konden niet volledig worden geladen.','Opnieuw proberen'],
  ['en','Not all instructions could be loaded.','Try again'],
  ['fr','Toutes les instructions n’ont pas pu être chargées.','Réessayer'],
  ['de','Nicht alle Anweisungen konnten geladen werden.','Erneut versuchen'],
 ]){
  const unavailable=await render({...documents,personal_instructions:{data:null,error:{code:'timeout'}}},locale)
  assert.ok(unavailable.html.includes(copy),locale)
  assert.ok(unavailable.html.includes('href=""'),locale)
  assert.ok(unavailable.html.includes(retry),locale)
  assert.match(unavailable.html,/Fixture general briefing/)
  assert.doesNotMatch(unavailable.html,/Fixture personal instruction/)
  const fresh=await render(documents,locale)
  assert.match(fresh.html,/Fixture personal instruction/)
  assert.doesNotMatch(fresh.html,/data-briefing-list-unavailable/)
 }
})
