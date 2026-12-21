import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'
import {renderToStaticMarkup} from 'react-dom/server'
import {guestlistRequestedEvent,observeGuestlistAssignments,observeGuestlistEvents,observeGuestlistShifts} from '../lib/events/guestlist-event-scope.ts'

const id='41c1d478-d738-4648-8824-f9ccf21ca701', other='d4e22682-f91f-4d6e-85ea-677123ef9161'
const start='2026-01-01T10:00:00Z',end='2026-01-01T11:00:00Z'
const event={id,name:'Synthetic event',status:'draft',start_at:start,end_at:end}
const shift={event_id:id,scheduled_start:start,scheduled_end:end,status:'confirmed',response_status:'accepted'}
const read=data=>({data,error:null})

test('incomplete guestlist catalogues are unavailable, not an empty or alternate event',()=>{
 assert.deepEqual(observeGuestlistEvents(read([])),[])
 assert.deepEqual(observeGuestlistEvents(read([event]),new Set([id])),[event])
 assert.deepEqual(observeGuestlistEvents(read([{...event,id:id.toUpperCase()}])),[event])
 for(const data of [[event,null],[event,{...event,id:id.toUpperCase()}],[{...event,end_at:'no'}],
  [{...event,end_at:'2026-01-01T09:00:00Z'}],[{...event,status:'archived'}],[{...event,name:' '}],{id},null]){
  assert.equal(observeGuestlistEvents(read(data)),null)
 }
 assert.equal(observeGuestlistEvents({data:[event],error:{code:'PGRST000'}}),null)
 assert.equal(observeGuestlistEvents(null),null)
 assert.equal(observeGuestlistEvents(read([event,{...event,id:other}]),new Set([id])),null)
})

test('partial membership or malformed and reversed shift data cannot establish guestlist scope',()=>{
 assert.deepEqual(observeGuestlistAssignments(read([{event_id:id.toUpperCase()},{event_id:id}])),[{event_id:id},{event_id:id}])
 assert.equal(observeGuestlistAssignments(read([{event_id:id},null])),null)
 assert.equal(observeGuestlistAssignments(read([{event_id:'other'}])),null)
 assert.equal(observeGuestlistAssignments({data:[],error:'unavailable'}),null)
 assert.deepEqual(observeGuestlistShifts(read([shift,shift])),[shift,shift])
 for(const bad of [false,null,[],{...shift,scheduled_start:'bad'}, {...shift,scheduled_start:end,scheduled_end:start},
  {...shift,status:''},{...shift,response_status:undefined},{...shift,event_id:99}])
  assert.equal(observeGuestlistShifts(read([shift,bad])),null)
 assert.equal(guestlistRequestedEvent(id.toUpperCase()),id)
 for(const bad of [null,undefined,[id],' '+id,'/guestlist'])assert.equal(guestlistRequestedEvent(bad),null)
})

test('guestlist data requires real calendar dates and orders shift endpoints at database precision',()=>{
 const malformed='2026-02-29T10:00:00Z'
 const first='2028-02-29T10:00:00.000001+01:00',last='2028-02-29T09:00:00.000002Z'
 assert.equal(observeGuestlistEvents(read([{...event,start_at:malformed,end_at:end.replace('01-01','03-01')}])),null)
 assert.equal(observeGuestlistShifts(read([{...shift,scheduled_start:last,scheduled_end:first}])),null)
 assert.equal(observeGuestlistEvents(read([{...event,start_at:first,end_at:last}]))?.[0].start_at,first)
 assert.equal(observeGuestlistShifts(read([{...shift,scheduled_start:first,scheduled_end:first}]))?.[0].scheduled_start,first)
})

const pageFile=new URL('../app/(app)/guestlist/page.tsx',import.meta.url)
const state='globalThis[Symbol.for("upt.original.guestlist-reads")]'
const slot=Symbol.for('upt.original.guestlist-reads')
const alias={
 'next/navigation':'export const redirect=()=>{throw Error("unexpected redirect")}',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>({id:"crew-fixture",isAdmin:'+state+'.isAdmin!==false})',
 '@/lib/actions/guestlist':'export const setBackstageWorkplace=async()=>{throw Error("read-only fixture")}',
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+state+'.db',
 '@/lib/server-locale':'export const requestUiLocale=async()=>'+state+'.locale',
 '@/components/admin/platform-ai-assistant':'export const PlatformAiAssistant=()=>null',
 '@/components/crew/guestlist-create-form':'export const GuestlistCreateForm=({children})=>children',
 '@/components/crew/guestlist-import-form':'export const GuestlistImportForm=()=>null',
 '@/components/crew/guestlist-entrance-client':'export const GuestlistEntranceClient=props=>'+state+'.entryViews.push(props)&&null',
 '@/components/crew/backstage-artist-checklist':'export const BackstageArtistChecklist=props=>'+state+'.checklistViews.push(props)&&null',
}
const hook=registerHooks({
 resolve(specifier,context,next){
  if(context.parentURL!==pageFile.href)return next(specifier,context)
  if(Object.hasOwn(alias,specifier))return {url:'data:text/javascript,'+encodeURIComponent(alias[specifier]),shortCircuit:true}
  if(specifier.startsWith('@/'))return next(new URL('../'+specifier.slice(2)+'.ts',import.meta.url).href,context)
  return next(specifier,context)
 },
 load(url,context,next){
  if(url!==pageFile.href)return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(pageFile,'utf8'),{compilerOptions:{
   target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,inlineSourceMap:true,inlineSources:true,
  }}).outputText}
 },
})
const {default:GuestlistPage}=await import(pageFile.href).finally(()=>hook.deregister())

