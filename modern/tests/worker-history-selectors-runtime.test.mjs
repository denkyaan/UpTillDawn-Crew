import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import ts from 'typescript'

const url=new URL('../src/components/history-panel.tsx',import.meta.url).href
const slot=Symbol.for('upt.history.selectors.fixture')
const state='globalThis[Symbol.for("upt.history.selectors.fixture")]'
const definitions=[
 ['my-timesheets','ownTimesheets','mijn-timesheets.csv','Mijn timesheets',true],
 ['time-reviews','ownTimeReviews','mijn-uurcorrecties.csv','Mijn uurcorrectieaanvragen',true],
 ['sales','allowedSales','verkooptransacties.csv','Verkooptransacties',false],
 ['issued-items','allowedInventoryIssues','mijn-materiaaluitleen.csv','Mijn materiaaluitleen',true],
 ['settlements','allowedSettlements','mijn-teruggaven.csv','Materiaalteruggaven',true],
 ['movements','allowedMovements','voorraadbewegingen.csv','Inventarisbewegingen',false],
 ['ticket-imports','adminTicketImports','ticketimports.csv','Ticketimports',false],
 ['ticket-sales','adminTicketSales','ticketverkopen.csv','Ticketverkopen',false],
 ['contracts','adminContractSignatures','contractstatussen.csv','Contractondertekeningen',false],
 ['admin-timesheets','adminTimesheets','personeelstimesheets.csv','Personeelstimesheets',false],
]
const aliases={
 react:'export const useRef=current=>({current});export const useState=initial=>[initial,()=>{}]',
 '../lib/session':'export const useSession=()=>({identity:{id:"local-crew"}})',
 '../lib/use-locale':'export const useLocale=()=>({locale:"nl"})',
 '../lib/use-private-query':'export const usePrivateQuery=(uid,key,load)=>{const f='+state+';f.source=[uid,key,load];return f.reply}',
 '../lib/extended-reads':definitions.map(([,reader])=>'export const '+reader+'=(...args)=>{'+state+'.reads.push(["'+reader+'",...args]);return []}').join('\n'),
 '../lib/export-csv':'export const downloadCsv=(...args)=>'+state+'.downloads.push(args)',
 './data-ui':'export const DataList=()=>null, Refresh=()=>null, Timestamp=()=>null, WhenLoading=()=>null',
}
const hook=registerHooks({
 resolve(id,context,next){return context.parentURL===url&&Object.hasOwn(aliases,id)?{url:'data:text/javascript,'+encodeURIComponent(aliases[id]),shortCircuit:true}:next(id,context)},
 load(value,context,next){return value===url?{format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(value),'utf8'),{compilerOptions:{
  target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
 }}).outputText}:next(value,context)},
})
const {default:HistoryPanel}=await import(url)
test.after(()=>hook.deregister())

function find(tree,predicate){
 if(Array.isArray(tree))return tree.map(x=>find(x,predicate)).find(Boolean)
 if(tree&&typeof tree==='object'){
  if(predicate(tree))return tree
  return find(tree.props?.children,predicate)
 }
}

test('every history tab reads and exports only its own dataset, and excludes stale incomplete reads',async()=>{
 const signal=new AbortController().signal
 for(const [kind,reader,filename,title,own] of definitions){
  const row={title:'Fixture '+kind,subtitle:'Local detail',status:'completed',when:'2026-03-01T10:00:00Z'}
  const f={downloads:[],reads:[],reply:{loading:false,error:null,data:[row]}}
  globalThis[slot]=f
  try{
   const render=()=>HistoryPanel({kind})
   const tree=render()
   assert.equal(find(tree,x=>x.type==='h2').props.children,title)
   const [uid,key,load]=f.source
   assert.equal(uid,'local-crew')
   assert.equal(key,'history:'+kind)
   assert.deepEqual(await load(signal),[])
   assert.deepEqual(f.reads,[[reader,...(own?['local-crew']:[]),signal]])
   const button=tree=>find(tree,x=>x.type==='button'&&typeof x.props.onClick==='function')
   button(tree).props.onClick();button(tree).props.onClick()
   await new Promise(setImmediate)
   assert.deepEqual(f.downloads,[[filename,['Onderwerp','Details','Status','Datum'],[[row.title,row.subtitle,row.status,row.when]]]])
   for(const reply of [{loading:true,error:null,data:[row]},{loading:false,error:'read_failed',data:[row]},{loading:false,error:null,data:[]}]){
    f.reply=reply
    const action=button(render())
    assert.equal(action.props.disabled,true)
    action.props.onClick()
   }
   await new Promise(setImmediate)
   assert.equal(f.downloads.length,1)
  }finally{delete globalThis[slot]}
 }
})
