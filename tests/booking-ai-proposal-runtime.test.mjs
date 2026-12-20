import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {nativeBookingNotesProposal} from '../modern/src/api/native-final-ai-assistants.ts'

const source=new URL('../app/api/administration/assistant/booking-notes/propose/route.ts',import.meta.url).href
const slot=Symbol.for('upt.booking.notes.proposal.fixture')
const doubles={
 '@opennextjs/cloudflare':'getCloudflareContext',
 '@/lib/actions/auth':'getCurrentUser',
 '@/lib/supabase/crew-server':'createClient',
}
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===source){
  if(doubles[id])return {shortCircuit:true,url:'data:text/javascript,'+
   encodeURIComponent('export const '+doubles[id]+'=(...args)=>globalThis[Symbol.for("upt.booking.notes.proposal.fixture")].'+doubles[id]+'(...args)')}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 }
 return next(id,ctx)
}})
const {POST}=await import(source).finally(()=>hook.deregister())

const id=n=>'a5000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [bookingId,otherId,actorId]=[1,2,3].map(id)
const origin='https://office.fixture.invalid'
const line='[2026-03-17T20:00:00Z] [follow_up] ['+actorId+'] Local communication fixture'
const current='Stage door on the left.'
const expectedNotes=current+'\n'+line
const booking={id:bookingId,status:'confirmed',internal_notes:expectedNotes}
const newNotes='Use the left-hand stage door.'
const request=(changes={})=>new Request(origin+'/api/administration/assistant/booking-notes/propose',{
 method:'POST',headers:{Origin:origin,'Content-Type':'application/json','Sec-Fetch-Site':'same-origin'},
 body:JSON.stringify({bookingId,expectedNotes,instruction:'Summarize the access instructions.',locale:'en',...changes}),
})
function fixture(t,opts={}){
 const reads=[],prompts=[],signals=[]
 const db={from(table){
  assert.equal(table,'admin_artist_bookings')
  const q={select(fields){assert.match(fields,/status,internal_notes$/);return q},
   eq(k,v){assert.equal(k,'id');reads.push(v);return q},
   retry:(value)=>{assert.equal(value,false);return q},
   abortSignal:(signal)=>{assert.ok(signal instanceof AbortSignal);signals.push(signal);return q},
   async maybeSingle(){
    const scope=reads.length===1?'first':'latest'
    if(opts.waitOn===scope)await opts.waitForRead(signals.at(-1))
    return {data:Object.hasOwn(opts,scope)?opts[scope]:booking,...(opts.missingReceipt===scope?{}:{error:opts[scope+'Error']??null})}
   }}
  return q
 }}
 const ai={run:async(_model,input)=>{
  prompts.push(input.messages)
  if(opts.work)await opts.work()
  if(opts.issue)throw opts.issue
  return {response:Object.hasOwn(opts,'output')?opts.output:JSON.stringify({notes:opts.text??newNotes})}
 }}
 const effective=opts.disabled?undefined:ai
 globalThis[slot]={
  getCurrentUser:async()=>({id:actorId,approved:true,isAdmin:true}),
  createClient:async()=>db,
  getCloudflareContext:()=>({env:{AI:effective}}),
 }
 t.after(()=>delete globalThis[slot])
 return {db,ai:effective,reads,prompts,signals}
}
const expectError=async(response,status,error)=>{
 assert.equal(response.status,status)
 assert.deepEqual(await response.json(),{error})
}
for(const [runtime,run] of [
 ['Next',(_f,r)=>POST(r)],
 ['Main Worker',(f,r)=>nativeBookingNotesProposal(f.db,r,f.ai)],
]){
 test(runtime+' sends valid long multilingual notes to the proposal model',async t=>{
  const notes='€'.repeat(2800)+' Accès à la scène.'
  const selected={...booking,internal_notes:notes}
  const f=fixture(t,{first:selected,latest:selected})
  const response=await run(f,request({locale:'fr',expectedNotes:notes}))
  assert.equal(response.status,200)
  assert.deepEqual(await response.json(),{notes:newNotes,unchanged:false,expectedNotes:notes,bookingId})
  assert.equal(JSON.parse(f.prompts[0].at(-1).content).currentNotes,notes)
  assert.deepEqual(f.reads,[bookingId,bookingId])
 })
 test(runtime+' releases an unfinished proposal input without reading a booking',async t=>{
  const f=fixture(t), parent=new AbortController()
  let started,close,cancelled=false,timer
  const editing=new Promise(resolve=>{started=resolve})
  const body=new ReadableStream({start(controller){close=()=>controller.close()},
   pull(){started()},cancel(){cancelled=true}},{highWaterMark:0})
  const pending=run(f,new Request(origin+'/api/administration/assistant/booking-notes/propose',{
   method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},signal:parent.signal,body,duplex:'half',
  }))
  await editing
  parent.abort()
  const res=await Promise.race([pending,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),300)})])
  clearTimeout(timer)
  if(!res){close();await pending}
  assert.ok(res)
  await expectError(res,400,'Invalid request')
  assert.equal(cancelled,true)
  assert.deepEqual(f.reads,[])
  assert.deepEqual(f.prompts,[])
 })
 test(runtime+' aborts stalled booking reads without model calls or an unconfirmed proposal',async t=>{
  for(const scope of ['first','latest']){
   let reading
   const started=new Promise(resolve=>{reading=resolve})
   const parent=new AbortController()
   const f=fixture(t,{waitOn:scope,waitForRead:(signal)=>{reading(signal);return new Promise(()=>{})}})
   const result=run(f,new Request(request(),{signal:parent.signal}))
   const readSignal=await started
   parent.abort()
   await expectError(await result,500,'Read failed')
   assert.equal(readSignal.aborted,true)
   assert.equal(f.reads.length,scope==='first'?1:2)
   assert.equal(f.prompts.length,scope==='first'?0:1)
  }
 })
 test(runtime+' drops late AI output after the request is cancelled',async t=>{
  let started,complete
  const working=new Promise(resolve=>{started=resolve})
  const pending=new Promise(resolve=>{complete=resolve})
  const parent=new AbortController()
  const f=fixture(t,{work:()=>{started();return pending}})
  const result=run(f,new Request(request(),{signal:parent.signal}))
  await working
  parent.abort()
  await expectError(await result,503,'AI unavailable')
  complete()
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(f.prompts.length,1)
  assert.deepEqual(f.reads,[bookingId])
 })
 test(runtime+' only uses explicitly confirmed booking replies before and after generation',async t=>{
  for(const scope of ['first','latest']){
   const f=fixture(t,{missingReceipt:scope})
   await expectError(await run(f,request()),500,'Read failed')
   assert.equal(f.reads.length,scope==='first'?1:2)
   assert.equal(f.prompts.length,scope==='first'?0:1)
  }
 })
 test(runtime+' only requests a proposal from the exact selected booking, never an unrelated result',async t=>{
  const wrong=fixture(t,{first:{...booking,id:otherId}})
  await expectError(await run(wrong,request()),500,'Read failed')
  assert.deepEqual(wrong.reads,[bookingId])
  assert.deepEqual(wrong.prompts,[])
  const temporary=fixture(t,{firstError:{code:'503'}})
  await expectError(await run(temporary,request()),500,'Read failed')
  assert.deepEqual(temporary.prompts,[])
 })
 test(runtime+' does not return a proposal if the confirmation read belongs to another record',async t=>{
  const wrong=fixture(t,{latest:{...booking,id:otherId}})
  await expectError(await run(wrong,request()),409,'Booking changed during AI generation')
  assert.deepEqual(wrong.reads,[bookingId,bookingId])
  assert.equal(wrong.prompts.length,1)
  const stale=fixture(t,{latest:{...booking,internal_notes:'Updated by staff'}})
  await expectError(await run(stale,request()),409,'Booking changed during AI generation')
  assert.equal(stale.prompts.length,1)
 })
 test(runtime+' returns the exact read-only proposal and excludes communication history in four locales',async t=>{
  for(const locale of ['nl','fr','en','de']){
   const f=fixture(t)
   const result=await run(f,request({locale}))
   assert.equal(result.status,200)
   assert.deepEqual(await result.json(),{notes:newNotes,unchanged:false,expectedNotes,bookingId})
   assert.equal(f.prompts.length,1)
   assert.deepEqual(f.reads,[bookingId,bookingId])
   assert.equal(JSON.stringify(f.prompts).includes(line),false)
   assert.equal(JSON.parse(f.prompts[0].at(-1).content).locale,locale)
  }
 })
 test(runtime+' distinguishes unchanged, unavailable and invalid model output without retry',async t=>{
  const same=fixture(t,{text:current})
  assert.deepEqual(await (await run(same,request())).json(),{notes:current,unchanged:true,expectedNotes,bookingId})
  const disabled=fixture(t,{disabled:true})
  await expectError(await run(disabled,request()),503,'AI unavailable')
  assert.deepEqual(disabled.prompts,[])
  for(const opts of [{issue:new Error('mock AI unavailable')},{output:'not valid JSON'}]){
   const f=fixture(t,opts)
   await expectError(await run(f,request()),502,'AI proposal failed')
   assert.equal(f.prompts.length,1)
   assert.deepEqual(f.reads,[bookingId])
  }
 })
}
