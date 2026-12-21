import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'

const file=new URL('../app/(app)/operations/operations-client.tsx',import.meta.url).href
const slot=Symbol.for('upt.operations.stop-request.fixture')
const state='globalThis[Symbol.for("upt.operations.stop-request.fixture")]'
const fixtures={
 'next/link':'import {createElement} from '+JSON.stringify(import.meta.resolve('react'))+';export default props=>createElement("a",props)',
 'next/navigation':'export function useRouter(){return {refresh(){throw Error("unexpected navigation")}}}',
 '@/lib/supabase/crew-client':'export const createClient=()=>'+state+'.db',
 '@/lib/crew-queue':'export const enqueue=()=>{throw Error("unexpected write")}',
 '@/lib/crew-offline-snapshot':'export const saveOperationsSnapshot=()=>{throw Error("unexpected render effect")}',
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
const {default:OperationsClient}=await import(file).finally(()=>hook.deregister())

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,event,session,otherSession,otherEvent,otherActor,shift,checkout]=[1,2,3,4,5,6,7,8].map(id)
const pending={id:checkout,user_id:actor,event_id:event,work_session_id:session,shift_id:shift,status:'pending',requested_at:'2026-12-05T05:30:00Z'}
const activeSession={id:session,started_at:'2026-12-05T05:10:00Z',event_id:event,shift_id:shift}

function render(checkouts,overrides={}){
 globalThis[slot]={db:{}}
 try{
  return renderToStaticMarkup(createElement(OperationsClient,{
   userId:actor,shifts:[],events:[],workplaces:[],activeSession,activeBreak:null,checkins:[],checkouts,manager:false,
   isAdmin:false,personalWork:true,summary:null,summaryAsOf:0,liveSessions:null,liveBreaks:null,crewDirectory:[],
   timeReviews:null,operationalAlerts:[],...overrides,
  }))
 }finally{delete globalThis[slot]}
}

test('Previous stop request at the same event cannot hide the active shift QR action',()=>{
 const html=render([{...pending,work_session_id:otherSession}])
 assert.match(html,/<a [^>]*href="\/qr"[^>]*>STOPUREN AANVRAGEN<\/a>/)
 assert.doesNotMatch(html,/Stopuren aangevraagd/)
})

test('Only an active pending stop or its same-event legacy equivalent produces the stop-time confirmation',async t=>{
 for(const [name,rows,expected] of [
  ['no request',[],false],
  ['active session',[pending],true],
  ['matching session after an older request at the same event',[{...pending,work_session_id:otherSession,requested_at:'2026-12-05T05:00:00Z'},pending],true],
  ['legacy event-scoped request',[{...pending,work_session_id:null}],true],
  ['legacy request at another event',[{...pending,event_id:otherEvent,work_session_id:null}],false],
  ['request for another crew member',[{...pending,user_id:otherActor}],false],
  ['approved historical request',[{...pending,status:'approved'}],false],
  ['rejected historical request',[{...pending,status:'rejected'}],false],
 ])await t.test(name,()=>{
  const html=render(rows)
  assert.equal(html.includes('Stopuren aangevraagd'),expected)
  assert.equal(html.includes('STOPUREN AANVRAGEN'),!expected)
  if(expected)assert.match(html,/<time datetime="2026-12-05T05:30:00Z">/i)
  assert.match(html,/data-action="break-start"/)
 })
})

test('No active work session cannot display either stop action or requested stop confirmation',()=>{
 const html=render([pending],{activeSession:null})
 assert.doesNotMatch(html,/Stopuren aangevraagd|STOPUREN AANVRAGEN|data-action="break-start"/)
})

