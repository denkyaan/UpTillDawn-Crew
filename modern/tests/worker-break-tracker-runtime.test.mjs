import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import ts from 'typescript'

const url=new URL('../src/components/break-tracker.tsx',import.meta.url).href
const slot=Symbol.for('upt.break.tracker.fixture')
const state='globalThis[Symbol.for("upt.break.tracker.fixture")]'
const aliases={
 react:`export const useState=(...args)=>${state}.useState(...args);export const useRef=current=>useState({current})[0];export const useEffect=(...args)=>${state}.effects.push(args)`,
 '../lib/session':'export const useSession=()=>({identity:{id:"local-crew"}})',
 '../lib/use-locale':'export const useLocale=()=>({locale:'+state+'.locale})',
 '../lib/use-private-query':'export const usePrivateQuery=(uid,key,load)=>{const f='+state+';f.loads.set(key,[uid,load]);return f.replies.get(key)}',
 '../lib/break-operations':['ownSessionBreaks','ownSessionTimeSummary','startOwnBreak','stopOwnBreak'].map(name=>'export const '+name+'=(...args)=>'+state+'.call("'+name+'",args)').join('\n'),
 '../lib/operational-writes':'export const MIGRATION_WRITES_ENABLED=true',
}
const hook=registerHooks({
 resolve(id,context,next){
  if(context.parentURL!==url&&!context.parentURL?.endsWith("/components/data-ui.tsx"))return next(id,context)
  if(Object.hasOwn(aliases,id))return {url:'data:text/javascript,'+encodeURIComponent(aliases[id]),shortCircuit:true}
  if(!id.startsWith('.'))return next(id,context)
  return next(new URL(id+(id==='./data-ui'?'.tsx':'.ts'),url).href,context)
 },
 load(value,context,next){return value!==url&&!value.endsWith('/components/data-ui.tsx')?next(value,context):{
  format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(value),'utf8'),{compilerOptions:{
   target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
  }}).outputText,
 }},
})
const {default:BreakTracker}=await import(url).finally(()=>hook.deregister())
const copy={
 nl:['Pauze starten','Pauze stoppen','Verwerken…','Pauzehandeling bevestigd','Niet bevestigd','Pauzestatus vernieuwen','Pauzestatus kon niet worden geladen','Urenoverzicht kon niet worden geladen'],
 fr:['Commencer la pause','Terminer la pause','Traitement…','Action confirmée','Non confirmé','Actualiser le statut de la pause','Impossible de charger le statut de la pause','Impossible de charger le relevé des heures'],
 en:['Start break','End break','Processing…','Break action confirmed','Not confirmed','Refresh break status','Unable to load break status','Unable to load the work time summary'],
 de:['Pause beginnen','Pause beenden','Bearbeitung…','Pausenaktion vom Server bestätigt','Nicht bestätigt','Pausenstatus aktualisieren','Pausenstatus konnte nicht geladen werden','Arbeitszeitübersicht konnte nicht geladen werden'],
}
const session={id:'local-session',ended_at:null}
const recent={id:'local-break',started_at:'2032-01-03T19:00:00Z',ended_at:null}
function all(tree,predicate){
 if(Array.isArray(tree))return tree.flatMap(item=>all(item,predicate))
 if(!tree||typeof tree!=='object')return []
 return [...(predicate(tree)?[tree]:[]),...all(tree.props?.children,predicate)]
}
function fixture(t,locale,{breaks=[],breakError=null,summaryError=null,end=null}={}){
 const slots=[],effects=[],loads=new Map(),calls=[],refresh=[]
 const replies=new Map()
 const f={locale,effects,loads,replies,send:()=>Promise.resolve('receipt'),cursor:0,
  call(name,args){calls.push([name,...args]);return f.send()},
  useState(initial){
   const index=f.cursor++
   if(index===slots.length)slots.push(typeof initial==='function'?initial():initial)
   return [slots[index],value=>{slots[index]=typeof value==='function'?value(slots[index]):value}]
  },
 }
 const pause={loading:false,error:breakError,data:breaks,refresh:()=>refresh.push('breaks')}
 const summary={loading:false,error:summaryError,data:null,refresh:()=>refresh.push('summary')}
 replies.set('own-breaks:'+session.id,pause)
 replies.set('own-time-summary:'+session.id,summary)
 globalThis[slot]=f
 t.after(()=>delete globalThis[slot])
 const draw=()=>{f.cursor=0;return BreakTracker({session:{...session,ended_at:end}})}
 const action=(tree=draw())=>all(tree,x=>x.type==='button')[0]?.props
 const notice=()=>all(draw(),x=>x.type==='p'&&x.props.role==='status').map(x=>x.props.children).at(-1)
 return {f,draw,pause,summary,action,notice,calls,refresh}
}

