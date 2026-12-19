import {registerHooks} from 'node:module'
import test from 'node:test'
import assert from 'node:assert/strict'
import {encode} from '../../lib/migration/wire.ts'

const moduleUrl=new URL('../src/original/transport.ts',import.meta.url).href
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===moduleUrl&&id==='../../../lib/migration/wire')return next(id+'.ts',context)
 return next(id,context)
}})
const {invokeOriginalAction}=await import(moduleUrl).finally(()=>hook.deregister())

test('original action refreshes only after it decodes a returned receipt and never resends',async t=>{
 const events=new EventTarget()
 const previousWindow=Object.getOwnPropertyDescriptor(globalThis,'window')
 Object.defineProperty(globalThis,'window',{value:events,configurable:true})
 t.after(()=>previousWindow?Object.defineProperty(globalThis,'window',previousWindow):Reflect.deleteProperty(globalThis,'window'))
 const seen=[]
 events.addEventListener('upt-source-refresh',()=>seen.push('refresh'))
 events.addEventListener('upt-source-navigate',event=>seen.push(event.detail))
 let calls=0,status=200,body={value:['malformed'],refresh:true}
 t.mock.method(globalThis,'fetch',async(path,options)=>{
  calls++
  assert.equal(path,'/api/migration/actions')
  assert.equal(options.method,'POST')
  assert.equal(options.credentials,'same-origin')
  return Response.json(body,{status})
 })
 await assert.rejects(invokeOriginalAction('fixture#save',[]),error=>error.cause==='crew_confirmation_unconfirmed')
 assert.deepEqual(seen,[],'an unreadable receipt is not a successful save')
 body={value:encode({saved:true},new FormData()),refresh:true}
 assert.deepEqual(await invokeOriginalAction('fixture#save',[]),{saved:true})
 assert.deepEqual(seen,['refresh'])
 body={value:encode({code:'draft_unconfirmed'},new FormData()),refresh:false}
 assert.deepEqual(await invokeOriginalAction('fixture#save',[]),{code:'draft_unconfirmed'})
 assert.deepEqual(seen,['refresh'])
 body={redirect:'/events'}
 assert.equal(await invokeOriginalAction('fixture#save',[]),undefined)
 assert.deepEqual(seen,['refresh','/events'])
 status=503
 body={error:'Sessie tijdelijk niet beschikbaar.',code:'session_unavailable'}
 await assert.rejects(invokeOriginalAction('fixture#save',[]),error=>error.cause==='session_unavailable')
 assert.deepEqual(seen,['refresh','/events'])
 assert.equal(calls,5,'one request per explicitly invoked action')
})

test('interrupted or inconsistent action replies never navigate, refresh or replay',async t=>{
 const events=new EventTarget()
 const previousWindow=Object.getOwnPropertyDescriptor(globalThis,'window')
 Object.defineProperty(globalThis,'window',{value:events,configurable:true})
 t.after(()=>previousWindow?Object.defineProperty(globalThis,'window',previousWindow):Reflect.deleteProperty(globalThis,'window'))
 const seen=[]
 events.addEventListener('upt-source-refresh',()=>seen.push('refresh'))
 events.addEventListener('upt-source-navigate',()=>seen.push('navigate'))
 const attempts=[
  ()=>Promise.reject(Error('fixture transport disconnected')),
  ()=>new Response('<html>gateway fixture</html>',{status:502}),
  ()=>Response.json(null),
  ()=>Response.json([]),
  ()=>Response.json({refresh:true}),
  ()=>Response.json({value:['undefined'],refresh:'true'}),
  ()=>Response.json({redirect:'/events',error:'fixture failure'}),
  ()=>Response.json({redirect:'/events',value:['undefined'],refresh:true}),
  ()=>Response.json({redirect:9,value:['undefined'],refresh:true}),
  ()=>Response.json({value:['undefined'],refresh:true,code:'action_failed'}),
 ]
 let n=0
 t.mock.method(globalThis,'fetch',async()=>attempts[n++]())
 for(let i=0;i<attempts.length;i++){
  await assert.rejects(invokeOriginalAction('fixture#save',[]),error=>error.cause==='crew_confirmation_unconfirmed')
  assert.deepEqual(seen,[])
  assert.equal(n,i+1)
 }
})