test('Original Operations offers only real destination workplaces and allows returning to the starting workplace',()=>{
 const first=id(20),next=id(21),outside=id(22)
 const row=(id,event_id,workplace_id)=>({id,event_id,workplace_id,status:'active',scheduled_start:'2026-12-05T05:10:00Z',scheduled_end:'2026-12-05T06:10:00Z'})
 const options={summaryAsOf:Date.parse('2026-12-05T05:40:00Z'),shifts:[row(shift,event,first),row(id(30),event,first),row(id(31),event,next),row(id(32),otherEvent,outside)],
  events:[{id:event,name:'Fixture event'},{id:otherEvent,name:'Fixture other event'}],
  workplaces:[{id:first,name:'Fixture origin'},{id:next,name:'Fixture destination'},{id:outside,name:'Fixture outside'}],
 }
 for(const [activeWorkplaceId,count,expected] of [[first,1,'Fixture destination'],[next,1,'Fixture origin'],[null,0,null]]){
  const html=render([],{...options,activeWorkplaceId})
  const controls=[...html.matchAll(/<article\b[^>]*>[\s\S]*?<\/article>/g)].map(([card])=>card).filter(card=>card.includes('OVERGANG BEVESTIGEN'))
  assert.equal(controls.length,count,'do not advertise a repeat or an unknown destination')
  if(expected)assert.ok(controls[0].includes(expected))
  assert.match(html,/data-action="break-start"/)
  assert.match(html,/STOPUREN AANVRAGEN/)
 }
})

test('My hours prioritizes a directly linked start request over a newer legacy row for the same workplace',()=>{
 const workplace=id(40), secondShift=id(41)
 const currentShift={id:shift,event_id:event,workplace_id:workplace,confirmed_at:'2026-12-05T05:10:00Z',
  scheduled_start:'2026-12-05T05:10:00Z',scheduled_end:'2026-12-05T06:10:00Z'}
 const options={activeSession:null,shifts:[currentShift],events:[{id:event,name:'Fixture event'}],workplaces:[{id:workplace,name:'Fixture post'}]}
 const own={id:id(42),user_id:actor,event_id:event,workplace_id:workplace,status:'pending',reviewer_kind:'responsible',notes:null}
 const legacy={...own,shift_id:null,requested_at:'2026-12-05T05:30:00Z'}
 const exact={...own,id:id(43),shift_id:shift,status:'rejected',notes:'Fixture shift correction',requested_at:'2026-12-05T05:25:00Z'}
 const group=(checkins,overrides={})=>render([],{...options,checkins,...overrides})
 const html=group([legacy,exact])
 assert.match(html,/Fixture shift correction/)
 assert.match(html,/STARTUREN AANVRAGEN/)
 assert.doesNotMatch(html,/Wacht op goedkeuring/)
 for(const row of [{...exact,shift_id:secondShift},{...exact,workplace_id:id(44)},{...exact,event_id:otherEvent},{...exact,user_id:otherActor}]){
  const legacyOnly=group([row,legacy])
  assert.match(legacyOnly,/Wacht op goedkeuring door de verantwoordelijke/)
  assert.doesNotMatch(legacyOnly,/Fixture shift correction|STARTUREN AANVRAGEN/)
 }
 assert.match(group([{...own,shift_id:shift,status:'pending',reviewer_kind:'admin'}]),/Wacht op goedkeuring door admin/)
 assert.match(group([{...own,shift_id:shift,status:'approved'}]),/De werkregistratie wordt automatisch gestart/)
 assert.match(group([]),/nog niet aangevraagd/)
 assert.match(group([],{shifts:[{...currentShift,confirmed_at:null}]}),/wacht op bevestiging/)
 assert.match(group([],{shifts:[]}),/geen diensten toegewezen/)
})

test('My hours prioritizes a pending stop linked to this work session over same-event legacy requests',()=>{
 const legacy={...pending,id:id(50),work_session_id:null,requested_at:'2026-12-05T05:40:00Z'}
 const html=render([legacy,pending])
 assert.match(html,/<time datetime="2026-12-05T05:30:00Z">/i)
 assert.doesNotMatch(html,/<time datetime="2026-12-05T05:40:00Z">/i)
 assert.match(render([legacy]),/<time datetime="2026-12-05T05:40:00Z">/i)
 assert.match(render([{...legacy,shift_id:null}]),/Stopuren aangevraagd/)
})

