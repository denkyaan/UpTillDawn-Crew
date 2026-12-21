import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as artistWorkspace from '../lib/events/event-artist-workspace.ts'
import * as counterpartyWorkspace from '../lib/administration/counterparty-workspace.ts'

const routeRoot='app/(app)/portals/administration/'
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8')

test('a later signed Office check failure stays on the selected page, without mounting protected content',()=>{
 for(const [route,role] of [
  ['rosters',''], ['counterparties',''], ['modules/ai','"effective"'],
  ['modules/artists/new','"effective"'], ['modules/artists/[id]','"effective"'], ['modules/invoices/[id]','"effective"'],
 ]) {
  const page=read(routeRoot+route+'/page.tsx').split('export default async function')[1]
  assert.ok(page.includes('await administrationPageAccess('+role+')'),route)
  assert.match(page,/\.status===503\)return <AdministrationUnavailable locale=\{await requestUiLocale\(\)\}(?: inAdmin=\{(?:adminTool|Boolean\(adminEvent\))\})?\/>/,route)
  assert.match(page,/\.status===401\?"\/login\/administration":"\/portals"/,route)
  assert.ok(page.indexOf('status===503')<page.indexOf('status===401'),route)
 }
 const guard=read('lib/administration/page-access.ts')
 assert.ok(guard.includes('if(error)return {ok:false as const,status:503}'))
 assert.ok(guard.includes('if(!canOpenPortal('))
 assert.ok(guard.indexOf('const {data,error}')<guard.indexOf('if(error)return'))
})

test('Next Office mutations fail closed on temporary access errors without redirecting or touching the database',async()=>{
 const {runInNewContext}=await import('node:vm')
 const {default:ts}=await import('typescript')
 for(const [route,role,action] of [
  ['rosters',undefined,'createProposal'],
  ['counterparties',undefined,'updateCounterparty'],
  ['modules/artists/new','effective','createBooking'],
  ['modules/artists/[id]','effective','recordCommunication'],
 ]) {
  const page=read(routeRoot+route+'/page.tsx')
  const js=ts.transpileModule(page+'\nexport { '+action+' }\n',{compilerOptions:{
   target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,
  }}).outputText
  let checked=0
  const access={ok:false,status:503,get db(){assert.fail('protected database touched')}}
  const exports={}
  runInNewContext(js,{exports,require(name){
   if(name==='@/lib/administration/page-access')return {administrationPageAccess:async actualRole=>{
    checked++
    assert.equal(actualRole,role)
    return access
   }}
   if(name==='@/lib/events/event-artist-workspace')return artistWorkspace
   if(name==='@/lib/administration/counterparty-workspace')return counterpartyWorkspace
   if(name==='next/navigation')return {redirect(){assert.fail('transient error navigated away')}}
   return {}
  }})
  await assert.rejects(exports[action](new FormData()),{message:'Administration access temporarily unavailable'},route)
  assert.equal(checked,1,route)
 }
})
