import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const sources=Object.fromEntries(['use-read','use-private-query'].map(name=>[name,new URL('../src/lib/'+name+'.ts',import.meta.url).href]))
const boundary=Symbol.for('upt.read-hooks.runtime')
const fixture=(contents)=>({url:'data:text/javascript,'+encodeURIComponent(contents),shortCircuit:true})
const hook=registerHooks({resolve(id,ctx,next){
 if(Object.values(sources).includes(ctx.parentURL)){
  if(id==='react')return fixture('const f=()=>globalThis[Symbol.for("upt.read-hooks.runtime")];export const useRef=(...args)=>f().ref(...args),useState=(...args)=>f().state(...args),useEffect=(...args)=>f().effect(...args);')
  if(id==='./local-cache')return fixture('const f=()=>globalThis[Symbol.for("upt.read-hooks.runtime")];export const readSnapshot=(...args)=>f().readSnapshot(...args),writeSnapshot=(...args)=>f().writeSnapshot(...args);')
  if(id==='./request-budget')return next(new URL(id+'.ts',ctx.parentURL).href,ctx)
 }
 return next(id,ctx)
}})
const [{useRead},{usePrivateQuery}]=await Promise.all(Object.values(sources).map(url=>import(url))).finally(()=>hook.deregister())
const flush=()=>new Promise(resolve=>setImmediate(resolve))
const waiting=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});return {promise,resolve,reject}}
function mount(t,render,{readSnapshot=async()=>null,writeSnapshot=async()=>{}}={}){
 let cursor=0,effect,cleanup,queued
 const values=[]
 globalThis[boundary]={
  readSnapshot,writeSnapshot,
  ref(initial){const i=cursor++;return values[i]??={current:initial}},
  state(initial){const i=cursor++;if(!(i in values))values[i]=initial;return [values[i],value=>{values[i]=typeof value==='function'?value(values[i]):value}]},
  effect(fn,keys){if(!effect||keys.some((key,i)=>!Object.is(key,effect[i]))){effect=keys;queued=fn}},
 }
 function commit(){if(queued){const next=queued;queued=undefined;cleanup?.();cleanup=next()}}
 function unmount(){cleanup?.();cleanup=undefined}
 t.after(()=>{unmount();delete globalThis[boundary]})
 return {commit,unmount,paint(...args){cursor=0;return render(...args)}}
}

test('cached events stay marked stale after a failed read and refresh stores only the live result',async t=>{
 const first=waiting(),second=waiting(),cache=waiting(),written=[]
 let calls=0
 const load=()=>++calls===1?first.promise:second.promise
 const f=mount(t,useRead,{readSnapshot:()=>cache.promise,writeSnapshot:async(...value)=>{written.push(value)}})
 const view=()=>f.paint('viewer-a','events',load)
 assert.equal(view().loading,true);f.commit()
 cache.resolve(['saved event']);await flush()
 assert.deepEqual(view().data,['saved event'])
 assert.equal(view().stale,true)
 first.reject(Error('offline'));await flush()
 assert.equal(view().loading,false)
 assert.equal(view().error,'data_unavailable')
 assert.deepEqual(view().data,['saved event'])
 assert.deepEqual(written,[])
 view().refresh();view();f.commit()
 second.resolve(['live event']);await flush()
 assert.equal(view().stale,false);assert.equal(view().error,null)
 assert.deepEqual(view().data,['live event'])
 assert.deepEqual(written,[['viewer-a','events',['live event']]])
})

test('changing account immediately hides cached tasks and rejects late responses from the previous account',async t=>{
 const a=waiting(),b=waiting(),oldCache=waiting(),freshCache=waiting(),written=[]
 let signalA
 const f=mount(t,useRead,{readSnapshot:id=>id==='a'?oldCache.promise:freshCache.promise,writeSnapshot:async(...value)=>{written.push(value);throw Error('cache write failed')}})
 const left=()=>f.paint('a','tasks',signal=>{signalA=signal;return a.promise})
 const right=()=>f.paint('b','tasks',()=>b.promise)
 left();f.commit();await flush()
 assert.equal(right().data,null);assert.equal(right().loading,true)
 f.commit();assert.equal(signalA.aborted,true)
 oldCache.resolve(['other account']);a.resolve(['other account online']);freshCache.reject(Error('cache blocked'));await flush()
 assert.equal(right().data,null)
 b.resolve(['current account']);await flush()
 assert.deepEqual(right().data,['current account'])
 assert.deepEqual(written,[['b','tasks',['current account']]])
})

test('private data never reads a snapshot and account/scope switches hide previously confirmed results before effects',async t=>{
 const next=waiting(),cacheCalls=[]
 const record=()=>{cacheCalls.push(true);throw Error('private data may not use cache')}
 const f=mount(t,usePrivateQuery,{readSnapshot:record,writeSnapshot:record})
 const old=()=>f.paint('a','payroll',async()=>['private document'])
 let signal
 const fresh=()=>f.paint('b','payroll',s=>{signal=s;return next.promise})
 old();f.commit();await flush()
 assert.deepEqual(old().data,['private document'])
 assert.equal(fresh().data,null);assert.equal(fresh().loading,true)
 f.commit();await flush();f.unmount();assert.equal(signal.aborted,true)
 next.resolve(['discarded after leaving']);await flush()
 assert.equal(fresh().data,null);assert.deepEqual(cacheCalls,[])
})

test('a private read timeout exposes recovery without replay and explicit retry returns the new response',async t=>{
 // Shorten the timer only; exercise the real request queue and abort path.
 const previous=globalThis.setTimeout
 globalThis.setTimeout=(fn,ms,...args)=>previous(fn,ms===12000?15:ms,...args)
 t.after(()=>{globalThis.setTimeout=previous})
 const stall=waiting()
 let calls=0,signal
 const load=s=>{calls++;signal=s;return calls===1?stall.promise:Promise.resolve(['confirmed'])}
 const f=mount(t,usePrivateQuery)
 const view=()=>f.paint('current','check-ins',load)
 view();f.commit();await new Promise(resolve=>previous(resolve,25))
 assert.equal(signal.aborted,true);assert.equal(view().error,'request_failed')
 assert.equal(view().loading,false);assert.equal(view().data,null);assert.equal(calls,1)
 stall.resolve(['too late']);await flush()
 assert.equal(view().data,null)
 view().refresh();view();f.commit();await flush()
 assert.equal(calls,2);assert.equal(view().error,null);assert.deepEqual(view().data,['confirmed'])
})
