import test from 'node:test'
import assert from 'node:assert/strict'
import {encode} from '../../lib/migration/wire.ts'
import {crewConfirmationCopy} from '../../lib/crew/crew-confirmation-copy.ts'
import {activeUiLocale} from '../../lib/locale-preferences.ts'

import {invokeOriginalAction,invokeOriginalRead} from '../src/original/transport.ts'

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

for(const [stage,action,limit,actionId='fixture#save'] of [
 ['transport',true,45000],['receipt',true,45000],['attachment',true,120000],
 ['transport',false,12000],['receipt',false,12000],
 ['transport',true,12000,'lib/actions/guestlist.ts#updateGuestlistEntry'],
 ['receipt',true,12000,'lib/actions/guestlist.ts#removeGuestlistEntry'],
 ['transport',true,16000,'app/(app)/portals/administration/modules/artists/[id]/agreement/page.tsx#saveTerms'],
 ['receipt',true,16000,'app/(app)/portals/administration/modules/artists/[id]/agreement/page.tsx#snapshotAgreement'],
 ['receipt',true,16000,'app/(app)/portals/administration/modules/artists/[id]/agreement/page.tsx#approveAgreement'],
 ['transport',true,16000,'app/(app)/portals/administration/modules/artists/[id]/agreement/page.tsx#prepareSignature'],
 ['receipt',true,16000,'app/(app)/portals/administration/modules/artists/[id]/agreement/page.tsx#cancelSignaturePreparation'],
 ['receipt',true,8500,'app/(app)/portals/administration/modules/artists/[id]/agreement/page.tsx#refreshSigning'],
])test('original '+(action?'action':'view')+' handles a held '+stage+' without accepting a late receipt ('+actionId+')',async t=>{
 const events=new EventTarget(),previousWindow=Object.getOwnPropertyDescriptor(globalThis,'window')
 Object.defineProperty(globalThis,'window',{value:events,configurable:true})
 t.after(()=>previousWindow?Object.defineProperty(globalThis,'window',previousWindow):Reflect.deleteProperty(globalThis,'window'))
 const seen=[],entered=Promise.withResolvers(),reply=Promise.withResolvers()
 events.addEventListener('upt-source-refresh',()=>seen.push('refresh'))
 events.addEventListener('upt-source-navigate',()=>seen.push('navigate'))
 const receipt={value:encode({saved:true},new FormData()),refresh:true}
 let calls=0
 t.mock.method(globalThis,'fetch',async(_path,options)=>{
  calls++
  if(stage==='receipt')return {ok:true,json:()=>{entered.resolve(options.signal);return reply.promise.then(()=>receipt)}}
  entered.resolve(options.signal)
  return reply.promise.then(()=>Response.json(receipt))
 })
 t.mock.timers.enable({apis:['setTimeout']})
 const args=stage==='attachment'?[new File(['fixture'],'sample.txt')]:[]
 let outcome
 const pending=action?invokeOriginalAction(actionId,args):invokeOriginalRead('artist-signing-preflight',args)
 const completed=pending.then(()=>{outcome='unexpected success'},error=>{outcome=error})
 try{
  const signal=await entered.promise
  t.mock.timers.tick(limit-1)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(outcome,undefined)
  t.mock.timers.tick(1)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(outcome?.message,action?crewConfirmationCopy[activeUiLocale()]:'De gegevens konden niet worden geladen.')
  if(action)assert.equal(outcome.cause,'crew_confirmation_unconfirmed')
  assert.equal(signal.aborted,true)
 }finally{reply.resolve();await completed;t.mock.timers.reset()}
 assert.equal(calls,1)
 assert.deepEqual(seen,[])
})

test('verified external readiness makes only one bounded delayed retry; other reads never replay',async t=>{
 const deadline=[]
 let calls=0
 t.mock.method(globalThis,'fetch',async(_route,options)=>{
  deadline.push(options.signal)
  calls++
  return calls===1?Response.json({}, {status:503}):Response.json({value:{available:true}})
 })
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const p=invokeOriginalRead('external-services-view',[])
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(calls,1)
  t.mock.timers.tick(1799)
  assert.equal(calls,1)
  t.mock.timers.tick(1)
  assert.deepEqual(await p,{available:true})
  assert.equal(calls,2)
  assert.equal(deadline[0],deadline[1])
  calls=0
  await assert.rejects(invokeOriginalRead('signing-connection',[]),/gegevens konden niet worden geladen/)
  assert.equal(calls,1)
 }finally{t.mock.timers.reset()}
})

test('original readiness releases the previous body before its only retry and accepts false',async t=>{
 let requests=0,cancels=0
 t.mock.method(globalThis,'fetch',async()=>{
  if(++requests===1)return new Response(new ReadableStream({cancel(){cancels++}}),{status:503})
  return Response.json({value:false})
 })
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const result=invokeOriginalRead('external-services-view',[])
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(requests,1)
  t.mock.timers.tick(1800)
  assert.equal(await result,false)
  assert.equal(requests,2)
  assert.equal(cancels,1,'an unused gateway body must not occupy an open transport after retry')
 }finally{t.mock.timers.reset()}
})

test('original read discards denied bodies and cannot confirm a contradictory error receipt',async t=>{
 let requests=0,cancels=0
 t.mock.method(globalThis,'fetch',async()=>{
  if(++requests===1)return new Response(new ReadableStream({cancel(){cancels++}}),{status:403})
  if(requests===2)return Response.json({value:[],error:'view_data_unavailable'})
  return Response.json({value:{data:null,error:{message:'God Mode-gegevens niet beschikbaar'}}})
 })
 await assert.rejects(invokeOriginalRead('external-services-view',[]),/gegevens konden niet worden geladen/)
 assert.equal(requests,1)
 await assert.rejects(invokeOriginalRead('external-services-view',[]),/gegevens konden niet worden geladen/)
 assert.deepEqual(await invokeOriginalRead('god-view-rpc',[]),{data:null,error:{message:'God Mode-gegevens niet beschikbaar'}})
 assert.equal(requests,3)
 assert.equal(cancels,1)
})

test('original readiness releases a transport that ignores its deadline without replaying',async t=>{
 const reply=Promise.withResolvers()
 let cancels=0,requests=0
 t.mock.method(globalThis,'fetch',()=>{requests++;return reply.promise})
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const p=assert.rejects(invokeOriginalRead('external-services-view',[]),/gegevens konden niet worden geladen/)
  await new Promise(resolve=>setImmediate(resolve))
  t.mock.timers.tick(12000)
  await p
  reply.resolve(new Response(new ReadableStream({cancel(){cancels++}}),{status:503}))
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(requests,1)
  assert.equal(cancels,1)
 }finally{t.mock.timers.reset()}
})
