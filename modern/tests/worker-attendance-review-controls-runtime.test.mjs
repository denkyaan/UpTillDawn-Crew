import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import ts from 'typescript'

const url=new URL('../src/components/checkin-review.tsx',import.meta.url).href
const slot=Symbol.for('upt.attendance.review.controls.fixture')
const state='globalThis[Symbol.for("upt.attendance.review.controls.fixture")]'
const aliases={
 react:`export const useState=(...args)=>${state}.useState(...args);export const useRef=current=>useState({current})[0];
 export const useEffect=(...args)=>${state}.effects.push(args);export const Suspense=()=>null;export const lazy=()=>()=>null`,
 '../lib/session':'export const useSession=()=>({identity:{id:"local-crew"}})',
 '../lib/use-locale':`import {copy} from ${JSON.stringify(new URL('../src/shared/i18n.ts',import.meta.url).href)};
 export const useLocale=()=>{const {locale}=${state};return {locale,t:copy(locale)}}`,
 '../lib/use-private-query':'export const usePrivateQuery=(uid,key,load)=>{const f='+state+';f.loads.set(key,[uid,load]);return f.replies.get(key)}',
 '../lib/checkin-review':`export const pendingReviewCheckins=(...args)=>${state}.load('in',args);
 export const pendingReviewCheckouts=(...args)=>${state}.load('out',args);
 export const decideAllowedCheckin=(...args)=>${state}.write('in',args);
 export const decideAllowedCheckout=(...args)=>${state}.write('out',args)`,
 '../lib/operational-mutations':`export const writesAvailable=()=>${state}.writable;`,
 './data-ui':'export const DataList=()=>null,Refresh=()=>null,Timestamp=()=>null,WhenLoading=()=>null',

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
const {default:Review}=await import(url).finally(()=>hook.deregister())
function all(tree,predicate){
 if(Array.isArray(tree))return tree.flatMap(item=>all(item,predicate))
 if(!tree||typeof tree!=='object')return []
 return [...(predicate(tree)?[tree]:[]),...all(tree.props?.children,predicate)]
}
function fixture(t,locale='en',eventId='event'){
 const slots=new Map(),loads=new Map(),calls=[],reads=[],refreshes=[],effects=[]
 let active,cursor
 const record={id:'attendance-in',user_id:'another-volunteer',requested_at:'2030-07-14T19:00:00Z',early_reason:'Briefing'}
 const make=(key,data)=>({data,loading:false,error:null,refresh(){refreshes.push(key)}})
 const r=make('in',[record]),o=make('out',[{id:'attendance-out',user_id:'another-volunteer',reviewer_kind:'admin'}])
 const scope=eventId||'admin'
 const f={locale,effects,loads,writable:true,replies:new Map([['pending-checkins:'+scope,r],['pending-checkouts:'+scope,o]]),
  load(kind,args){reads.push([kind,...args]);return Promise.resolve([])},
  send:()=>Promise.resolve(),write(kind,args){calls.push([kind,...args]);return f.send()},
  useState(initial){
   const list=slots.get(active),i=cursor++
   if(i===list.length)list.push(typeof initial==='function'?initial():initial)
   return [list[i],value=>{list[i]=typeof value==='function'?value(list[i]):value}]
  },
 }
 const draw=(key,component,props)=>{
  active=key;cursor=0
  if(!slots.has(key))slots.set(key,[])
  return component(props)
 }
 globalThis[slot]=f
 t.after(()=>delete globalThis[slot])
 const screen=()=>draw('screen',Review,{eventId})
 const row=kind=>{
  const x=all(screen(),html=>html.props?.kind===kind)[0]
  return x&&draw(x.props.row.id,x.type,x.props)
 }
 const entries=(kind,tag)=>all(row(kind),x=>x.type===tag).map(x=>x.props)
 const click=(kind,index)=>entries(kind,'button')[index]
 return {f,r,o,loads,calls,reads,refreshes,entries,click,screen,row}
}

test('Worker reviews a check-in once through double click and refreshes only the corresponding list',async t=>{
 const x=fixture(t),pending=Promise.withResolvers()
 x.f.send=()=>pending.promise
 const stale=x.click('in',0)
 assert.ok(stale)
 stale.onClick();stale.onClick()
 assert.deepEqual(x.calls,[['in','attendance-in',true,'']])
 assert.equal(x.click('in',0).disabled,true)
 assert.equal(x.click('out',0).disabled,false)
 pending.resolve()
 await new Promise(setImmediate)
 assert.deepEqual(x.refreshes,['in'])
 assert.equal(x.entries('in','button').length,0)
 assert.equal(x.entries('in','p').some(p=>p.role==='status'),true)
 stale.onClick()
 assert.equal(x.calls.length,1)
})

test('Worker rejects a checkout only with a valid reason, retains the draft on failure, and retries explicitly',async t=>{
 const x=fixture(t,'fr')
 x.click('out',1).onClick()
 const reason=()=>x.entries('out','textarea')[0]
 const submit=()=>x.entries('out','form')[0].onSubmit
 reason().onChange({target:{value:'   '}})
 assert.equal(x.click('out',2).disabled,true)
 submit()({preventDefault(){}})
 assert.deepEqual(x.calls,[])
 reason().onChange({target:{value:'  Heure à rectifier  '}})
 const pending=Promise.withResolvers()
 x.f.send=()=>pending.promise
 const stale=submit()
 stale({preventDefault(){}});stale({preventDefault(){}})
 assert.equal(reason().disabled,true)
 assert.deepEqual(x.calls,[['out','attendance-out',false,'Heure à rectifier']])
 pending.reject(Error('connection interrupted'))
 await new Promise(setImmediate)
 assert.equal(reason().value,'  Heure à rectifier  ')
 assert.equal(x.entries('out','p').some(p=>p.role==='alert'),true)
 assert.deepEqual(x.refreshes,[])
 x.f.send=async()=>{}
 submit()({preventDefault(){}})
 await new Promise(setImmediate)
 assert.equal(reason(),undefined)
 assert.deepEqual(x.refreshes,['out'])
 assert.equal(x.calls.length,2)
})

test('Worker review distinguishes read-only and own rows from empty and unavailable attendance lists',async t=>{
 const x=fixture(t,'de')
 const screen=x.screen()
 const signal=new AbortController().signal
 for(const [key,[uid,load]] of x.loads){
  assert.equal(uid,'local-crew')
  assert.match(key,/^pending-check(?:ins|outs):event$/)
  await load(signal)
 }
 assert.deepEqual(x.reads,[['in','event',signal],['out','event',signal]])
 assert.equal(all(screen,v=>v.props?.loading===false).length,2)
 x.f.writable=false
 assert.equal(x.entries('in','button').length,0)
 assert.equal(x.entries('out','button').length,0)
 x.f.writable=true
 x.r.data=[{...x.r.data[0],user_id:'local-crew'}]
 assert.equal(x.entries('in','button').length,0)
 x.r.data=[];x.o.error='request_failed';x.o.data=null
 assert.ok(all(x.screen(),v=>v.props?.error==='request_failed').length)
 assert.equal(x.row('in'),undefined)
 assert.deepEqual(x.calls,[])
})


test('Worker administrator reviews all events, keeps an interrupted check-in refusal, and refreshes only after success',async t=>{
 const x=fixture(t,'nl',null)
 const initial=x.screen(),signal=new AbortController().signal
 assert.deepEqual([...x.loads.keys()],['pending-checkins:admin','pending-checkouts:admin'])
 for(const [,load] of x.loads.values())await load(signal)
 assert.deepEqual(x.reads,[['in',null,signal],['out',null,signal]])
 const refresh=all(initial,node=>typeof node.props?.onClick==='function')
 refresh[1].props.onClick()
 assert.deepEqual(x.refreshes,['out'])

 x.click('in',1).onClick()
 const setReason=value=>x.entries('in','textarea')[0].onChange({target:{value}})
 const submit=()=>x.entries('in','form')[0].onSubmit({preventDefault(){}})
 setReason('x'.repeat(501));submit()
 assert.deepEqual(x.calls,[])
 setReason('  Andere shift  ')
 x.f.send=()=>Promise.reject(Error('connection interrupted'))
 submit()
 await new Promise(setImmediate)
 assert.deepEqual(x.calls,[['in','attendance-in',false,'Andere shift']])
 assert.ok(x.entries('in','p').some(p=>p.role==='alert'))
 assert.equal(x.entries('in','textarea')[0].value,'  Andere shift  ')
 assert.deepEqual(x.refreshes,['out'])
 assert.equal(x.click('out',0).disabled,false)
 x.f.writable=false
 assert.equal(x.entries('in','button').length,0)
 x.f.writable=true
 x.f.send=async()=>{}
 submit()
 await new Promise(setImmediate)
 assert.deepEqual(x.calls,[['in','attendance-in',false,'Andere shift'],['in','attendance-in',false,'Andere shift']])
 assert.deepEqual(x.refreshes,['out','in'])
 assert.equal(x.entries('in','textarea').length,0)
 assert.ok(x.entries('in','p').some(p=>p.role==='status'))
})
