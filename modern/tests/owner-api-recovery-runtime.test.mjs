import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const base=new URL('../src/lib/owner-api.ts',import.meta.url).href
const slot=Symbol.for('upt.owner-api.fixture')
const state='globalThis[Symbol.for("upt.owner-api.fixture")]'
const hook=registerHooks({resolve(id,s,next){
 if(id==='./supabase'&&s.parentURL===base)
  return {url:'data:text/javascript,'+encodeURIComponent('export const supabase=()=>'+state+'.db'),shortCircuit:true}
 return next(id,s)
}})
const {protectedCandidateGet:get,protectedCandidatePost:post}=await import(base).finally(()=>hook.deregister())

const status='/api/v1/integrations/status', maker='/api/v1/god/diagnostics'
const start='/api/v1/integrations/oauth/start', finish='/api/v1/integrations/oauth/complete'
const okSession={data:{session:{access_token:'fixture-session-value'}},error:null}
function stub(t,{getSession=async()=>okSession,answer=()=>Response.json({ok:true})}={}){
 const previous=globalThis.fetch
 const calls=[]
 globalThis[slot]={db:{auth:{getSession}}}
 globalThis.fetch=async (path,options)=>{
  calls.push({path,options})
  return answer(path,options)
 }
 t.after(()=>{globalThis.fetch=previous;delete globalThis[slot]})
 return calls
}
test('overall deadline prevents a late authenticated fetch after session lookup stalls',async t=>{
 let complete
 const calls=stub(t,{getSession:()=>new Promise(resolve=>{complete=resolve})})
 const first=get(maker,{timeoutMs:20})
 // Release a stale session after the configured deadline, even when testing the older source.
 const later=setTimeout(()=>complete(okSession),55)
 try{
  await assert.rejects(first,{name:'TimeoutError'})
  await new Promise(resolve=>setTimeout(resolve,60))
  assert.deepEqual(calls,[])
 }finally{clearTimeout(later)}
})
test('streamed response size is capped even without Content-Length',async t=>{
 let cancelled=0
 const text='{"text":"'+('x'.repeat(46000))+'"}'
 const calls=stub(t,{answer:()=>{
  let written=false
  return new Response(new ReadableStream({
   pull(controller){
    if(written){controller.close();return}
    written=true
    controller.enqueue(new TextEncoder().encode(text))
   },
   cancel(){cancelled++},
  },{highWaterMark:0}))
 }})
 await assert.rejects(get(status),{message:'oversized_response'})
 await assert.rejects(post(start,{provider:'sumup'}),{message:'oversized_response'})
 assert.equal(calls.length,2)
 assert.equal(cancelled,2)
})
test('start and completion retain same-origin signed request rules and never replay',async t=>{
 const calls=stub(t,{answer:()=>new Response(null,{status:409})})
 await assert.rejects(post(start,{provider:'sumup'}),{message:'oauth_not_ready'})
 await assert.rejects(post(finish,{provider:'peppol',code:'fixture'}),{message:'oauth_not_ready'})
 assert.equal(calls.length,2)
 for(const {options} of calls){
  assert.equal(options.headers.Authorization,'Bearer fixture-session-value')
  assert.equal(options.method,'POST')
  assert.equal(options.credentials,'include')
  assert.equal(options.mode,'same-origin')
  assert.equal(options.redirect,'error')
  assert.equal(options.referrerPolicy,'no-referrer')
 }
})

test('explicit cancellation stops the response reader without replaying a signed status read',async t=>{
 const end=new AbortController()
 let ready,cancelled=0
 const started=new Promise(resolve=>{ready=resolve})
 const calls=stub(t,{answer:()=>new Response(new ReadableStream({
  pull(){ready()},
  cancel(){cancelled++},
 },{highWaterMark:0}))})
 const pending=get(status,{signal:end.signal})
 await started
 end.abort()
 await assert.rejects(pending,{name:'AbortError'})
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(cancelled,1)
 assert.equal(calls.length,1)
 assert.equal(calls[0].options.signal.aborted,true)
})

test('verified GET keeps the response private and distinguishes access from transport and bad payloads',async t=>{
 let payload=Response.json({configured:[]})
 const calls=stub(t,{answer:()=>payload})
 assert.deepEqual(await get(status),{configured:[]})
 assert.equal(calls[0].options.credentials,'omit')
 assert.equal(calls[0].options.cache,'no-store')
 for(const [newPayload,message] of [
  [new Response(null,{status:403}),'access_denied'],
  [new Response(null,{status:502}),'service_unavailable'],
  [Response.json([]),'invalid_response'],
  [new Response('not json'),'invalid_response'],
 ]){
  payload=newPayload
  await assert.rejects(get(status),{message})
 }
 assert.equal(calls.length,5)
})
