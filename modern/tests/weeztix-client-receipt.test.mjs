import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'
import {readWeeztixScanReceipt} from '../../lib/weeztix-scan-receipt.ts'

const url=new URL('../src/lib/weeztix-scan.ts',import.meta.url).href
const slot=Symbol.for('upt.weeztix-client.fixture')
const state='globalThis[Symbol.for("upt.weeztix-client.fixture")]'
const testModule=encodeURIComponent('export const supabase=()=>'+state+'.db')
const hook=registerHooks({
 resolve(id,context,next){
  if(context.parentURL===url){
   if(id==='./supabase')return {url:'data:text/javascript,'+testModule,shortCircuit:true}
   if(id==='./operational-writes')return {url:'data:text/javascript,export const MIGRATION_WRITES_ENABLED=true',shortCircuit:true}
   if(id==='../shared/weeztix-scan')return next(id+'.ts',context)
  }
  if(context.parentURL?.endsWith('/modern/src/shared/weeztix-scan.ts')&&id.endsWith('/weeztix-scanner'))
   return next(id+'.ts',context)
  return next(id,context)
 },
 load(id,context,next){
  if(id===url){
   const source=readFileSync(new URL(id),'utf8').replace('import.meta.env.VITE_MIGRATION_SCANNING_ENABLED',JSON.stringify('true'))
   return {format:'module-typescript',source,shortCircuit:true}
  }
  return next(id,context)
 },
})
const {scanOwnWeeztixTicket}=await import(url).finally(()=>hook.deregister())
const {scanNotice,scanCopy}=await import('../src/shared/weeztix-scan.ts')
const input={eventId:'10000000-0000-4000-8000-000000000001',workplaceId:'10000000-0000-4000-8000-000000000002',barcode:'FIXTURE_00001'}
const fixtureToken='fictional-session-only'
function fixture(t,fn,{online=true,session=true}={}){
 const previous=Object.getOwnPropertyDescriptor(globalThis,'navigator')
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:online}})
 globalThis[slot]={db:{auth:{getSession:async()=>({data:{session:session?{access_token:fixtureToken}:null},error:null})}}}
 t.mock.method(globalThis,'fetch',fn)
 t.after(()=>{delete globalThis[slot];if(previous)Object.defineProperty(globalThis,'navigator',previous);else delete globalThis.navigator})
}

test('the client sends one same-origin scan and grants access only for a complete confirmed receipt',async t=>{
 fixture(t,async(path,request)=>{
  assert.equal(path,'/api/v1/tickets/weeztix/scan')
  assert.equal(request.method,'POST')
  assert.equal(request.mode,'same-origin')
  assert.equal(request.credentials,'omit')
  assert.equal(request.headers.Authorization,'Bearer '+fixtureToken)
  assert.deepEqual(JSON.parse(request.body),input)
  assert.equal(request.redirect,'error')
  assert.ok(request.signal instanceof AbortSignal)
  return Response.json({ok:true,code:'admitted'})
 })
 assert.deepEqual(await scanOwnWeeztixTicket(input),{ok:true,code:'admitted'})
 assert.equal(fetch.mock.callCount(),1)
})

for(const [label,reply,expected] of [
 ['a correctly declined scan',()=>Response.json({ok:false,code:'provider_rejected'},{status:409}),{ok:false,code:'provider_rejected'}],
 ['an admitted code with false confirmation',()=>Response.json({ok:false,code:'admitted'}),{ok:false,code:'unknown'}],
 ['a positive receipt with the wrong status',()=>Response.json({ok:true,code:'admitted'},{status:201}),{ok:false,code:'unknown'}],
 ['contradictory rejection and success',()=>Response.json({ok:true,code:'provider_rejected'}),{ok:false,code:'unknown'}],
 ['malformed JSON',()=>new Response('{bad'),/invalid_provider_reply/],
 ['missing body',()=>new Response(null),/invalid_provider_reply/],
 ['invalid result shape',()=>Response.json([{ok:true,code:'admitted'}]),/invalid_provider_reply/],
 ['unrecognized result',()=>Response.json({ok:true,code:'maybe'}),/invalid_provider_reply/],
 ['lost response',()=>{throw Error('network unavailable')},/network unavailable/],
]){
 test('client does not grant or replay admission after '+label,async t=>{
  fixture(t,reply)
  if(expected instanceof RegExp)await assert.rejects(scanOwnWeeztixTicket(input),expected)
  else assert.deepEqual(await scanOwnWeeztixTicket(input),expected)
  assert.equal(fetch.mock.callCount(),1)
 })
}