test('My hours does not treat another shift or event as a pending stop for the current session',()=>{
 const wrongShift={...pending,id:id(51),work_session_id:null,shift_id:id(52)}
 const wrongEvent={...pending,id:id(53),event_id:otherEvent}
 const html=render([wrongShift,wrongEvent])
 assert.match(html,/STOPUREN AANVRAGEN/)
 assert.doesNotMatch(html,/Stopuren aangevraagd/)
})

test('An unavailable approvals list does not tell managers to request a second checkout',()=>{
 const workplace=id(54)
 const alert={id:id(55),kind:'missing-checkout',user_id:actor,event_id:event,workplace_id:workplace,shift_id:shift,
  planned_start:'2026-12-05T05:10:00Z',planned_end:'2026-12-05T05:25:00Z',observed_minutes:5}
 const request={...pending,id:id(56),user_id:otherActor,workplace_id:workplace}
 const options={userId:otherActor,personalWork:false,manager:true,operationalAlerts:[alert],activeSession:null}
 const uncertain=render([{...request,user_id:actor}],{...options,pendingApprovalsUnavailable:true})
 assert.match(uncertain,/De aanvraagstatus is niet beschikbaar/)
 assert.match(uncertain,/<section id="operations-alerts" data-operations-alerts="true"/)
 assert.doesNotMatch(uncertain,/zonder stopaanvraag|Vraag zo nodig|#operations-approval-/)
 const limited=render([],{...options,pendingApprovalsHaveMore:{in:false,out:true}})
 assert.match(limited,/Niet alle aanvragen zijn geladen/)
 assert.doesNotMatch(limited,/zonder stopaanvraag|Vraag zo nodig|#operations-approval-/)
 assert.match(limited,/id="operations-approvals"/)
 const knownWithinLimit=render([{...request,user_id:actor}],{...options,pendingApprovalsHaveMore:{in:false,out:true}})
 assert.match(knownWithinLimit,new RegExp('href="#operations-approval-'+request.id+'"'))
 assert.doesNotMatch(knownWithinLimit,/Niet alle aanvragen zijn geladen/)
 const noRequest=render([],{...options,pendingApprovalsUnavailable:false,pendingApprovalsHaveMore:{in:true,out:false}})
 assert.match(noRequest,/zonder stopaanvraag/)
 assert.match(noRequest,/Vraag zo nodig/)
 const confirmed=render([{...request,user_id:actor}],{...options,pendingApprovalsUnavailable:false})
 assert.match(confirmed,new RegExp('href="#operations-approval-'+request.id+'"'))
 assert.match(confirmed,new RegExp('id="operations-approval-'+request.id+'"'))
 assert.doesNotMatch(confirmed,/zonder stopaanvraag/)
})


test('Upcoming, expired, cancelled or malformed shifts do not offer a transition while work is active',()=>{
 const first=id(57),next=id(58),start='2026-12-05T05:40:00Z',end='2026-12-05T06:40:00Z'
 const destination={id:id(59),event_id:event,workplace_id:next,status:'active',scheduled_start:start,scheduled_end:end}
 const base={activeWorkplaceId:first,events:[{id:event,name:'Fixture event'}],workplaces:[{id:next,name:'Fixture destination'}]}
 for(const [at,row,visible] of [
  ['2026-12-05T05:39:59.999Z',destination,false],[start,destination,true],
  ['2026-12-05T06:39:59.999Z',destination,true],[end,destination,false],
  [start,{...destination,status:'cancelled'},false],[start,{...destination,scheduled_end:'invalid'},false],
 ]){
  const html=render([],{...base,summaryAsOf:Date.parse(at),shifts:[row]})
  assert.equal(html.includes('OVERGANG BEVESTIGEN'),visible,at+' '+row.status+' '+row.scheduled_end)
  assert.match(html,/data-action="break-start"/)
  assert.match(html,/STOPUREN AANVRAGEN/)
 }
})

test('Live crew distinguishes confirmed work, confirmed break and unknown break status',()=>{
 const workplace=id(60), member={id:actor,full_name:'Fictieve medewerker',phone_number:'+32000000'}
 const record={session_id:session,user_id:actor,event_id:event,workplace_name:'Fictieve toog',started_at:activeSession.started_at}
 const pause={id:id(61),user_id:actor,work_session_id:session,ended_at:null}
 const base={personalWork:false,manager:true,crewDirectory:[member],liveSessions:[record],workplaces:[{id:workplace,name:'Fictieve toog'}]}
 for(const [breaks,status] of [[null,null],[[],'work'],[[{...pause,work_session_id:otherSession}],'work'],
  [[{...pause,ended_at:'2026-12-05T05:30:00Z'}],'work'],[[pause],'break']]){
  const html=render([],{...base,liveBreaks:breaks})
  assert.match(html,/Fictieve medewerker/)
  assert.match(html,/href="tel:\+32000000"/)
  if(status)assert.match(html,new RegExp('data-live-activity="'+status+'"'))
  else assert.doesNotMatch(html,/data-live-activity=/)
 }
 const hidden=render([],{...base,liveSessions:null})
 assert.doesNotMatch(hidden,/data-operations-live-crew/)
 assert.match(render([],{...base,liveSessions:[]}),/data-live-empty/)
})

test('Personal work summarizes confirmed minutes and only warns during a low-balance break',()=>{
 const summary={gross_seconds:3600,break_seconds:900,break_balance_seconds:300}
 const pause={id:id(62),work_session_id:session,started_at:'2026-12-05T05:30:00Z'}
 for(const [activeBreak,break_balance_seconds,notice] of [[null,300,false],[pause,301,false],[pause,300,true],[pause,0,true]]){
  const html=render([],{summary:{...summary,break_balance_seconds},activeBreak})
  assert.match(html,/00:45:00/)
  assert.match(html,/00:15:00/)
  assert.equal(html.includes('Pauzetegoed bijna of volledig opgebruikt.'),notice)
  assert.match(html,new RegExp('data-action="break-'+(activeBreak?'stop':'start')+'"'))
 }
})

test('A manager sees relevant, identifiable requests before other reviews and keeps route-local alert links',()=>{
 const post=id(63), mine={...pending,id:id(64),workplace_id:post,remote:true,early_reason:'Korte voorbereiding'}
 const remote={...mine,id:id(65),user_id:otherActor,reviewer_kind:'admin'}
 const general={...mine,id:id(66),user_id:otherActor,workplace_id:id(67),notes:null,remote:false}
 const relevant={...mine,id:id(68),user_id:otherActor,reviewer_kind:'responsible'}
 const crewDirectory=[{id:otherActor,full_name:'Fictieve collega'}]
 const operationalAlerts=[
  {id:id(69),kind:'inventory-low',event_id:event,workplace_id:post,user_id:null},
  {id:id(70),kind:'briefing-unread',event_id:event,workplace_id:post,user_id:otherActor},
 ]
 const options={checkins:[general,mine,remote,relevant],personalWork:false,manager:true,focusWorkplaceId:post,crewDirectory,operationalAlerts}
 const responsible=render([],options)
 assert.match(responsible,/Fictieve collega/)
 assert.match(responsible,/Reden vroegstart: Korte voorbereiding/)
 assert.match(responsible,/REMOT(E)/)
 assert.ok(responsible.indexOf('operations-approval-'+relevant.id)<responsible.indexOf('operations-approval-'+general.id))
 assert.doesNotMatch(responsible,new RegExp('operations-approval-('+mine.id+'|'+remote.id+')'))
 assert.match(responsible,/href="\/inventory\?event=[^"]+focus=inventory-low/)
 const administration=render([],{...options,isAdmin:true,workspace:'administration',timeReviews:[]})
 assert.match(administration,new RegExp('operations-approval-'+remote.id))
 assert.match(administration,/href="\/portals\/administration\/modules\/briefings\?event=[^"]+focus=briefing-unread/)
 assert.match(administration,/Geen vroegstarts te controleren/)
})
