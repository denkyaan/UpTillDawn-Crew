import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'
import {renderToStaticMarkup} from 'react-dom/server'

const require=createRequire(import.meta.url)
const source=readFileSync(new URL('../components/administration/artist-contract-roster.tsx',import.meta.url),'utf8')
const js=ts.transpileModule(source,{compilerOptions:{
 target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,esModuleInterop:true,
}}).outputText
const exports={}
runInNewContext(js,{exports,require(name){
 if(name==='next/link')return ({href,className,children})=>require('react').createElement('a',{href,className},children)
 return require(name)
}})
const render=async ({locale='en',requestedEvent,event,cases,reads})=>renderToStaticMarkup(await exports.ArtistContractRoster({
 locale,requestedEvent,clearHref:'/portals/administration/modules/contracts',
 createHref:id=>'/portals/administration/modules/artists/new?contract=1'+(id?'&event='+id:''),
 agreementHref:()=>null,
 db:{from(table){
  reads.push(table)
  const query={select:()=>query,eq:()=>query,order:()=>query,limit:async()=>cases,maybeSingle:async()=>event}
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
 const html=await render({requestedEvent:eventId,event:{data:{id:eventId,name:'Fixture'}},cases:failure,reads})
 assert.deepEqual(reads,['events','admin_artist_bookings'])
 assert.ok(html.includes('contract=1&amp;event='+eventId))
})
test('unverified or missing events never show creation for a different scope',async()=>{
 for(const [event,state] of [[failure,'retry'],[{data:null},'missing']]){
  const reads=[]
  const html=await render({requestedEvent:eventId,event,reads})
  assert.deepEqual(reads,['events'])
  assert.ok(html.includes('data-contract-roster-state="'+state+'"'))
  assert.doesNotMatch(html,/artists\/new/)
 }
})
test('an empty healthy roster still has its create action',async()=>{
 const html=await render({cases:{data:[]},reads:[]})
 assert.match(html,/data-contract-roster-state="ready"/)
 assert.match(html,/Create contract/)
 assert.match(html,/No contract cases found/)
})
