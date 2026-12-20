import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import ts from 'typescript'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import * as workspace from '../lib/events/event-artist-workspace.ts'
import * as deadline from '../lib/request-deadline.ts'

const require=createRequire(import.meta.url)
const file=new URL('../app/(app)/portals/administration/modules/artists/new/page.tsx',import.meta.url)
const js=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{
 target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true,
}}).outputText
const EVENT='1c234567-1234-4321-8123-123456789abc'
const OTHER='2c234567-1234-4321-8123-123456789abc'
const AGENCY='3c234567-1234-4321-8123-123456789abc'
const available={data:[{id:EVENT,name:'Fixture event'}],error:null}
function fixture({locale='en',selected=()=>available,events=available,agencies={data:[{id:AGENCY,name:'Fixture agency'}],error:null},
 bookings={data:[],error:null},access={ok:true},user={},params,event,adminTool=false}={}){
 const calls=[]
 const db={from(table){
  const q={select(fields){calls.push([table,fields]);return q},
   eq(key,value){assert.deepEqual([key,value],['id',EVENT]);return q},
   limit(n){assert.equal(n,1);return q},
   retry(value){assert.equal(value,false);return q},
   abortSignal(signal){assert.ok(signal instanceof AbortSignal);return table==='events'?selected(signal):bookings}}
  return q
 }}
 const modules={
  'next/navigation':{redirect(href){throw new Error('REDIRECT:'+href)}},
  'next/cache':{},
  'next/link':({href,children,...rest})=>createElement('a',{href,...rest},children),
  '@/lib/request-deadline':{withRequestDeadline:(_,load)=>deadline.withRequestDeadline(40,load)},
  '@/lib/events/event-artist-workspace':workspace,
  '@/lib/administration/page-access':{administrationPageAccess:async role=>{
   assert.equal(role,'effective')
   return {...access,user:{role:'administration',realIsAdmin:false,approved:true,...user},db}
  }},
  '@/lib/administration/artist-booking-options':{readArtistBookingOptions:async (client,kind)=>{
   assert.equal(client,db);calls.push(kind);return kind==='event'?events:agencies
  }},
  '@/components/administration/administration-unavailable':{AdministrationUnavailable:({locale})=>createElement('aside',{role:'alert',lang:locale})},
  '@/components/crew/date-input':{DateInput:({name,label})=>createElement('label',null,label,createElement('input',{name}))},
  '@/lib/administration/platform-operation-receipts':{},
  '@/lib/administration/booking-performance-time':{},
  '@/lib/server-locale':{requestUiLocale:async()=>locale},
 }
 const exports={}
 new Function('exports','require',js)(exports,name=>Object.hasOwn(modules,name)?modules[name]:require(name))
 return {calls,async render(){
  return renderToStaticMarkup(await exports.default({params:Promise.resolve(params),
   searchParams:Promise.resolve(event),adminTool}))
 }}
}

for(const [locale,button] of [['nl','Opnieuw proberen'],['fr','Réessayer'],['en','Try again'],['de','Erneut versuchen']]){
 test('selected event recovers without switching portals or exposing an unconfirmed form ('+locale+')',async()=>{
  let found=false
  const screen=fixture({locale,event:{event:EVENT,contract:'1'},selected:()=>found?available:{data:[{id:OTHER,name:'Other event'}],error:null}})
  let html=await screen.render()
  assert.match(html,/data-booking-create-state="retry"/)
  assert.ok(html.includes(button))
  assert.doesNotMatch(html,/<form|Other event/)
  assert.deepEqual(screen.calls,[['events','id,name']])
  found=true
  html=await screen.render()
  assert.match(html,/data-booking-create-state="ready"/)
  assert.ok(html.includes('name="contract_context" value="1"'))
  assert.match(html,/Fixture event/)
  assert.match(html,/Fixture agency/)
  assert.deepEqual(screen.calls.slice(1),[['events','id,name'],'agency',['admin_artist_bookings','id']])
 })
}

test('selected event timeout aborts that read and does not start dependent queries',async()=>{
 let signal
 const screen=fixture({event:{event:EVENT},selected:value=>{signal=value;return new Promise(()=>{})}})
 assert.match(await screen.render(),/data-booking-create-state="retry"/)
 assert.equal(signal.aborted,true)
 assert.deepEqual(screen.calls,[['events','id,name']])
})

test('verified absence and unusable input distinguish choose-event from create-event',async()=>{
 let screen=fixture({event:{event:'invalid'}})
 assert.match(await screen.render(),/data-booking-create-state="event-unavailable"/)
 assert.deepEqual(screen.calls,[])
 screen=fixture({events:{data:[],error:null}})
 const html=await screen.render()
 assert.match(html,/data-booking-create-state="no-events"/)
 assert.match(html,/administration\/modules\/events\?create=1#administration-event-draft/)
 assert.deepEqual(screen.calls,['event'])
})

test('related-data failure suppresses the event form and recovers on the same page',async()=>{
 for(const data of [{agencies:{data:null,error:true}},{bookings:{data:null,error:null}}]){
  const screen=fixture(data)
  const html=await screen.render()
  assert.match(html,/data-booking-create-state="retry"/)
  assert.doesNotMatch(html,/<form/)
  assert.deepEqual(screen.calls,['event','agency',['admin_artist_bookings','id']])
 }
})

test('unavailable Administration cannot redirect into a different portal or read event data',async()=>{
 const screen=fixture({access:{ok:false,status:503}})
 assert.match(await screen.render(),/role="alert" lang="en"/)
 assert.deepEqual(screen.calls,[])
})

test('an Admin event gets a scoped return, while a non-Admin cannot read that event workspace',async()=>{
 const input={params:{adminArtistEvent:EVENT},adminTool:true}
 let screen=fixture(input)
 await assert.rejects(screen.render(),/REDIRECT:\/unauthorized/)
 assert.deepEqual(screen.calls,[])
 screen=fixture({...input,user:{role:'admin',realIsAdmin:true}})
 const html=await screen.render()
 assert.match(html,/data-booking-create-state="ready"/)
 assert.match(html,/name="admin_artist_event"/)
 assert.ok(html.includes(workspace.eventArtistWorkspacePath(EVENT,{view:'list'}).replaceAll('&','&amp;')))
 assert.doesNotMatch(html,/href="\/portals\/administration/)
})
