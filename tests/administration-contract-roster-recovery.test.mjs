import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'
import {renderToStaticMarkup} from 'react-dom/server'

const source=new URL('../components/administration/artist-contract-roster.tsx',import.meta.url)
const hook=registerHooks({
 resolve(id,context,next){
  if(context.parentURL!==source.href)return next(id,context)
  if(id==='next/link')return {url:'data:text/javascript,'+
   encodeURIComponent("export default function Link(props){return {$$typeof:Symbol.for('react.transitional.element'),type:'a',key:null,props:{href:props.href,className:props.className,children:props.children}}}"),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
  return next(id,context)
 },
 load(url,context,next){
  if(url!==source.href)return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(source,'utf8'),{compilerOptions:{
   target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,inlineSourceMap:true,inlineSources:true,
  }}).outputText}
 },
})
const {ArtistContractRoster}=await import(source.href).finally(()=>hook.deregister())
const render=async ({locale='en',requestedEvent,event,cases,reads,transport=()=>{},href=()=>null})=>renderToStaticMarkup(await ArtistContractRoster({
 locale,requestedEvent,clearHref:'/portals/administration/modules/contracts',
 createHref:id=>'/portals/administration/modules/artists/new?contract=1'+(id?'&event='+id:''),
 agreementHref:href,
 db:{from(table){
  reads.push(table)
  let received
  const query={select:()=>query,eq:()=>query,order:()=>query,limit:()=>query,
   retry(flag){assert.equal(flag,false);return query},abortSignal(signal){received=signal;transport(table,signal);return query},
   async maybeSingle(){assert.ok(received instanceof AbortSignal);return event},
   then(resolve,reject){assert.ok(received instanceof AbortSignal);return Promise.resolve(cases).then(resolve,reject)},
  }
  return query
 }},
}))
const eventId='12345678-1234-1234-1234-123456789abc'
const failure={error:{message:'do not render backend details'}}

for(const [locale,action,retry] of [
 ['nl','Nieuw contract opstellen','Opnieuw proberen'],
 ['en','Create contract','Try again'],
 ['fr','Créer un contrat','Réessayer'],
 ['de','Vertrag erstellen','Erneut versuchen'],
]){
 test(locale+' keeps unscoped creation available during a list read error',async()=>{
  const reads=[]
  const html=await render({locale,cases:failure,reads})
  assert.deepEqual(reads,['admin_artist_bookings'])
  assert.match(html,/data-contract-roster-state="retry"/)
  assert.ok(html.includes('href="/portals/administration/modules/artists/new?contract=1"'))
  assert.ok(html.includes(action))
  assert.ok(html.includes(retry))
  assert.doesNotMatch(html,/do not render backend details/)
 })
}
test('a verified event keeps its exact scope during a list read error',async()=>{
 const reads=[]
 const html=await render({requestedEvent:eventId,event:{data:{id:eventId,name:'Fixture'},error:null},cases:failure,reads})
 assert.deepEqual(reads,['events','admin_artist_bookings'])
 assert.ok(html.includes('contract=1&amp;event='+eventId))
})
test('unverified or missing events never show creation for a different scope',async()=>{
 for(const [event,state] of [[failure,'retry'],[{data:null,error:null},'missing']]){
  const reads=[]
  const html=await render({requestedEvent:eventId,event,reads})
  assert.deepEqual(reads,['events'])
  assert.ok(html.includes('data-contract-roster-state="'+state+'"'))
  assert.doesNotMatch(html,/artists\/new/)
 }
})
test('an empty healthy roster still has its create action',async()=>{
 const html=await render({cases:{data:[],error:null},reads:[]})
 assert.match(html,/data-contract-roster-state="ready"/)
 assert.match(html,/Create contract/)
 assert.match(html,/No contract cases found/)
})

test('Original contract roster keeps unacknowledged and stale event results out of case navigation',async()=>{
 const event={data:{id:eventId,name:'Fictitious booked event'},error:null}
 const alternate='12345678-1234-1234-1234-123456789ab1'
 const entry={id:alternate,event_id:eventId,artist_name:'Fictitious stage act',status:'confirmed'}
 for(const row of [
  {name:'explicit event response missing acknowledgement',selection:eventId,event:{data:event.data},tables:['events'],create:false},
  {name:'known selected event, missing list acknowledgement',selection:eventId,event,cases:{data:[]},tables:['events','admin_artist_bookings'],create:true},
  {name:'unscoped list missing envelope acknowledgement',cases:{data:[]},tables:['admin_artist_bookings'],create:true},
  {name:'selected list is not a complete array',selection:eventId,event,cases:{data:null,error:null},tables:['events','admin_artist_bookings'],create:true},
  {name:'old event row returned after changing selected event',selection:eventId,event,cases:{data:[{...entry,event_id:alternate}],error:null},tables:['events','admin_artist_bookings'],create:true},
  {name:'query confirmed empty selected roster',selection:eventId,event,cases:{data:[],error:null},tables:['events','admin_artist_bookings'],create:true,state:'ready'},
  {name:'fresh list restores exact selected dossier',selection:eventId,event,cases:{data:[entry],error:null},tables:['events','admin_artist_bookings'],create:true,state:'ready',visible:true},
 ]){
  const reads=[]
  const html=await render({requestedEvent:row.selection,event:row.event,cases:row.cases,reads})
  assert.deepEqual(reads,row.tables,row.name)
  assert.ok(html.includes('data-contract-roster-state="'+(row.state??'retry')+'"'),row.name)
  assert.equal(html.includes('Fictitious stage act'),Boolean(row.visible),row.name)
  assert.equal(html.includes('Create contract'),row.create,row.name)
  if(row.create&&row.selection)assert.ok(html.includes('contract=1&amp;event='+eventId),row.name)
  if(!row.state)assert.match(html,/href=""[^>]*>Try again</,row.name)
 }
})