test('Original guestlist verifies event, entries, backstage checklist and settings independently before rendering each tool',async()=>{
 const workplace='d4e22682-f91f-4d6e-85ea-677123ef9162'
 const good={
  events:read([event]),
  event_guestlist_entries:read([{id:other,event_id:id,name:'Fixture artist',entry_type:'artist',spots_total:2,spots_checked_in:1,
   notes:null,source:'manual',source_document_name:null,last_checked_in_at:null,arrival_notified_at:null}]),
  artist_backstage_checklists:read([{guestlist_entry_id:other,event_id:id,drinks:'Water',hospitality_notes:null,
   drinks_ready:false,artist_received:false,drinks_ready_at:null,artist_received_at:null}]),
  workplaces:read([{id:workplace,name:'Fixture backstage'}]),event_guestlist_settings:read({backstage_workplace_id:workplace}),
 }
 for(const locale of ['nl','en','fr','de'])for(const [table,section] of [
  ['events','event'],['event_guestlist_entries','entries'],['artist_backstage_checklists','backstage'],
  ['workplaces','settings'],['event_guestlist_settings','settings'],
 ])for(const falseError of [false,undefined]){
  const context={entryViews:[],checklistViews:[],locale}
  const examined=[]
  context.db={from(name){
   assert.ok(Object.hasOwn(good,name))
   examined.push(name)
   const result=name===table?{data:good[name].data,error:falseError}:good[name]
   const q={select:()=>q,neq:()=>q,order:()=>q,eq:()=>q,
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
    async maybeSingle(){return result},
    then(resolve,reject){return Promise.resolve(result).then(resolve,reject)},
   }
   return q
  }}
  globalThis[slot]=context
  try{
   const html=renderToStaticMarkup(await GuestlistPage({searchParams:Promise.resolve({event:id,workplace})}))
   if(section==='event'){
    assert.match(html,/data-guestlist-event-unavailable/)
    assert.deepEqual(examined,['events'])
   }else{
    assert.match(html,new RegExp('data-guestlist-read-retry="'+section+'"'))
    assert.equal(context.entryViews.length,section==='entries'?0:1)
    assert.equal(context.checklistViews.length,section==='entries'||section==='backstage'?0:1)
    assert.equal(html.includes('BACKSTAGE INSTELLEN'),section!=='settings')
    if(section==='settings'&&table==='workplaces')assert.doesNotMatch(html,/Werkplekmodule: Fixture backstage/)
   }
   assert.match(html,/href=""/)
  }finally{delete globalThis[slot]}
 }
})

test('Original Guestlist keeps entrance usable while recovering incomplete backstage choices',async()=>{
 const workplace='d4e22682-f91f-4d6e-85ea-677123ef9162'
 const choices=[{id:workplace,name:'Fixture backstage'},{id:other,name:'Fixture second workplace'}]
 for(const [name,workplaceRows,setting,ready,selected] of [
  ['empty settings row',choices,null,true,''],
  ['cleared setting',choices,{backstage_workplace_id:null},true,''],
  ['saved lookup',choices,{backstage_workplace_id:workplace},true,workplace],
  ['mobile link case',choices.map(row=>({...row,id:row.id.toUpperCase()})),{backstage_workplace_id:workplace.toUpperCase()},true,workplace],
  ['unnamed workplace',[choices[0],{id:other,name:' '}],null,false],
  ['duplicate workplace',[choices[0],{...choices[0],id:workplace.toUpperCase()}],null,false],
  ['incomplete workplace row',[choices[0],null],null,false],
  ['unknown saved field',choices,{},false],
  ['invalid saved ID',choices,{backstage_workplace_id:23},false],
  ['known inventory without workplaces',[],null,true,''],
 ]){
  const responses={events:read([event]),event_guestlist_entries:read([]),artist_backstage_checklists:read([]),
   workplaces:read(workplaceRows),event_guestlist_settings:read(setting)}
  const context={entryViews:[],checklistViews:[],locale:'nl',db:{from(table){
   assert.ok(Object.hasOwn(responses,table))
   const result=responses[table]
   const q={select:()=>q,neq:()=>q,order:()=>q,eq:()=>q,abortSignal:()=>q,
    async maybeSingle(){return result},then(resolve,reject){return Promise.resolve(result).then(resolve,reject)},
   }
   return q
  }}}
  globalThis[slot]=context
  try{
   const html=renderToStaticMarkup(await GuestlistPage({searchParams:Promise.resolve({event:id,workplace:name==='mobile link case'?workplace.toUpperCase():workplace})}))
   assert.equal(context.entryViews.length,1,name)
   assert.equal(context.checklistViews.length,1,name)
   assert.equal(html.includes('BACKSTAGE INSTELLEN'),ready,name)
   assert.equal(html.includes('data-guestlist-read-retry="settings"'),!ready,name)
   if(ready)assert.ok(html.includes('value="'+selected+'" selected=""'),name)
   if(ready&&workplaceRows.length)assert.match(html,/Werkplekmodule: Fixture backstage/,name)
  }finally{delete globalThis[slot]}
 }
})