for(const [options,changed,error] of [
 [{online:false},input,/requires_online/],
 [{session:false},input,/authentication_required/],
 [{},{...input,barcode:'x'},/invalid_ticket/],
 [{},{...input,eventId:'unknown'},/invalid_ticket/],
]){
 test('invalid input or no online session prevents a scan: '+error,async t=>{
  fixture(t,()=>assert.fail('provider network prohibited in fixture'),options)
  await assert.rejects(scanOwnWeeztixTicket(changed),error)
  assert.equal(fetch.mock.callCount(),0)
 })
}

test('a chunked response with no declared size is cancelled at the actual byte limit',async t=>{
 let cancelled=false
 const large=new Response(new ReadableStream({
  start(controller){controller.enqueue(new TextEncoder().encode(' '.repeat(1201)))},
  cancel(){cancelled=true},
 }))
 fixture(t,()=>large)
 await assert.rejects(scanOwnWeeztixTicket(input),/invalid_provider_reply/)
 assert.equal(cancelled,true)
 assert.equal(large.body.locked,false)
 assert.equal(fetch.mock.callCount(),1)
})

test('the shared receipt parser handles a multibyte response split across chunks',async()=>{
 const data=new TextEncoder().encode(JSON.stringify({ok:false,code:'ticket_not_found',label:'é'}))
 const end=data.indexOf(195)+1
 const response=new Response(new ReadableStream({start(controller){
  controller.enqueue(data.slice(0,end));controller.enqueue(data.slice(end));controller.close()
 }}))
 assert.deepEqual(await readWeeztixScanReceipt(response),{ok:false,code:'ticket_not_found'})
 assert.equal(response.body.locked,false)
})

test('every supported locale distinguishes unknown approval from an admitted ticket',()=>{
 for(const locale of ['nl','en','fr','de']){
  assert.equal(scanNotice({ok:false,code:'unknown'},locale),scanCopy[locale].unknown)
  assert.notEqual(scanNotice({ok:false,code:'unknown'},locale),scanCopy[locale].accepted)
 }
})

test('stalled session lookup releases the scanner and cannot trigger a late admission request',async t=>{
 const lookup=Promise.withResolvers(),started=Promise.withResolvers()
 fixture(t,()=>assert.fail('provider request after a timed-out session lookup'))
 globalThis[slot].db.auth.getSession=()=>{started.resolve();return lookup.promise}
 t.mock.timers.enable({apis:['setTimeout']})
 const attempt=scanOwnWeeztixTicket(input)
 await started.promise
 t.mock.timers.tick(3500)
 const afterDeadline=Promise.withResolvers()
 setImmediate(()=>{lookup.resolve({data:{session:{access_token:fixtureToken}},error:null});afterDeadline.resolve()})
 await assert.rejects(attempt,{name:'TimeoutError'})
 await afterDeadline.promise
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(fetch.mock.callCount(),0)
})

test('the scanner releases an incomplete receipt at 12 seconds without replay',async t=>{
 let begin,cancelled=false
 const started=new Promise(resolve=>{begin=resolve})
 const stream=new ReadableStream({
  start(controller){controller.enqueue(new TextEncoder().encode('{"ok":true,"code":"admitted"}'))},
  pull(){begin();return new Promise(()=>{})},
  cancel(){cancelled=true},
 })
 const response=new Response(stream)
 fixture(t,()=>response)
 t.mock.timers.enable({apis:['setTimeout']})
 const scan=scanOwnWeeztixTicket(input)
 await started
 await new Promise(resolve=>setImmediate(resolve))
 t.mock.timers.tick(12000)
 await assert.rejects(scan,{name:'TimeoutError'})
 assert.equal(cancelled,true)
 assert.equal(response.body.locked,false)
 assert.equal(fetch.mock.callCount(),1)
})

test('declared oversize or malformed scanner receipts are cancelled before interpreting approval',async()=>{
 for(const size of ['1201','unknown']){
  let cancelled=false
  const body=new ReadableStream({
   start(controller){controller.enqueue(new TextEncoder().encode('{"ok":true,"code":"admitted"}'))},
   cancel(){cancelled=true},
  })
  const response=new Response(body,{status:200,headers:{'Content-Length':size}})
  await assert.rejects(readWeeztixScanReceipt(response),/invalid_provider_reply/)
  assert.equal(cancelled,true)
  assert.equal(response.body.locked,false)
 }
})
