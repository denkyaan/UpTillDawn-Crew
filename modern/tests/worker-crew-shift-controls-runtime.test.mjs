import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import ts from 'typescript'

const url=new URL('../src/screens/crew.tsx',import.meta.url).href
const slot=Symbol.for('upt.crew.shift.controls.fixture')
const state='globalThis[Symbol.for("upt.crew.shift.controls.fixture")]'
const aliases={
 react:`export const useState=(...args)=>${state}.useState(...args);export const useRef=current=>useState({current})[0];
 export const useEffect=(...args)=>${state}.effects.push(args);export const Suspense=()=>null;export const lazy=()=>()=>null`,
 '../lib/session':'export const useSession=()=>({identity:{id:"local-crew"}})',
 '../lib/use-locale':`import {copy} from ${JSON.stringify(new URL('../src/shared/i18n.ts',import.meta.url).href)};
 export const useLocale=()=>{const {locale}=${state};return {locale,t:copy(locale)}}`,
 '../lib/use-private-query':'export const usePrivateQuery=(uid,key,load)=>{const f='+state+';f.loads.set(key,[uid,load]);return f.replies.get(key)}',
 '../lib/operational-reads':['ownShifts','ownCheckIns','ownCheckOuts','ownHours'].map(name=>'export const '+name+'=()=>'+state+'.reply.data').join('\n'),
 '../lib/operational-mutations':`export const writesAvailable=()=>${state}.writable;
 export const confirmOwnShift=(...args)=>${state}.write('confirm',args);
 export const declineOwnShift=(...args)=>${state}.write('decline',args)`,
 '../components/data-ui':'export const DataList=()=>null,Refresh=()=>null,Timestamp=()=>null,WhenLoading=()=>null',
 '../components/local-csv-export':'export const LocalCsvExport=()=>null',
}
const hook=registerHooks({
 resolve(id,context,next){
  if(context.parentURL!==url)return next(id,context)
  if(Object.hasOwn(aliases,id))return {url:'data:text/javascript,'+encodeURIComponent(aliases[id]),shortCircuit:true}
  return next(id.startsWith('../shared/')?new URL(id+'.ts',url).href:id,context)
 },
 load(value,context,next){return value!==url?next(value,context):{
  format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(value),'utf8'),{compilerOptions:{
   target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
  }}).outputText,
 }},
})
const {default:Crew}=await import(url).finally(()=>hook.deregister())
const when=Date.parse('2030-07-14T19:00:00Z')
const shift={id:'local-shift',event_id:'local-event',role_name:'Bar',scheduled_start:'2030-07-14T20:00:00Z',
 scheduled_end:'2030-07-14T23:00:00Z',response_status:'pending',status:'scheduled'}
function all(tree,predicate){
 if(Array.isArray(tree))return tree.flatMap(item=>all(item,predicate))
 if(!tree||typeof tree!=='object')return []
 return [...(predicate(tree)?[tree]:[]),...all(tree.props?.children,predicate)]
}
function fixture(t,locale='en'){
 const slots=new Map(),loads=new Map(),calls=[],effects=[]
 let active,cursor,now=when,refresh=0
 const reply={data:[{...shift}],loading:false,error:null,refresh(){refresh++}}
 const f={locale,reply,effects,loads,writable:true,replies:new Map([['own-shifts',reply]]),send:()=>Promise.resolve(),
  write(action,args){calls.push([action,...args]);return f.send()},
  useState(initial){
   const list=slots.get(active),i=cursor++
   if(i===list.length)list.push(typeof initial==='function'?initial():initial)
   return [list[i],value=>{list[i]=typeof value==='function'?value(list[i]):value}]
  },
 }
 const draw=(component,props)=>{
  active=component;cursor=0
  if(!slots.has(component))slots.set(component,[])
  return component(props)
 }
 globalThis[slot]=f
 t.after(()=>delete globalThis[slot])
 t.mock.method(Date,'now',()=>now)
 const screen=()=>draw(Crew,{})
 const plan=()=>{const x=all(screen(),html=>html.props?.uid==='local-crew')[0];return draw(x.type,x.props)}
 const find=(tag,predicate)=>all(plan(),x=>x.type===tag&&predicate(x.props))[0]?.props
 return {f,reply,calls,loads,plan,screen,find,refreshes:()=>refresh,setTime:value=>{now=Date.parse(value)}}
}

