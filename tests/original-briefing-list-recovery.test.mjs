import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'
import {renderToStaticMarkup} from 'react-dom/server'

const file=new URL('../app/(app)/briefings/page.tsx',import.meta.url)
const attachmentCard=new URL('../components/crew/briefing-attachment-card.tsx',import.meta.url)
const state='globalThis[Symbol.for("upt.original.briefing-list.fixture")]'
const slot=Symbol.for('upt.original.briefing-list.fixture')
const inert=names=>names.map(name=>'export const '+name+'=()=>null').join(';')
const mocks={
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+state+'.db',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>'+state+'.user',
 '@/lib/server-locale':'export const requestUiLocale=async()=>'+state+'.locale',
 '@/lib/actions/uptilldawn':inert(['acknowledgeBriefing','acknowledgeInstruction','createBriefing','createPersonalInstruction','updateBriefing','updatePersonalInstruction']),
 '@/components/auth/staff-availability':'const staff=()=>!{"admin":true,"responsible_lead":true}['+state+'.user?.role];export const StaffAvailability=({children,available})=>staff()&&!available?null:children;export const StaffUnavailableMessage=({children,available})=>staff()&&!available?children:null',
 '@/components/auth/manager-only':'export const ManagerOnly=({children})=>children',
 '@/components/crew/crew-confirmation-form':'export const CrewConfirmationForm=({children})=>children',
 ...Object.fromEntries(['briefing-analysis-fields','briefing-media-input','assignment-scope-fields','role-guide-briefing'].map(path=>[
  '@/components/crew/'+path,inert([path.split('-').map(part=>part.charAt(0).toUpperCase()+part.slice(1)).join('')]),
 ])),
 '@/components/crew/assignment-scope-fields':'import {jsx} from '+JSON.stringify(import.meta.resolve('react/jsx-runtime'))+';export const AssignmentScopeFields=({defaultEventId,events})=>jsx("output",{"data-fixture-default-event":defaultEventId,"data-fixture-event-options":events.length})',
 '@/components/crew/operational-checklists':inert(['OperationalChecklistPanel']),
 '@/components/admin/platform-ai-assistant':inert(['PlatformAiAssistant']),
}
const loader=registerHooks({
 resolve(id,context,next){
  if(context.parentURL===attachmentCard.href&&id==='@/lib/supabase/crew-client')
   return {url:'data:text/javascript,'+encodeURIComponent('export const createClient=()=>{throw Error("Server fixture must not start a client request")}'),shortCircuit:true}
  if(context.parentURL!==file.href&&context.parentURL!==attachmentCard.href)return next(id,context)
  if(id==='@/components/crew/briefing-attachment-card')return next(attachmentCard.href,context)
  if(Object.hasOwn(mocks,id))return {url:'data:text/javascript,'+encodeURIComponent(mocks[id]),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
  return next(id,context)
 },
 load(url,context,next){
  if(url!==file.href&&url!==attachmentCard.href)return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:{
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
async function render(overrides={},locale='en',options={}){
 const reads=[],signedPaths=[]
 const tables={events:ok([{id:event}]),event_members:ok([{event_id:event}]),briefings:ok([]),personal_instructions:ok([]),
  briefing_acknowledgements:ok([]),personal_instruction_acknowledgements:ok([]),shifts:ok([]),workplaces:ok([]),work_attachments:ok([]),
  responsible_assignments:ok([]),upt_visible_operational_profiles:ok([]),upt_responsible_event_members:ok([]),...overrides}
 const db={from(table){
  assert.ok(Object.hasOwn(tables,table),table)
  const filters=[],exclusions=[]
  let selection='*',signal,retried
  const q={select(value){selection=value;return q},order(){return q},neq(...filter){exclusions.push(filter);return q},
   eq(...filter){filters.push(filter);return q},lte(...filter){filters.push(filter);return q},gte(){return q},in(...filter){filters.push(filter);return q},
   retry(value){assert.equal(value,false);retried=value;return q},abortSignal(value){assert.ok(value instanceof AbortSignal);signal=value;return q},
   then(resolve,reject){reads.push([table,filters]);const input=tables[table];return Promise.resolve(typeof input==='function'?input(selection,filters,{signal,retried,exclusions}):input).then(resolve,reject)},
  }
  return q
 },rpc(name){return this.from(name)},storage:{from(bucket){assert.equal(bucket,'work-media');return {async createSignedUrls(paths,seconds){
  signedPaths.push(...paths)
  assert.equal(seconds,300)
  return options.sign?await options.sign(paths):ok([])
 }}}}}
 globalThis[slot]={locale,user:options.user===null?null:{id:actor,role:options.role??'staff'},db}
 try{const markup=await Page({searchParams:Promise.resolve(options.params??{event})});return {html:renderToStaticMarkup(markup),reads,signedPaths}}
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

const workplace='96000000-0000-4000-8000-000000000005'
const otherWorkplace='96000000-0000-4000-8000-000000000006'
const crew='96000000-0000-4000-8000-000000000007'
const managerTables={
 ...documents,
 events:ok([{id:event,name:'Fixture event',timezone:'Europe/Brussels',start_at:'2026-03-20T19:00:00Z',end_at:'2026-03-20T23:00:00Z'}]),
 workplaces:ok([{id:workplace,event_id:event,name:'Front bar'},{id:otherWorkplace,event_id:event,name:'Back bar'}]),
 event_members:ok([{event_id:event,user_id:actor},{event_id:event,user_id:crew}]),
 responsible_assignments:ok([{event_id:event,workplace_id:workplace}]),
 upt_responsible_event_members:ok([{id:crew,full_name:'Crew 1'},{id:actor,full_name:'Crew 2'}]),
 upt_visible_operational_profiles:ok([{id:crew,full_name:'Crew 1'}]),
 shifts:ok([{event_id:event,workplace_id:workplace,user_id:actor}]),
}
test('Original manager only opens briefing controls after its selected event and staff directory are confirmed',async()=>{
 for(const [role,table] of [['admin','upt_visible_operational_profiles'],['responsible_lead','upt_responsible_event_members'],
  ['responsible_lead','responsible_assignments'],['admin','workplaces']]){
  for(const odd of [{data:[]},{data:null,error:null},{data:[],error:{code:'timeout'}}]){
   const blocked=await render({...managerTables,[table]:odd},'en',{role,params:{event,workplace}})
   if(['workplaces','responsible_assignments'].includes(table)){
    assert.match(blocked.html,/data-briefing-scope-unavailable/)
    assert.doesNotMatch(blocked.html,/data-briefing-checklists=/)
   }else{
    assert.match(blocked.html,/data-briefing-manager-scope-unavailable/)
    assert.match(blocked.html,/data-briefing-checklists=/)
    assert.match(blocked.html,/The staff list could not be verified/)
   }
   assert.match(blocked.html,/could not be verified/)
   assert.match(blocked.html,/href=""[^>]*>Try again</)
   assert.doesNotMatch(blocked.html,/data-briefing-create=/)
  }
  const recovered=await render(managerTables,'en',{role,params:{event,workplace}})
  assert.doesNotMatch(recovered.html,/data-briefing-scope-unavailable/)
  assert.match(recovered.html,/data-briefing-create="true"/)
  assert.match(recovered.html,/data-briefing-checklists="true"/)
  for(const source of ['briefings','personal_instructions','workplaces']){
   const query=recovered.reads.find(([name])=>name===source)
   assert.ok(query[1].some(([,id])=>id===workplace),role+': '+source)
  }
 }
 const missing=await render({...managerTables,workplaces:ok([])},'en',{role:'admin',params:{event,workplace}})
 assert.match(missing.html,/No other event has been opened/)
 assert.match(missing.html,/href="\?"[^>]*>View all briefings</)
 const unscoped=await render({...managerTables,upt_visible_operational_profiles:{data:[]}},'en',{role:'admin',params:{}})
 assert.match(unscoped.html,/data-briefing-manager-scope-unavailable/)
 assert.match(unscoped.html,/Fixture general briefing/)
 assert.doesNotMatch(unscoped.html,/data-briefing-create=/)
 assert.equal((await render({},'en',{user:null})).html,'')
})

test('Original briefing attachment outage is localized and does not erase the instructions or confirmed sibling media',async()=>{
 const actual={id:'fixture-image',storage_path:'fixture/briefing.png',mime_type:'image/png',briefing_id:general}
 const unrelated={...actual,id:'irrelevant-image',briefing_id:personal,storage_path:'fixture/do-not-show.png'}
 for(const failure of [{data:[]},{data:null,error:null},{data:{},error:null}]){
  const overview=await render({...documents,work_attachments:(_columns,filters)=>
   filters.some(([key])=>key==='briefing_id')?ok([actual,unrelated]):failure})
  assert.match(overview.html,/data-briefing-attachment-list-unavailable/)
  assert.match(overview.html,/Fixture general briefing/)
  assert.match(overview.html,/Fixture personal instruction/)
  assert.equal(overview.reads.filter(([table])=>table==='work_attachments').length,2)
  assert.deepEqual(overview.signedPaths,[actual.storage_path])
 }
 const fixed=await render({...documents,work_attachments:(_columns,filters)=>
  filters.some(([key])=>key==='briefing_id')?ok([actual,unrelated]):ok([]),
  briefing_acknowledgements:ok([{briefing_id:general,version:2}]),
  personal_instruction_acknowledgements:ok([{instruction_id:personal,version:2}]),
 })
 assert.doesNotMatch(fixed.html,/data-briefing-attachment-list-unavailable/)
 assert.match(fixed.html,/<p>INSTRUCTIE GELEZEN<\/p>/)
 assert.match(fixed.html,/<p>Gelezen<\/p>/)
})

test('Original briefing does not ask crew to confirm again until the previous acknowledgement can be checked',async()=>{
 const savedGeneral=ok([{briefing_id:general,version:2}])
 const savedPersonal=ok([{instruction_id:personal,version:2}])
 for(const [locale,copy,retry] of [
  ['nl','De leesbevestiging kon niet worden gecontroleerd.','Opnieuw proberen'],
  ['en','The read confirmation could not be verified.','Try again'],
  ['fr','Impossible de vérifier la confirmation de lecture.','Réessayer'],
  ['de','Die Lesebestätigung konnte nicht geprüft werden.','Erneut versuchen'],
 ])for(const [table,otherRead,currentRead] of [
  ['briefing_acknowledgements',{'personal_instruction_acknowledgements':savedPersonal},savedGeneral],
  ['personal_instruction_acknowledgements',{'briefing_acknowledgements':savedGeneral},savedPersonal],
 ])for(const failure of [
  {data:null,error:{code:'timeout',message:'private detail'}},{data:[]},{data:null,error:null},{data:{},error:null},ok([null]),ok([{version:2}]),
 ]){
  const unknown=await render({...documents,...otherRead,[table]:failure},locale)
  assert.match(unknown.html,/Fixture general briefing/)
  assert.match(unknown.html,/Fixture personal instruction/)
  assert.match(unknown.html,/data-briefing-acknowledgement-unavailable/)
  assert.ok(unknown.html.includes(copy),locale)
  assert.ok(unknown.html.includes(retry),locale)
  assert.match(unknown.html,/href=""/)
  assert.doesNotMatch(unknown.html,/<button[^>]*>(INSTRUCTIE GELEZEN|Gelezen bevestigen)<\/button>/)
  assert.match(unknown.html,table==='briefing_acknowledgements'?/<p>Gelezen<\/p>/:/<p>INSTRUCTIE GELEZEN<\/p>/)
  assert.doesNotMatch(unknown.html,/private detail/)
  const fresh=await render({...documents,...otherRead,[table]:currentRead},locale)
  assert.doesNotMatch(fresh.html,/data-briefing-acknowledgement-unavailable/)
  assert.match(fresh.html,/<p>Gelezen<\/p>/)
  assert.match(fresh.html,/<p>INSTRUCTIE GELEZEN<\/p>/)
 }
 const previousVersion=await render({...documents,
  briefing_acknowledgements:ok([{briefing_id:general,version:1}]),personal_instruction_acknowledgements:ok([]),
 })
 assert.doesNotMatch(previousVersion.html,/data-briefing-acknowledgement-unavailable/)
 assert.match(previousVersion.html,/<button[^>]*>INSTRUCTIE GELEZEN<\/button>/)
 assert.match(previousVersion.html,/<button[^>]*>Gelezen bevestigen<\/button>/)
})

test('Original briefing retains the available instruction when any individual read rejects and refreshes the same URL',async()=>{
 for(const [role,table,notice] of [
  ['staff','briefings','data-briefing-list-unavailable'],
  ['staff','personal_instructions','data-briefing-list-unavailable'],
  ['staff','event_members','data-briefing-list-unavailable'],
  ['staff','briefing_acknowledgements','data-briefing-acknowledgement-unavailable'],
  ['admin','upt_visible_operational_profiles','data-briefing-manager-scope-unavailable'],
  ['responsible_lead','upt_responsible_event_members','data-briefing-manager-scope-unavailable'],
  ['responsible_lead','responsible_assignments','data-briefing-scope-unavailable'],
 ]){
  const originals=role==='staff'?documents:managerTables
  const unavailable=await render({...originals,[table]:()=>Promise.reject(Error('Fixture connection interrupted'))},'en',{role})
  assert.ok(unavailable.html.includes(notice),table)
  assert.match(unavailable.html,/href=""[^>]*>Try again</)
  assert.doesNotMatch(unavailable.html,/Fixture connection interrupted/)
  if(table==='briefings')assert.match(unavailable.html,/Fixture personal instruction/)
  if(table==='personal_instructions')assert.match(unavailable.html,/Fixture general briefing/)
  const fresh=await render(originals,'en',{role})
  assert.ok(!fresh.html.includes(notice),table)
  assert.match(fresh.html,/Fixture general briefing/)
 }
})

test('Original briefing stops waiting after one stalled read and never renders the late receipt into the previous page',async t=>{
 const started=Promise.withResolvers(),pending=Promise.withResolvers()
 t.mock.timers.enable({apis:['setTimeout']})
 const result=render({...documents,briefings:(_selection,_filters,transport)=>{
  started.resolve(transport)
  return pending.promise
 }})
 try{
  const {signal,retried}=await started.promise
  assert.equal(retried,false)
  assert.equal(signal.aborted,false)
  await new Promise(setImmediate)
  t.mock.timers.tick(3500)
  const view=await result
  assert.equal(signal.aborted,true)
  assert.match(view.html,/data-briefing-list-unavailable/)
  assert.match(view.html,/Fixture personal instruction/)
  assert.doesNotMatch(view.html,/Fixture general briefing/)
  pending.resolve(documents.briefings)
  await new Promise(setImmediate)
  assert.equal(view.reads.filter(([table])=>table==='briefings').length,1)
  assert.doesNotMatch(view.html,/Fixture general briefing/)
 }finally{
  pending.resolve(documents.briefings)
  await result.catch(()=>{})
  t.mock.timers.reset()
 }
 const fresh=await render(documents)
 assert.match(fresh.html,/Fixture general briefing/)
})

test('Original briefing preselects only confirmed current events without blocking manual event choice',async t=>{
 const other='96000000-0000-4000-8000-000000000008'
 const planned='96000000-0000-4000-8000-000000000009'
 const eventChoices=ok([{id:event,name:'Evening A'},{id:other,name:'Evening B'}])
 const check=async (locale,shiftResponse,liveResponse,expected,params={})=>{
  const result=await render({...managerTables,
   events:(columns,filters)=>columns!=='id'?eventChoices:filters.some(([key])=>key==='start_at')?liveResponse:ok([{id:event},{id:other}]),
   shifts:columns=>columns==='event_id'?shiftResponse:ok([]),
  },locale,{role:'admin',params})
  assert.match(result.html,/data-briefing-create="true"/)
  const defaults=Array.from(result.html.matchAll(/data-fixture-default-event="([^"]*)"/g),match=>match[1])
  assert.deepEqual(defaults,[expected,expected])
  assert.doesNotMatch(result.html,/private diagnostic/)
 }
 for(const locale of ['nl','fr','en','de'])await t.test(locale,async()=>{
  for(const partial of [
   {data:[{event_id:other}]},
   {data:[{event_id:other}],error:{message:'private diagnostic'}},
   ok(null),ok({event_id:other}),ok([null]),ok([{event_id:''}]),
  ])await check(locale,partial,ok([{id:event}]),'')
  for(const partial of [
   {data:[{id:event}]},
   {data:[{id:event}],error:{message:'private diagnostic'}},
   ok(null),ok({id:event}),ok([null]),ok([{id:''}]),
  ])await check(locale,ok([]),partial,'')
  await check(locale,ok([{event_id:other}]),ok([{id:event}]),other)
  await check(locale,ok([{event_id:planned}]),ok([{id:event}]),event)
  await check(locale,ok([]),ok([{id:planned},{id:event}]),event)
  await check(locale,ok([]),ok([]),'')
  await check(locale,ok({event_id:other}),ok({id:event}),event,{event})
 })
})

test('Original briefing keeps text and signed sibling media visible while a conflicting attachment has its own localized retry',async t=>{
 const photo='fixture/photo.png',doc='fixture/manual.pdf',video='fixture/team.mp4'
 const actions={
  ...documents,
  work_attachments:(_columns,filters)=>filters.some(([key])=>key==='briefing_id')?ok([
   {id:'photo',storage_path:photo,mime_type:'image/png',briefing_id:general},
   {id:'video',storage_path:video,mime_type:'video/mp4',briefing_id:general},
  ]):ok([{id:'document',storage_path:doc,mime_type:'application/pdf',personal_instruction_id:personal}]),
 }
 const photoA='https://fixture.invalid/ambiguous-a',photoB='https://fixture.invalid/ambiguous-b',photoRecovered='https://fixture.invalid/recovered-image'
 const docLink='https://fixture.invalid/confirmed-document',videoLink='https://fixture.invalid/confirmed-video'
 const known=[{path:doc,signedUrl:docLink},{path:video,signedUrl:videoLink}]
 for(const [locale,copy,retry] of [
  ['nl','Bijlage niet beschikbaar.','Bijlage opnieuw laden'],
  ['fr','Pièce jointe indisponible.','Recharger la pièce jointe'],
  ['en','Attachment unavailable.','Reload attachment'],
  ['de','Anhang nicht verfügbar.','Anhang neu laden'],
 ])await t.test(locale,async()=>{
  const uncertain=await render(actions,locale,{sign:async()=>ok([{path:photo,signedUrl:photoA},...known,{path:photo,signedUrl:photoB}])})
  assert.deepEqual(new Set(uncertain.signedPaths),new Set([photo,doc,video]))
  assert.match(uncertain.html,/Fixture general briefing/)
  assert.match(uncertain.html,/Fixture personal instruction/)
  assert.ok(uncertain.html.includes(copy),locale)
  assert.ok(uncertain.html.includes(retry),locale)
  assert.match(uncertain.html,/href="https:\/\/fixture.invalid\/confirmed-document"/)
  assert.match(uncertain.html,/<video[^>]+src="https:\/\/fixture.invalid\/confirmed-video"/)
  assert.doesNotMatch(uncertain.html,/ambiguous-[ab]/)
  const fresh=await render(actions,locale,{sign:async()=>ok([{path:photo,signedUrl:photoRecovered},...known])})
  assert.match(fresh.html,/<img[^>]+src="https:\/\/fixture.invalid\/recovered-image"/)
  assert.ok(!fresh.html.includes(retry))
 })
})

test('Original briefing malformed list entries use the existing retry and cannot erase a healthy sibling',async()=>{
 for(const [table,list,healthy,unknown] of [
  ['briefings',[null],'Fixture personal instruction','Fixture general briefing'],
  ['briefings',[{...documents.briefings.data[0],version:null}],'Fixture personal instruction','Fixture general briefing'],
  ['briefings',[{...documents.briefings.data[0],body:{unavailable:true}}],'Fixture personal instruction','Fixture general briefing'],
  ['personal_instructions',[[]],'Fixture general briefing','Fixture personal instruction'],
  ['personal_instructions',[{...documents.personal_instructions.data[0],user_id:null}],'Fixture general briefing','Fixture personal instruction'],
  ['personal_instructions',[{...documents.personal_instructions.data[0],title:null}],'Fixture general briefing','Fixture personal instruction'],
 ]){
  const result=await render({...documents,[table]:ok(list)},'en')
  assert.match(result.html,/data-briefing-list-unavailable="true"/,table)
  assert.ok(result.html.includes(healthy),table)
  assert.ok(!result.html.includes(unknown),table)
  assert.equal(result.reads.filter(([name])=>name==='work_attachments').length,1,table)
 }
 for(const [table,rows] of [['events',[null]],['event_members',[{event_id:''}]]]){
  const result=await render({...documents,[table]:ok(rows)},'en')
  assert.match(result.html,/data-briefing-list-unavailable="true"/,table)
  assert.doesNotMatch(result.html,/Fixture general briefing|Fixture personal instruction/,table)
  assert.equal(result.reads.filter(([name])=>name==='work_attachments').length,0,table)
 }
})

test('Original briefing does not sign a partial list of malformed attachments or hide sibling media',async()=>{
 const saved={id:'one-image',briefing_id:general,storage_path:'fixture/known.png',mime_type:'image/png'}
 const bad={id:'bad-image',personal_instruction_id:personal,storage_path:null,mime_type:'image/png'}
 for(const row of [null,bad,{...bad,storage_path:'fixture/path.png',mime_type:null}]){
  const result=await render({...documents,work_attachments:(_columns,filters)=>
   filters.some(([key])=>key==='briefing_id')?ok([saved]):ok([row])},'en')
  assert.match(result.html,/data-briefing-attachment-list-unavailable/)
  assert.match(result.html,/Fixture personal instruction/)
  assert.deepEqual(result.signedPaths,[saved.storage_path])
 }
})

test('Original manager briefing shows a same-page retry instead of invalid assignment choices',async()=>{
 for(const locale of ['nl','en','fr','de'])for(const [role,table,rows,marker] of [
  ['admin','workplaces',[null],'data-briefing-scope-unavailable'],
  ['responsible_lead','responsible_assignments',[{event_id:event,workplace_id:null}],'data-briefing-scope-unavailable'],
  ['responsible_lead','upt_responsible_event_members',[{id:null,full_name:'Incomplete member'}],'data-briefing-manager-scope-unavailable'],
  ['admin','upt_visible_operational_profiles',[{id:crew,full_name:{label:'Incomplete member'}}],'data-briefing-manager-scope-unavailable'],
  ['admin','event_members',[{event_id:event,user_id:null}],'data-briefing-manager-scope-unavailable'],
 ]){
  const failed=await render({...managerTables,[table]:ok(rows)},locale,{role,params:{event,workplace}})
  assert.ok(failed.html.includes(marker),role+' '+table+' '+locale)
  assert.match(failed.html,/href=""/,role+' '+table)
  assert.doesNotMatch(failed.html,/data-briefing-create=/,role+' '+table)
  const recovered=await render(managerTables,locale,{role,params:{event,workplace}})
  assert.match(recovered.html,/data-briefing-create="true"/,role+' '+table)
 }
})

test('Original checks exact briefing versions before rendering one copy or requesting acknowledgement',async()=>{
 for(const [table,idKey,ackTable,itemId,other] of [
  ['briefings','briefing_id','briefing_acknowledgements',general,'Fixture personal instruction'],
  ['personal_instructions','instruction_id','personal_instruction_acknowledgements',personal,'Fixture general briefing'],
 ]){
  const instruction=documents[table].data[0]
  for(const rows of [
   [instruction,{...instruction,version:instruction.version+1}],
   [instruction,instruction],
   [{...instruction,title:' '}],
   [{...instruction,body:'\n '}],
  ]){
   const f=await render({...documents,[table]:ok(rows)},'en')
   assert.match(f.html,/data-briefing-list-unavailable="true"/,table)
   assert.ok(f.html.includes(other),table)
   assert.equal(f.html.includes(instruction.title),false,table)
  }

  const current={[idKey]:itemId,version:2},previous={[idKey]:itemId,version:1}
  for(const rows of [[{[idKey]:' ',version:2}],[{[idKey]:itemId,version:0}],[{[idKey]:itemId,version:-1}],[previous,previous]]){
   const f=await render({...documents,[ackTable]:ok(rows)},'en')
   assert.match(f.html,/data-briefing-acknowledgement-unavailable/,ackTable)
   assert.ok(f.html.includes(instruction.title),ackTable)
   assert.ok(f.html.includes(other),ackTable)
   const confirm=table==='briefings'?'INSTRUCTIE GELEZEN':'Gelezen bevestigen'
   assert.doesNotMatch(f.html,new RegExp('<button[^>]*>'+confirm+'</button>'),ackTable)
  }

  const confirmed=await render({...documents,[ackTable]:ok([previous,current])},'en')
  assert.doesNotMatch(confirmed.html,/data-briefing-acknowledgement-unavailable/)
  assert.match(confirmed.html,table==='briefings'?/<p>INSTRUCTIE GELEZEN<\/p>/:/<p>Gelezen<\/p>/)
 }
})

test('Original briefing preselection ignores a declined shift but retains the admitted same-time shift',async t=>{
 const other='96000000-0000-4000-8000-000000000008'
 const choices=ok([{id:event,name:'Current event'},{id:other,name:'Declined event'}])
 for(const locale of ['nl','en','fr','de'])await t.test(locale,async()=>{
  for(const [response,expected] of [['declined',event],['accepted',other],['pending',other]]){
   const {html}=await render({...managerTables,
    events:columns=>columns==='id'?ok([{id:event},{id:other}]):choices,
    shifts:(columns,_filters,{exclusions})=>{
     if(columns!=='event_id')return ok([])
     const rows=[{event_id:other,response_status:response,status:'scheduled'},{event_id:event,response_status:'accepted',status:'cancelled'}]
     return ok(rows.filter(row=>exclusions.every(([field,value])=>row[field]!==value)).map(({event_id})=>({event_id})))
    }
   },locale,{role:'admin',params:{}})
   assert.deepEqual(Array.from(html.matchAll(/data-fixture-default-event="([^"]*)"/g),match=>match[1]),[expected,expected])
  }
 })
})

test('Original Briefings explains a confirmed empty event selection in all languages instead of offering a dead-end form',async()=>{
 for(const [locale,adminCopy,leadCopy] of [
  ['nl','Maak eerst een evenement aan','Je hebt nog geen evenement toegewezen gekregen'],
  ['en','Create an event first','You have not been assigned to an event yet'],
  ['fr','Créez d’abord un événement','Aucun événement ne vous a encore été attribué'],
  ['de','Erstelle zuerst eine Veranstaltung','Dir wurde noch keine Veranstaltung zugewiesen'],
 ])for(const [role,copy] of [['admin',adminCopy],['responsible_lead',leadCopy]]){
  const confirmedEmpty=await render({...managerTables,events:ok([]),responsible_assignments:ok([])},locale,{role,params:{}})
  assert.doesNotMatch(confirmedEmpty.html,/data-briefing-create=/)
  assert.match(confirmedEmpty.html,/data-briefing-setup-required/)
  assert.ok(confirmedEmpty.html.includes(copy),locale)
  assert.doesNotMatch(confirmedEmpty.html,/data-briefing-manager-scope-unavailable/)
  const ready=await render(managerTables,locale,{role,params:{}})
  assert.match(ready.html,/data-briefing-create=/)
  assert.doesNotMatch(ready.html,/data-briefing-setup-required/)
 }
 const unknown=await render({...managerTables,events:{data:[],error:{code:'timeout'}}},'en',{role:'admin',params:{}})
 assert.doesNotMatch(unknown.html,/data-briefing-setup-required/)
 assert.match(unknown.html,/data-briefing-manager-scope-unavailable/)
 assert.match(unknown.html,/href=""[^>]*>Try again</)
})

test('Original Briefings keeps the event, workplace and person selection while displaying only matching instructions',async()=>{
 const alternate='96000000-0000-4000-8000-000000000022'
 const draft={...base,id:general,workplace_id:workplace,title:'Current general',body:'General instructions'}
 const direct={...base,id:personal,workplace_id:workplace,user_id:actor,title:'Current personal',body:'Personal instructions'}
 const data={...managerTables,
  briefings:ok([draft,{...draft,id:general+'-other',event_id:alternate,title:'Other event'},{...draft,id:general+'-bar',workplace_id:otherWorkplace,title:'Other workplace'}]),
  personal_instructions:ok([direct,{...direct,id:personal+'-crew',user_id:crew,title:'Other recipient'}]),
  briefing_acknowledgements:ok([{briefing_id:general,version:1},{briefing_id:general,version:2}]),
  personal_instruction_acknowledgements:ok([{instruction_id:personal,version:1},{instruction_id:personal,version:2}]),
 }
 for(const role of ['staff','responsible_lead','admin']){
  const page=await render(data,'en',{role,params:{event,workplace,user:actor}})
  assert.match(page.html,/Current general/)
  assert.match(page.html,/Current personal/)
  assert.doesNotMatch(page.html,/Other event|Other workplace|Other recipient|data-briefing-acknowledgement-unavailable/)
  assert.deepEqual(page.reads.find(([table])=>table==='briefings')[1],[['event_id',event],['workplace_id',workplace]])
  assert.deepEqual(page.reads.find(([table])=>table==='personal_instructions')[1],[['event_id',event],['workplace_id',workplace],['user_id',actor]])
 }
 const duplicate=await render({...data,
  briefing_acknowledgements:ok([{briefing_id:general,version:2},{briefing_id:general,version:2}]),
 },'en',{params:{event,workplace,user:actor}})
 assert.match(duplicate.html,/data-briefing-acknowledgement-unavailable/)
 assert.match(duplicate.html,/Current personal/)
 assert.match(duplicate.html,/<p>Gelezen<\/p>/)
})

test('Original Briefings distinguishes a known empty recipient list from a directory outage',async()=>{
 const labels={
  nl:'Er zijn geen toegewezen medewerkers voor een persoonlijke instructie.',
  fr:'Aucun membre affecté ne peut recevoir d’instruction personnelle.',
  en:'No assigned crew members are available for a personal instruction.',
  de:'Für eine persönliche Anweisung stehen keine zugewiesenen Teammitglieder zur Verfügung.',
 }
 for(const [locale,emptyCopy] of Object.entries(labels))for(const role of ['admin','responsible_lead']){
  const opts={role,params:{event,workplace}}
  const unavailable={data:null,error:{code:'timeout'}}
  const emptyDirectory=role==='admin'?{event_members:ok([{event_id:event,user_id:actor}]),
   shifts:ok([{event_id:event,workplace_id:workplace,user_id:crew}])}:{upt_responsible_event_members:ok([])}
  const empty=await render({...managerTables,...emptyDirectory},locale,opts)
  assert.match(empty.html,/data-briefing-create="true"/)
  assert.match(empty.html,/data-briefing-checklists="true"/)
  assert.ok(empty.html.includes(emptyCopy))
  assert.doesNotMatch(empty.html,/>Instructie toewijzen<|data-briefing-manager-scope-unavailable/)
  const failed=await render({...managerTables,[role==='admin'?'event_members':'upt_responsible_event_members']:unavailable},locale,opts)
  assert.match(failed.html,/data-briefing-manager-scope-unavailable[^>]*>.*?href=""/)
  assert.ok(!failed.html.includes(emptyCopy))
  assert.doesNotMatch(failed.html,/>Instructie toewijzen</)
  const recovered=await render(managerTables,locale,opts)
  assert.match(recovered.html,/>Instructie toewijzen</)
  assert.ok(!recovered.html.includes(emptyCopy))
  if(role==='admin'){
   assert.equal(recovered.reads.filter(([table])=>table==='shifts').length,1,'Only the personal active shift selection remains necessary')
   const independent=await render({...managerTables,shifts:unavailable},locale,opts)
   assert.match(independent.html,/>Instructie toewijzen</)
   assert.doesNotMatch(independent.html,/data-briefing-manager-scope-unavailable/)
  }
 }
})

test('Original staff briefing does not show two different empty instructions for past-only assignments',async()=>{
 const finished=await render({events:ok([]),event_members:ok([{event_id:event}])},'en',{role:'staff'})
 assert.match(finished.html,/Instructies worden zichtbaar zodra je aan een evenement bent toegevoegd/)
 assert.doesNotMatch(finished.html,/Nog geen instructies voor jouw evenement|data-briefing-list-unavailable/)
 const current=await render({},'en',{role:'staff'})
 assert.match(current.html,/Nog geen instructies voor jouw evenement/)
 assert.doesNotMatch(current.html,/Instructies worden zichtbaar zodra/)
})
