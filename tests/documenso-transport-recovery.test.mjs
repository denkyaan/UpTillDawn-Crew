import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const loader=registerHooks({resolve(id,scope,next){
 if(id==='server-only')return {url:'data:text/javascript,export%20%7B%7D',shortCircuit:true}
 return next(id==='./documenso'?'./documenso.ts':id,scope)
}})
const [{getContractSigningStatus},{checkSigningConnection}]=await Promise.all([
 import('../lib/administration/documenso-envelope.ts'),import('../lib/administration/documenso.ts'),
]).finally(()=>loader.deregister())

function configured(t){
 const previous={url:process.env.DOCUMENSO_BASE_URL,key:process.env.DOCUMENSO_API_KEY}
 process.env.DOCUMENSO_BASE_URL='https://sign.fixture.invalid'
 process.env.DOCUMENSO_API_KEY='fixture-only'
 t.after(()=>{
  for(const [name,value] of [['DOCUMENSO_BASE_URL',previous.url],['DOCUMENSO_API_KEY',previous.key]]){
   if(value===undefined)delete process.env[name]
   else process.env[name]=value
  }
 })
}
function unfinished(){
 let ready,finish,cancelled=false
 const reading=new Promise(resolve=>{ready=resolve})
 const body=new ReadableStream({start(controller){finish=()=>controller.close()},pull(){ready()},cancel(){cancelled=true}},{highWaterMark:0})
 return {reading,finish,isCancelled:()=>cancelled,response:new Response(body,{headers:{'content-type':'application/json'}})}
}
async function resultWithin(pending,finish){
 let timer
 const outcome=await Promise.race([pending,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),300)})])
 clearTimeout(timer)
 if(outcome===null){finish();await pending}
 assert.notEqual(outcome,null,'response processing must stop without an EOF')
 return outcome
}

test('Documenso status releases an unfinished response when the user leaves',async t=>{
 configured(t)
 const client=new AbortController(),reply=unfinished()
 let signal
 const fetch=t.mock.method(globalThis,'fetch',async(url,options)=>{
  assert.equal(url,'https://sign.fixture.invalid/api/v2/envelope/fixture_123')
  assert.equal(options.redirect,'error')
  signal=options.signal
  return reply.response
 })
 const pending=getContractSigningStatus('fixture_123',client.signal).then(()=>false,()=>true)
 await reply.reading
 client.abort()
 assert.equal(await resultWithin(pending,reply.finish),true)
 assert.equal(signal.aborted,true)
 assert.equal(reply.isCancelled(),true)
 assert.equal(fetch.mock.callCount(),1)
})

test('Documenso health stops on a stalled certificate response instead of reporting readiness',async t=>{
 configured(t)
 const reply=unfinished()
 const realSetTimeout=setTimeout
 t.mock.method(globalThis,'setTimeout',(fn,ms,...a)=>realSetTimeout(fn,ms===5000?10:ms,...a))
 const calls=[]
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  calls.push({url,signal:options.signal})
  assert.equal(options.cache,'no-store')
  if(url.endsWith('/api/health'))return Response.json({status:'ok'})
  assert.equal(url,'https://sign.fixture.invalid/api/certificate-status')
  return reply.response
 })
 const pending=checkSigningConnection()
 await reply.reading
 assert.deepEqual(await resultWithin(pending,reply.finish),{
  configured:true,healthy:true,certificateReady:false,reason:'certificate_unverified',
 })
 assert.equal(calls.length,2)
 assert.equal(calls[1].signal.aborted,true)
 assert.equal(reply.isCancelled(),true)
})

test('Documenso status times out once and never consumes a late response from transport',async t=>{
 configured(t)
 const realSetTimeout=setTimeout
 t.mock.method(globalThis,'setTimeout',(fn,ms,...a)=>realSetTimeout(fn,ms===20000?10:ms,...a))
 let permit,signal
 const fetch=t.mock.method(globalThis,'fetch',async(_url,options)=>{
  signal=options.signal
  return new Promise(resolve=>{permit=resolve})
 })
 const pending=getContractSigningStatus('fixture_123').then(()=>false,()=>true)
 const timedOut=await resultWithin(pending,()=>permit(Response.json({id:'fixture_123',status:'COMPLETED'})))
 assert.equal(timedOut,true)
 assert.equal(signal.reason.name,'TimeoutError')
 let discarded=false
 permit(new Response(new ReadableStream({cancel(){discarded=true}})))
 await new Promise(setImmediate)
 assert.equal(discarded,true)
 assert.equal(fetch.mock.callCount(),1)
})

test('Documenso health distinguishes confirmed readiness, missing certificate and oversized status',async t=>{
 configured(t)
 for(const [certificate,expected] of [
  [{status:'ok'},{healthy:true,certificateReady:true,reason:'ready'}],
  [{status:'missing'},{healthy:true,certificateReady:false,reason:'certificate_missing'}],
  [{status:['ok']},{healthy:true,certificateReady:false,reason:'certificate_unverified'}],
  [{status:'o'.repeat(65_000)},{healthy:true,certificateReady:false,reason:'certificate_unverified'}],
 ]){
  const fetch=t.mock.method(globalThis,'fetch',async url=>{
   assert.match(url,/^https:\/\/sign\.fixture\.invalid\/api\/(?:health|certificate-status)$/)
   return Response.json(url.endsWith('/health')?{status:'ok'}:certificate)
  })
  assert.deepEqual(await checkSigningConnection(),{configured:true,...expected})
  assert.equal(fetch.mock.callCount(),2)
  fetch.mock.restore()
 }
})

test('Documenso signing status rejects an incomplete unencoded reply even if its JSON parses',async t=>{
 configured(t)
 const body=JSON.stringify({id:'fixture_123',status:'COMPLETED'})
 const fetch=t.mock.method(globalThis,'fetch',async()=>new Response(body,{
  headers:{'content-type':'application/json','content-length':String(Buffer.byteLength(body)+1)},
 }))
 await assert.rejects(getContractSigningStatus('fixture_123'),/response length/)
 assert.equal(fetch.mock.callCount(),1)
})

test('Documenso status accepts exact-length and transparently decoded replies',async t=>{
 configured(t)
 const body=JSON.stringify({id:'fixture_123',status:'COMPLETED',name:'Équipe 🍺'})
 const fetch=t.mock.method(globalThis,'fetch',async()=>new Response(body,{
  headers:{'content-type':'application/json','content-length':String(Buffer.byteLength(body))},
 }))
 assert.deepEqual(await getContractSigningStatus('fixture_123'),{id:'fixture_123',status:'COMPLETED'})
 fetch.mock.restore()
 t.mock.method(globalThis,'fetch',async()=>new Response(body,{
  headers:{'content-type':'application/json','content-length':'38','content-encoding':'gzip'},
 }))
 assert.deepEqual(await getContractSigningStatus('fixture_123'),{id:'fixture_123',status:'COMPLETED'})
})


test("successful certificate receipt cannot make an unconfirmed server healthy",async t=>{
 configured(t)
 for(const make of [()=>Response.json({status:"unhealthy"}),()=>Response.json({status:["ok"]}),
  ()=>new Response(null,{status:503}),()=>new Response("{")]){
  const fetch=t.mock.method(globalThis,"fetch",async url=>url.endsWith("/api/health")?make():Response.json({status:"ok"}))
  assert.deepEqual(await checkSigningConnection(),{configured:true,healthy:false,certificateReady:false,reason:"unreachable"})
  assert.equal(fetch.mock.callCount(),2)
  fetch.mock.restore()
 }
})
