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

test('reconnecting the entrance device never replays an offline scan; a fresh complete receipt is needed',async t=>{
 fixture(t,()=>Response.json({ok:true,code:'admitted'}),{online:false})
 let sessionChecks=0
 const actual=globalThis[slot].db.auth.getSession
 globalThis[slot].db.auth.getSession=()=>{sessionChecks++;return actual()}
 await assert.rejects(scanOwnWeeztixTicket(input),{message:'ticket_scanning_requires_online'})
 assert.equal(sessionChecks,0)
 assert.equal(fetch.mock.callCount(),0)
 navigator.onLine=true
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(fetch.mock.callCount(),0,'connectivity alone cannot consume a paper ticket')
 const fresh=await scanOwnWeeztixTicket(input)
 assert.deepEqual(fresh,{ok:true,code:'admitted'})
 assert.equal(sessionChecks,1)
 assert.equal(fetch.mock.callCount(),1)
 assert.deepEqual(JSON.parse(fetch.mock.calls[0].arguments[1].body),input)
})

test('temporary scanner outcomes remain distinct from refusal, configuration and a confirmed entrance across four locales',async t=>{
 const cases=[
  ['invalid_request',400,'invalid'],
  ['forbidden',403,'denied'],['unauthorized',401,'denied'],
  ['not_configured',503,'noConfig'],['scanner_disabled',503,'noConfig'],
  ['ticket_not_found',404,'rejected'],['provider_rejected',409,'rejected'],['provider_denied',403,'rejected'],
  ['provider_busy',429,'unknown'],['provider_auth_expired',503,'unknown'],['provider_auth_refreshing',503,'unknown'],
  ['provider_unavailable',503,'unknown'],['authorization_unavailable',503,'unknown'],
 ]
 let reply
 fixture(t,()=>reply)
 for(const [code,status,notice] of cases){
  reply=Response.json({code,ok:false},{status})
  const result=await scanOwnWeeztixTicket(input)
  assert.deepEqual(result,{ok:false,code})
  for(const locale of ['nl','en','fr','de']){
   assert.equal(scanNotice(result,locale),scanCopy[locale][notice],locale+' '+code)
   assert.notEqual(scanNotice(result,locale),scanCopy[locale].accepted)
  }
 }
 assert.equal(fetch.mock.callCount(),cases.length)
})

test('truncated characters and a torn local receipt do not admit or automatically retry the current ticket',async t=>{
 let answer
 fixture(t,()=>answer())
 for(const bytes of [
  Uint8Array.of(...new TextEncoder().encode('{"ok":true,"code":"admitted","label":"'),0xc3),
  new TextEncoder().encode('{"ok":true,"code":"admitted"'),
 ]){
  answer=()=>new Response(new ReadableStream({
   start(controller){controller.enqueue(bytes.slice(0,12));controller.enqueue(bytes.slice(12));controller.close()},
  }))
  const before=fetch.mock.callCount()
  await assert.rejects(scanOwnWeeztixTicket(input),{message:'invalid_provider_reply'})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(fetch.mock.callCount(),before+1)
 }
 answer=()=>Response.json({ok:false,code:'provider_busy'},{status:429})
 assert.deepEqual(await scanOwnWeeztixTicket(input),{ok:false,code:'provider_busy'})
 assert.equal(fetch.mock.callCount(),3)
})

test('scanner session read failure stops the request and a fresh manual attempt can recover',async t=>{
 const attempts=[]
 fixture(t,async(path,settings)=>{
  assert.equal(path,'/api/v1/tickets/weeztix/scan')
  attempts.push(JSON.parse(settings.body))
  return Response.json({ok:false,code:'ticket_not_found'},{status:404})
 })
 let mode='unavailable'
 globalThis[slot].db.auth.getSession=async()=>{
  if(mode==='throw')throw new Error('Local session storage unavailable')
  return {data:{session:{access_token:fixtureToken}},error:mode==='unavailable'?{message:'Local session unavailable'}:null}
 }
 await assert.rejects(scanOwnWeeztixTicket(input),/authentication_required/)
 mode='throw'
 await assert.rejects(scanOwnWeeztixTicket(input),/session storage unavailable/)
 assert.deepEqual(attempts,[])
 mode='ready'
 const corrected={...input,barcode:'FIXTURE_00002'}
 const result=await scanOwnWeeztixTicket(corrected)
 assert.deepEqual(result,{ok:false,code:'ticket_not_found'})
 assert.deepEqual(attempts,[corrected])
})

test('after reconnection the ticket scanner only sends the freshly selected workplace and code',async t=>{
 const requests=[]
 fixture(t,async(path,init)=>{
  assert.equal(path,'/api/v1/tickets/weeztix/scan')
  requests.push(JSON.parse(init.body))
  return Response.json({ok:false,code:'ticket_not_found'},{status:404})
 },{online:false})
 await assert.rejects(scanOwnWeeztixTicket(input),/ticket_scanning_requires_online/)
 assert.deepEqual(requests,[])
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:true}})
 const current={...input,workplaceId:'10000000-0000-4000-8000-000000000003',barcode:'FIXTURE_00002'}
 globalThis[slot].db.auth.getSession=async()=>({data:{session:{access_token:fixtureToken}},error:new Error('Synthetic stale session')})
 await assert.rejects(scanOwnWeeztixTicket(current),/authentication_required/)
 assert.deepEqual(requests,[])
 globalThis[slot].db.auth.getSession=async()=>({data:{session:{access_token:fixtureToken}},error:null})
 await assert.rejects(scanOwnWeeztixTicket({...current,workplaceId:'Not selected'}),/invalid_ticket/)
 assert.deepEqual(requests,[])
 assert.deepEqual(await scanOwnWeeztixTicket(current),{ok:false,code:'ticket_not_found'})
 assert.deepEqual(requests,[current])
})

test('camera labels distinguish ordinary multilingual entrance posts from other workplaces',async()=>{
 const {isEntranceWorkplace}=await import('../src/shared/weeztix-scan.ts')
 for(const name of ['  Entrée   + Guest List  ','Contrôle des billets / Guestlist','Eingang – Ticketkontrolle',
  'Inkom — Ticket Scan','Entrance | Guest List','Toegang & Ticket Scanner']){
  assert.equal(isEntranceWorkplace(name),true,name)
 }
 for(const name of ['Bar','Guest List','Inkom / Bar','Ticket scanning team','Merch + Entrance',null,'x'.repeat(161)]){
  assert.equal(isEntranceWorkplace(name),false,name)
 }
 for(const locale of ['nl','fr','en','de']){
  for(const code of ['provider_unavailable','provider_auth_refreshing','provider_busy','authorization_unavailable']){
   assert.equal(scanNotice({ok:false,code},locale),scanCopy[locale].unknown)
  }
  for(const code of ['not_configured','scanner_disabled']){
   assert.equal(scanNotice({ok:false,code},locale),scanCopy[locale].noConfig)
  }
 }
})