test('Worker confirms a current shift once, waits for new data, and does not send an expired shift action',async t=>{
 const x=fixture(t),pending=Promise.withResolvers()
 x.f.send=()=>pending.promise
 const confirm=()=>x.find('button',props=>props.children==='Confirm')
 const stale=confirm()
 assert.ok(stale)
 stale.onClick();stale.onClick()
 assert.deepEqual(x.calls,[['confirm','local-shift']])
 assert.equal(confirm().disabled,true)
 pending.resolve()
 await new Promise(setImmediate)
 assert.equal(x.refreshes(),1)
 assert.equal(confirm().disabled,true,'confirmation awaits a fresh read')
 x.reply.data=[{...shift,confirmed_at:'2030-07-14T19:01:00Z'}]
 assert.equal(confirm(),undefined)
 x.reply.data=[{...shift}]
 const beforeBoundary=confirm()
 x.setTime('2030-07-14T23:00:00.001Z')
 beforeBoundary.onClick()
 assert.deepEqual(x.calls,[['confirm','local-shift']])
 assert.equal(confirm(),undefined)
})

test('Worker decline keeps a valid draft after an uncertain result and allows only one action after fresh state',async t=>{
 const x=fixture(t)
 const button=label=>x.find('button',props=>props.children===label)
 button('Decline shift').onClick()
 const reason=()=>x.find('textarea',()=>true)
 const form=()=>x.find('form',()=>true)
 reason().onChange({target:{value:'   '}})
 assert.equal(button('Submit decline').disabled,true)
 form().onSubmit({preventDefault(){}})
 assert.deepEqual(x.calls,[])
 reason().onChange({target:{value:'Transport unavailable'}})
 const pending=Promise.withResolvers()
 x.f.send=()=>pending.promise
 const action=form().onSubmit
 action({preventDefault(){}});action({preventDefault(){}})
 assert.deepEqual(x.calls,[['decline','local-shift','Transport unavailable']])
 pending.reject(Error('connection interrupted'))
 await new Promise(setImmediate)
 assert.equal(reason().value,'Transport unavailable')
 assert.equal(button('Submit decline').disabled,true)
 assert.match(x.find('p',props=>props.role==='alert').children,/could not be saved/)
 assert.equal(x.refreshes(),1)
 x.reply.data=[{...shift}]
 x.f.send=async()=>{}
 form().onSubmit({preventDefault(){}})
 await new Promise(setImmediate)
 assert.deepEqual(x.calls,[['decline','local-shift','Transport unavailable'],['decline','local-shift','Transport unavailable']])
 assert.equal(reason(),undefined)
 assert.equal(x.refreshes(),2)
})

test('Worker keeps read-only, empty and unavailable shift states distinct without calling write controls',t=>{
 const x=fixture(t,'fr')
 const shiftButton=()=>x.find('button',props=>props.children==='Confirmer')
 assert.ok(shiftButton())
 x.f.writable=false
 assert.equal(shiftButton(),undefined)
 assert.match(x.find('p',p=>String(p.children).includes('lecture seule')).children,/lecture seule/)
 x.f.writable=true
 x.reply.data=[]
 assert.equal(x.find('button',props=>props.children==='Confirmer'),undefined)
 assert.equal(all(x.plan(),el=>el.props?.empty===true).length,1)
 x.reply.error='unavailable';x.reply.data=null
 assert.ok(all(x.plan(),el=>el.props?.error==='unavailable').length>=1)
 assert.deepEqual(x.calls,[])
})
