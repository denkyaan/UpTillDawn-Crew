import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../components/crew/use-private-chat-opening.ts',import.meta.url).href
const slot=Symbol.for('upt.private-chat-opening.runtime')
const loader=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===source){
  if(id==='react')return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(
   'const fixture=()=>globalThis[Symbol.for("upt.private-chat-opening.runtime")];'+
   'export const useRef=(...args)=>fixture().ref(...args), useState=(...args)=>fixture().state(...args), useLayoutEffect=(...args)=>fixture().effect(...args);')}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 }
 return next(id,ctx)
}})
const {usePrivateChatOpening: renderChatFixture}=await import(source).finally(()=>loader.deregister())

const alpha='09f9dab3-e767-4bab-9d83-ff54650143e2'
const beta='10f9dab3-e767-4bab-9d83-ff54650143e2'

function frame(t){
 let ref,state,cleanup,scope,commit
 const calls=[]
 globalThis[slot]={
  ref(initial){return ref??={current:initial}},
  state(initial){state??=initial;return [state,value=>{state=value}]},
  effect(fn,[next]){if(next!==scope)commit=()=>{cleanup?.();cleanup=fn();scope=next}},
 }
 function render(next=scope??'fixture-first'){
  const output=renderChatFixture(next)
  commit?.()
  commit=undefined
  return output
 }
 const callbacks={start:()=>calls.push('start'),opened:id=>calls.push(id),failed:()=>calls.push('failed')}
 t.after(()=>{cleanup?.();delete globalThis[slot]})
 return {render,callbacks,calls}
}

test('chat picker confirms only the active request and suppresses a duplicate click',async t=>{
 const f=frame(t)
 let finish
 const opening=f.render().open(()=>new Promise(resolve=>{finish=resolve}),f.callbacks)
 await Promise.resolve()
 assert.equal(f.render().pending,true)
 await f.render().open(()=>assert.fail('duplicate read'),f.callbacks)
 assert.deepEqual(f.calls,['start'])
 finish({data:alpha,error:null})
 await opening
 assert.deepEqual(f.calls,['start',alpha])
 assert.equal(f.render().pending,false)
})

test('changing recipient drops a late reply even when a new chat is already opening',async t=>{
 const f=frame(t)
 let oldSignal,finish
 const opening=f.render().open(signal=>{oldSignal=signal;return new Promise(resolve=>{finish=resolve})},f.callbacks)
 await Promise.resolve()
 const moved=f.render('fixture-second')
 assert.equal(moved.pending,false)
 assert.equal(oldSignal.aborted,true)
 const following=moved.open(async()=>({data:beta,error:null}),f.callbacks)
 finish({data:alpha,error:null})
 await Promise.all([opening,following])
 assert.deepEqual(f.calls,['start','start',beta])
 assert.equal(f.render().pending,false)
})

test('cancelling never navigates; an invalid current reply reports failure and allows retry',async t=>{
 const f=frame(t)
 let resolveLate
 const opening=f.render().open(()=>new Promise(resolve=>{resolveLate=resolve}),f.callbacks)
 await Promise.resolve()
 f.render().cancel()
 assert.equal(f.render().pending,false)
 resolveLate({data:alpha,error:null})
 await opening
 assert.deepEqual(f.calls,['start'])
 await f.render().open(async()=>({data:'/other-portal',error:null}),f.callbacks)
 assert.deepEqual(f.calls,['start','start','failed'])
 assert.equal(f.render().pending,false)
 await f.render().open(async()=>({data:alpha,error:null}),f.callbacks)
 assert.deepEqual(f.calls,['start','start','failed','start',alpha])
})