test('Original guestlist keeps staff on the requested event and never confuses membership with check-in authority',async t=>{
 const active={...shift,scheduled_start:'2000-01-01T10:00:00Z',scheduled_end:'2099-01-01T11:00:00Z'}
 const future={...shift,scheduled_start:'2098-01-01T10:00:00Z',scheduled_end:'2099-01-01T11:00:00Z'}
 for(const locale of ['nl','en','fr','de'])for(const [name,shifts,responsible,members,catalog,requested,desired] of [
  ['active shift',[active],[],[],[event],id,'check-in'],
  ['past shift',[shift],[],[],[event],id,'see'],
  ['future shift',[future],[],[],[event],id,'see'],
  ['responsible assignment',[],[{event_id:id}],[],[event],id,'check-in'],
  ['membership alone',[],[],[{event_id:id}],[event],id,'see'],
  ['canceled shift is not membership',[{...active,status:'cancelled'}],[],[],[event],id,'empty'],
  ['declined shift is not membership',[{...active,response_status:'declined'}],[],[],[event],undefined,'empty'],
  ['incomplete membership',[],[{event_id:id}],null,[event],id,'retry'],
  ['wrong event returned for staff',[active],[],[],[{...event,id:other}],id,'retry'],
  ['requested another event',[active],[],[],[event],other,'chooser'],
  ['malformed requested event',[active],[],[],[event],'unknown','chooser'],
 ])await t.test(locale+' '+name,async()=>{
  const answers={shifts:read(shifts),responsible_assignments:read(responsible),event_members:read(members),events:read(catalog),
   event_guestlist_entries:read([]),artist_backstage_checklists:read([])}
  const calls=[]
  const context={entryViews:[],checklistViews:[],locale,isAdmin:false,db:{from(table){
   assert.ok(Object.hasOwn(answers,table),'staff must not query an admin-only table')
   calls.push(table)
   const result=answers[table]
   const q={select:()=>q,neq:()=>q,order:()=>q,
    eq(field,value){if(['shifts','responsible_assignments','event_members'].includes(table))assert.deepEqual([field,value],['user_id','crew-fixture']);return q},
    in(field,value){assert.equal(table,'events');assert.deepEqual([field,value],['id',[id]]);return q},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
    then(resolve,reject){return Promise.resolve(result).then(resolve,reject)},
   }
   return q
  }}}
  globalThis[slot]=context
  try{
   const html=renderToStaticMarkup(await GuestlistPage({searchParams:Promise.resolve({event:requested})}))
   assert.deepEqual(calls.slice(0,3),['shifts','responsible_assignments','event_members'])
   const selected=['check-in','see'].includes(desired)
   assert.equal(context.entryViews.length,selected?1:0)
   if(selected){
    assert.equal(context.entryViews[0].eventId,id)
    assert.equal(context.entryViews[0].canCheckIn,desired==='check-in')
    assert.equal(context.entryViews[0].canManage,false)
    assert.deepEqual(calls.slice(3),['events','event_guestlist_entries','artist_backstage_checklists'])
   }else{
    assert.match(html,/data-guestlist-event-unavailable/)
    assert.equal(html.includes('href=""'),desired==='retry')
    assert.equal(html.includes('method="get"'),desired==='chooser')
    assert.ok(!calls.includes('event_guestlist_entries'))
    if(desired==='empty'||name==='incomplete membership')assert.equal(calls.length,3)
    if(desired==='chooser')assert.match(html,/Fixture event|Synthetic event/)
   }
  }finally{delete globalThis[slot]}
 })
})