for(const locale of Object.keys(copy))test('Worker break controls use one confirmed change per rapid activation, with local status and recovery in '+locale,async t=>{
 const [start,stop,busy,done,retry]=copy[locale]
 const x=fixture(t,locale)
 const pending=Promise.withResolvers()
 x.f.send=()=>pending.promise
 const button=x.action()
 assert.equal(button.children,start)
 button.onClick()
 button.onClick()
 assert.deepEqual(x.calls,[['startOwnBreak','local-session']])
 assert.equal(x.action().children,busy)
 assert.equal(x.action().disabled,true)
 assert.deepEqual(x.refresh,[])
 pending.resolve('receipt')
 await new Promise(setImmediate)
 assert.match(x.notice(),new RegExp(done))
 assert.deepEqual(x.refresh,['breaks','summary'])
 assert.equal(x.action().disabled,true,'wait for a fresh confirming read')
 x.action().onClick()
 assert.deepEqual(x.calls,[['startOwnBreak','local-session']])
 x.pause.data=[recent]
 x.f.send=()=>Promise.reject(Error('not acknowledged'))
 const stopping=x.action()
 assert.equal(stopping.children,stop)
 stopping.onClick();stopping.onClick()
 await new Promise(setImmediate)
 assert.deepEqual(x.calls,[['startOwnBreak','local-session'],['stopOwnBreak','local-break']])
 assert.match(x.notice(),new RegExp(retry))
 x.pause.data=[{...recent}]
 x.f.send=()=>Promise.resolve(null)
 x.action().onClick()
 await new Promise(setImmediate)
 assert.deepEqual(x.calls.at(-1),['stopOwnBreak','local-break'])
 assert.match(x.notice(),new RegExp(done))
 assert.deepEqual(x.refresh,['breaks','summary','breaks','summary','breaks','summary'])
})
for(const locale of Object.keys(copy))test('Worker break view localizes reads and keeps a same-screen refresh in '+locale,t=>{
 const [,,,,,refresh,breakError,summaryError]=copy[locale]
 const x=fixture(t,locale,{breakError:'request_failed',summaryError:'request_failed'})
 const view=x.draw()
 const refreshControl=all(view,el=>el.props?.label===refresh)[0]
 assert.ok(refreshControl,locale)
 refreshControl.props.onClick()
 assert.deepEqual(x.refresh,['breaks','summary'])
 const reads=all(view,el=>el.props?.error==='request_failed')
 assert.deepEqual(reads.map(x=>x.props.failureLabel),[breakError+'.',summaryError+'.'])
 assert.ok(reads.every(x=>typeof x.props.loadingLabel==='string'))
 assert.equal(x.action(view).disabled,true)
 x.action(view).onClick()
 assert.deepEqual(x.calls,[])
})

test('Worker break reminders pause in hidden views and the official time summary uses the active language',t=>{
 const x=fixture(t,'en',{breaks:[recent]})
 x.summary.data={gross_seconds:7200,break_seconds:4140,break_allowance_seconds:3600,excess_break_seconds:540,net_payable_seconds:6660}
 let now=Date.parse(recent.started_at),tick,cleared
 t.mock.method(Date,'now',()=>now)
 const previousWindow=Object.getOwnPropertyDescriptor(globalThis,'window'),previousDocument=Object.getOwnPropertyDescriptor(globalThis,'document')
 Object.defineProperty(globalThis,'window',{configurable:true,value:{setInterval(fn,period){assert.equal(period,60_000);tick=fn;return 77},clearInterval(id){cleared=id}}})
 const page={hidden:false}
 Object.defineProperty(globalThis,'document',{configurable:true,value:page})
 t.after(()=>{
  if(previousWindow)Object.defineProperty(globalThis,'window',previousWindow);else delete globalThis.window
  if(previousDocument)Object.defineProperty(globalThis,'document',previousDocument);else delete globalThis.document
 })
 const view=x.draw()
 const minutes=all(view,el=>el.type==='dd').map(el=>el.props.children)
 assert.deepEqual(minutes,['2h 00m','1h 09m','1h 00m','0h 09m','1h 51m'])
 const cleanup=x.f.effects[0][0]()
 assert.equal(typeof tick,'function')
 assert.equal(x.notice(),undefined)
 now+=55*60_000
 tick()
 assert.match(x.notice(),/5 minutes remain/)
 page.hidden=true
 now+=16*60_000
 tick()
 assert.match(x.notice(),/5 minutes remain/)
 page.hidden=false
 tick()
 assert.match(x.notice(),/exceeded 70 minutes/)
 cleanup()
 assert.equal(cleared,77)
})
