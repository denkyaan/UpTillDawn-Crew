import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'
import {renderToStaticMarkup} from 'react-dom/server'

const file=new URL('../components/administration/ticket-sales-overview.tsx',import.meta.url)
const root=new URL('../',import.meta.url)
const slot=Symbol.for('upt.ticket-sales.fixture'),state='globalThis[Symbol.for("upt.ticket-sales.fixture")]'
const fixtures={
 '@/lib/administration/access':'export const administrationAccess=async()=>'+state+'.access',
 './verified-csv-download':'import {jsx} from '+JSON.stringify(import.meta.resolve('react/jsx-runtime'))+';export function VerifiedCsvDownload({href,children}){return jsx("a",{href,children})}',
}
const hooks=registerHooks({
 resolve(id,context,next){
  if(context.parentURL!==file.href)return next(id,context)
  if(Object.hasOwn(fixtures,id))return {url:'data:text/javascript,'+encodeURIComponent(fixtures[id]),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL(id.slice(2)+'.ts',root).href,context)
  return next(id,context)
 },
 load(url,context,next){
  if(url!==file.href)return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{
   jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
  }}).outputText}
 },
})
const {default:TicketSalesOverview}=await import(file.href).finally(()=>hooks.deregister())

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const first=id(1),second=id(2)
const sources=[
 {event_id:first,source:'front door',sale_rows:'2',quantity:'4',gross_cents:'1245'},
 {event_id:first,source:'online',sale_rows:'1',quantity:'5',gross_cents:'950'},
 {event_id:second,source:'on-site',sale_rows:'1',quantity:'2',gross_cents:'300'},
]
const messages={
 nl:['Verkoopoverzicht niet beschikbaar.','Nog geen verkopen geïmporteerd.','Opnieuw proberen','24,95 EUR'],
 fr:['Récapitulatif des ventes indisponible.','Aucune vente importée.','Réessayer','24,95 EUR'],
 en:['Sales overview unavailable.','No sales imported yet.','Try again','24.95 EUR'],
 de:['Verkaufsübersicht nicht verfügbar.','Noch keine Verkäufe importiert.','Erneut versuchen','24,95 EUR'],
}
const ack=data=>({data,error:null})
async function render(locale,receipt,{authorized=true,knownEvents=[{id:first,name:'Fixture event'}]}={}){
 const calls=[]
 const db={rpc(name){
  assert.equal(name,'upt_ticket_sales_summary')
  return {
   retry(enabled){assert.equal(enabled,false);return this},
   abortSignal(signal){
    assert.ok(signal instanceof AbortSignal)
    calls.push(name)
    return typeof receipt==='function'?receipt(signal):Promise.resolve(receipt)
   },
  }
 }}
 globalThis[slot]={access:authorized?{ok:true,db}:{ok:false,status:403}}
 try{
  return {html:renderToStaticMarkup(await TicketSalesOverview({locale,events:knownEvents})),calls}
 }finally{delete globalThis[slot]}
}

test('ticket sales never presents an unacknowledged snapshot as confirmed zero or enables exports',async()=>{
 for(const [locale,[unavailable,empty,retry]] of Object.entries(messages)){
  for(const receipt of [{data:[]},{data:sources},{data:sources,error:false},{data:sources,error:0},{data:sources,error:' '},null,
   {data:sources,error:{code:'timeout',message:'fixture detail'}},ack([sources[0],sources[0]]),
   ack([{...sources[0],gross_cents:'1.5'}]),()=>Promise.reject(Error('fixture detail'))]){
   const {html,calls}=await render(locale,receipt)
   assert.ok(html.includes(unavailable),locale)
   assert.ok(html.includes('>'+retry+'</a>'),locale)
   assert.match(html,/href=""/)
   assert.ok(!html.includes(empty))
   assert.doesNotMatch(html,/Fixture event|\/api\/administration\/ticketing|fixture detail|front door/)
   assert.deepEqual(calls,['upt_ticket_sales_summary'])
  }
  const emptySnapshot=await render(locale,ack([]))
  assert.ok(emptySnapshot.html.includes(empty))
  assert.doesNotMatch(emptySnapshot.html,/href=""/)
  const skipped=await render(locale,ack(sources),{authorized:false})
  assert.deepEqual(skipped,{html:'',calls:[]})
 }
})

test('verified ticket sales retain exact whole-cent totals and export links during an independent catalogue outage',async()=>{
 for(const [locale,[,,retry,total]] of Object.entries(messages)){
  const {html,calls}=await render(locale,ack(sources))
  assert.ok(html.includes(total),locale)
  assert.match(html,/Fixture event/)
  assert.match(html,new RegExp(second))
  assert.match(html,/href="\/api\/administration\/ticketing\/event-summary"/)
  assert.match(html,/href="\/api\/administration\/ticketing\/export"/)
  assert.match(html,new RegExp('href="/api/administration/ticketing/export\\?event='+first+'"'))
  assert.match(html,new RegExp('href="/api/administration/ticketing/export\\?event='+second+'"'))
  assert.ok(!html.includes(retry))
  assert.deepEqual(calls,['upt_ticket_sales_summary'])
  const labelsMissing=await render(locale,ack(sources),{knownEvents:[]})
  assert.ok(labelsMissing.html.includes(total))
  assert.match(labelsMissing.html,/front door/)
  assert.doesNotMatch(labelsMissing.html,/Fixture event/)
 }
})

test('ticket sales keeps the same-page retry after a held signed read and ignores its late totals',async t=>{
 const started=Promise.withResolvers(),transport=Promise.withResolvers()
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const result=render('en',signal=>{started.resolve(signal);return transport.promise})
  const signal=await started.promise
  assert.equal(signal.aborted,false)
  t.mock.timers.tick(8000)
  const {html,calls}=await result
  assert.equal(signal.aborted,true)
  assert.match(html,/Sales overview unavailable/)
  assert.match(html,/href=""/)
  assert.doesNotMatch(html,/24\.95 EUR|\/api\/administration\/ticketing/)
  transport.resolve(ack(sources))
  await new Promise(setImmediate)
  assert.deepEqual(calls,['upt_ticket_sales_summary'])
  assert.doesNotMatch(html,/24\.95 EUR/)
 }finally{
  transport.resolve(ack([]))
  t.mock.timers.reset()
 }
})