test('Original contract roster bounds both ordinary reads and late replies cannot reopen the rendered event',async t=>{
 const event={data:{id:eventId,name:'Fictitious current event'},error:null}
 const booking='12345678-1234-1234-1234-123456789ab1'
 const cases={data:[{id:booking,event_id:eventId,artist_name:'Fictitious current act',status:'negotiating'}],error:null}
 for(const stage of ['events','admin_artist_bookings']){
  const started=Promise.withResolvers(),release=Promise.withResolvers(),reads=[]
  const links=[]
  t.mock.timers.enable({apis:['setTimeout']})
  try{
   const pending=render({locale:'fr',requestedEvent:eventId,reads,
    event:stage==='events'?release.promise:event,cases:stage==='admin_artist_bookings'?release.promise:cases,
    transport(table,signal){if(table===stage)started.resolve(signal)},
    href(...args){links.push(args);return '/same-portal/confirmed-contract'},
   })
   const signal=await started.promise
   t.mock.timers.tick(4500)
   const result=await pending
   assert.equal(signal.aborted,true)
   assert.match(result,/data-contract-roster-state="retry"/)
   assert.match(result,/<a href=""[^>]*>Réessayer</)
   assert.equal(result.includes('Créer un contrat'),stage==='admin_artist_bookings')
   assert.doesNotMatch(result,/Fictitious current act/)
   release.resolve(stage==='events'?event:cases)
   await new Promise(setImmediate)
   assert.deepEqual(reads,stage==='events'?['events']:['events','admin_artist_bookings'])
   assert.deepEqual(links,[])
  }finally{release.resolve(stage==='events'?event:cases);t.mock.timers.reset()}
  const recovery=await render({locale:'fr',requestedEvent:eventId,event,cases,reads:[],
   href(...args){links.push(args);return '/same-portal/confirmed-contract'},
  })
  assert.match(recovery,/data-contract-roster-state="ready"/)
  assert.match(recovery,/href="\/same-portal\/confirmed-contract"[^>]*>Fictitious current act</)
  assert.match(recovery,/Négociation/)
  assert.deepEqual(links,[[booking,eventId]])
 }
})

test('Original contract roster separates a confirmed absent event from stale or incomplete event details',async()=>{
 const alternate='12345678-1234-1234-1234-123456789ab1'
 for(const [data,state] of [
  [null,'missing'],[{id:alternate,name:'Previous venue'},'retry'],
  [{id:eventId,name:' '},'retry'],[{id:eventId},'retry'],[undefined,'retry'],
 ]){
  const reads=[]
  const html=await render({requestedEvent:eventId,event:{data,error:null},reads})
  assert.match(html,new RegExp('data-contract-roster-state="'+state+'"'))
  assert.deepEqual(reads,['events'])
  assert.doesNotMatch(html,/artists\/new|Previous venue/)
  assert.equal(html.includes('Try again'),state==='retry')
  assert.equal(html.includes('Show all contract cases'),state==='missing')
 }
})

test('Original contract roster does not render duplicate or incomplete booking rows as navigable dossiers',async()=>{
 const booking='12345678-1234-1234-1234-123456789abc'
 const selected={id:booking,event_id:null,artist_name:'Fixture Act',status:'confirmed'}
 for(const rows of [
  [selected,{...selected,id:booking.toUpperCase(),status:'negotiating'}],[{...selected,id:''}],[{...selected,artist_name:' '}],
  [{...selected,status:''}],[{...selected,event_id:'not yet selected'}],[{...selected,event_id:undefined}],
 ]){
  const links=[]
  const html=await render({cases:{data:rows,error:null},reads:[],href(...args){links.push(args);return '/same-portal/contract'}})
  assert.match(html,/data-contract-roster-state="retry"/)
  assert.match(html,/Try again/)
  assert.doesNotMatch(html,/Fixture Act|same-portal\/contract/)
  assert.deepEqual(links,[])
 }
 const case2='12345678-1234-1234-1234-123456789ab2'
 const eligibleScenarios=[selected,{...selected,id:case2,event_id:eventId,artist_name:'New fixture act',status:'new_review_state'}]
 const reads=[]
 const html=await render({cases:{data:eligibleScenarios,error:null},reads,href:(id,event)=>event?'/same-portal/'+id:null})
 assert.match(html,/data-contract-roster-state="ready"/)
 assert.match(html,/<span[^>]*>Fixture Act<\/span>/)
 assert.match(html,new RegExp('href="/same-portal/'+case2+'"[^>]*>New fixture act'))
 assert.match(html,/Confirmed/)
 assert.match(html,/new_review_state/)
 assert.deepEqual(reads,['admin_artist_bookings'])
})
