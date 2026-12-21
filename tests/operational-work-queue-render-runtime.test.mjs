import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'
import {renderToStaticMarkup} from 'react-dom/server'

const root=new URL('../',import.meta.url)
const file=new URL('components/administration/operational-work-queue.tsx',root).href
const eventFailure=new URL('components/administration/event-choice-read-failure.tsx',root).href
const observed=new Set([file,eventFailure])
const slot=Symbol.for('upt.work.queue.fixture')
const mocks={
 'next/link':'import {jsx} from '+JSON.stringify(import.meta.resolve('react/jsx-runtime'))+';export default ({key,...props})=>jsx("a",props,key)',
 'next/navigation':'export function redirect(){throw Error("unexpected redirect")}',
 'next/cache':'export function revalidatePath(){throw Error("unexpected write")}',
 '@/lib/administration/access':'export const administrationAccess=async()=>globalThis[Symbol.for("upt.work.queue.fixture")]',
 '@/lib/administration/platform-operation-receipts':'export function confirmPlatformInsert(){throw Error("unexpected insert")};export function confirmPlatformRow(){throw Error("unexpected update")}',
}
const hook=registerHooks({
 resolve(id,context,next){
  if(context.parentURL===file&&Object.hasOwn(mocks,id))return {
   url:'data:text/javascript,'+encodeURIComponent(mocks[id]),shortCircuit:true,
  }
  if(id.startsWith('@/')){
   const path=new URL(id.slice(2),root),tsx=path.href+'.tsx'
   return next(observed.has(tsx)?tsx:path.href+'.ts',context)
  }
  return next(id,context)
 },
 load(url,context,next){
  if(!observed.has(url))return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:{
   jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
  }}).outputText}
 },
})
const {default:WorkQueue}=await import(file).finally(()=>hook.deregister())

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const row=(n,status='open')=>({id:id(n),title:'Fixture case '+n,details:'Fixture instructions',
 due_at:'2030-01-03T23:00:00Z',status,review_note:status==='rejected'?'Fixture review note':null,
 created_by:id(100),updated_at:'2030-01-02T18:00:00Z'})
const ok=(data,count=data.length)=>({data,count,error:null})
async function render(overrides={},receipt=ok([]),{realIsAdmin=false,status}={}){
 const reads=[]
 const q={}
 for(const method of ['select','eq','order','range','retry','abortSignal'])q[method]=(...args)=>{
  if(method==='abortSignal')assert.ok(args[0] instanceof AbortSignal)
  else reads.push([method,...args])
  return q
 }
 q.then=(yes,no)=>Promise.resolve(receipt).then(yes,no)
 globalThis[slot]=status?{ok:false,status}:{ok:true,user:{realIsAdmin},db:{from(table){
  assert.equal(table,'admin_operational_obligations');return q
 }}}
 try{
  const tree=await WorkQueue({kind:'permits',locale:'en',events:[],...overrides})
  return {html:renderToStaticMarkup(tree),reads}
 }finally{delete globalThis[slot]}
}

test('Original operational queue only reports a verified empty or missing case',async()=>{
 const copies={en:['No cases yet','Try again'],nl:['Nog geen dossiers','Opnieuw proberen'],
  fr:['Aucun dossier','Réessayer'],de:['Noch keine Vorgänge','Erneut versuchen']}
 for(const [locale,[empty,retry]] of Object.entries(copies))for(const adminTool of [false,true]){
  const opts={locale,adminTool}
  for(const [receipt,params] of [
   [ok([],2),{}],[ok([row(1)],2),{}],[ok([],null),{}],[ok([],-1),{}],
   [{data:[],count:0},{}],[ok([row(1),row(1)]),{}],
   [ok([row(1,'open'),row(2,'approved')]),{statusFilter:'open'}],
   [ok([],1),{caseId:id(1)}],[ok([row(2)]),{caseId:id(1)}],
  ]){
   const {html}=await render({...opts,...params},receipt)
   assert.ok(html.includes('>'+retry+'</a>'),locale)
   assert.ok(!html.includes(empty))
   assert.doesNotMatch(html,/Fixture case [12]|role="status"/)
  }
  assert.ok((await render(opts)).html.includes(empty))
  const focus=await render({...opts,caseId:id(1),statusFilter:'approved',page:3})
  assert.match(focus.html,/role="status"/)
  assert.ok(focus.html.includes(adminTool?'/admin/management/permits?page=1':'/portals/administration/modules/permits?page=1'))
  assert.ok(focus.reads.some(query=>query.join('|')==='eq|id|'+id(1)))
  assert.ok(focus.reads.some(query=>query.join('|')==='range|0|49'))
  assert.ok(!focus.reads.some(query=>query[1]==='status'))
 }
})

test('Original queue keeps role actions, filtered pages and independent event recovery in place',async()=>{
 const rows=Array.from({length:50},(_,i)=>row(i+1,i<6?['open','submitted','approved','rejected','completed','cancelled'][i]:'open'))
 for(const kind of ['permits','logistics','tasks'])for(const realIsAdmin of [false,true]){
  const adminTool=kind!=='tasks'
  const {html,reads}=await render({kind,events:null,page:2,adminTool},ok(rows,101),{realIsAdmin})
  assert.match(html,/Unable to load events/)
  assert.doesNotMatch(html,/Create a case/)
  assert.match(html,/Fixture review note/)
  assert.match(html,/value="2030-01-04"/)
  assert.match(html,/value="submitted"/)
  assert.match(html,/value="completed"/)
  assert.equal(/<button(?=[^>]*\bname="action")(?=[^>]*\bvalue="approved")/.test(html),realIsAdmin)
  assert.equal(/<button(?=[^>]*\bname="action")(?=[^>]*\bvalue="rejected")/.test(html),realIsAdmin)
  const base=(adminTool?'/admin/management/':'/portals/administration/modules/')+kind
  assert.ok(html.includes(base+'?page=3'))
  assert.ok(html.includes(base+'?page=1'))
  assert.ok(reads.some(query=>query.join('|')==='eq|kind|'+kind))
  assert.ok(reads.some(query=>query.join('|')==='range|50|99'))
 }
 const opts={kind:'logistics',statusFilter:'approved',page:2}
 const final=await render(opts,ok([row(51,'approved')],51))
 assert.match(final.html,/Fixture case 51/)
 assert.match(final.html,/logistics\?page=1&amp;status=approved/)
 assert.doesNotMatch(final.html,/logistics\?page=3/)
 assert.ok(final.reads.some(query=>query.join('|')==='eq|status|approved'))
 assert.match((await render({...opts,page:3},ok([],51))).html,/No cases yet/)
 const denied=await render({},ok([]),{status:403})
 assert.doesNotMatch(denied.html,/Try again|<form/)
 assert.deepEqual(denied.reads,[])
 const unavailable=await render({},ok([]),{status:503})
 assert.match(unavailable.html,/Try again/)
 assert.doesNotMatch(unavailable.html,/<form/)
 assert.deepEqual(unavailable.reads,[])
})
