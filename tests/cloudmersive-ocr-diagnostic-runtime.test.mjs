import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'

const route=new URL('../app/api/diagnostics/cloudmersive-ocr/route.ts',import.meta.url).href
const auth='data:text/javascript,'+encodeURIComponent(`
export async function verifyMainDeployOIDC(value){
 globalThis.__ocrFixtureAuth.push(value)
 return value==='fixture-confirmed-main-identity'
}
`)
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===route&&id==='next/server')return next('next/server.js',context)
 if(context.parentURL===route&&id==='@/lib/administration/github-oidc-deploy-identity')return {url:auth,shortCircuit:true}
 if(context.parentURL===route&&id.startsWith('@/lib/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const {POST}=await import(route).finally(()=>hook.deregister())
const host='uptilldawn-main.uptilldawn.workers.dev'
const provider='https://api.cloudmersive.com/ocr/image/toText'
const scope='fixture-confirmed-main-identity'
const key='fixture-secret-not-for-network'

function fixture(t,{configured=true,reply}={}){
 const previous=process.env.CLOUDMERSIVE_OCR_API_KEY
 if(configured)process.env.CLOUDMERSIVE_OCR_API_KEY=key
 else delete process.env.CLOUDMERSIVE_OCR_API_KEY
 const calls=[],identities=[]
 globalThis.__ocrFixtureAuth=identities
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  assert.ok(reply,'Unexpected outbound call')
  assert.equal(url,provider)
  assert.equal(options.redirect,'manual')
  assert.equal(options.cache,'no-store')
  assert.equal(options.headers.Apikey,key)
  assert.equal(options.method,'POST')
  assert.deepEqual([...options.body.keys()],['imageFile'])
  const image=options.body.get('imageFile')
  assert.equal(image.name,'uptilldawn-ocr-smoke.png')
  assert.equal(image.type,'image/png')
  const bytes=Buffer.from(await image.arrayBuffer())
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
  calls.push(options)
  const response=await reply(options.signal)
  if(response)Object.defineProperty(response,'url',{value:provider})
  return response
 })
 t.after(()=>{
  delete globalThis.__ocrFixtureAuth
  if(previous===undefined)delete process.env.CLOUDMERSIVE_OCR_API_KEY
  else process.env.CLOUDMERSIVE_OCR_API_KEY=previous
 })
 return {calls,identities,post:({identity=scope,hostname=host,signal}={})=>
  POST(new Request('https://'+hostname+'/api/diagnostics/cloudmersive-ocr',{method:'POST',signal,
   headers:identity?{authorization:'Bearer '+identity}:{}}))}
}

test('OCR smoke is limited to an authenticated Main deployment with a configured provider',async t=>{
 const f=fixture(t,{configured:false})
 assert.equal((await f.post({identity:null})).status,401)
 assert.equal((await f.post({identity:'fixture-denied'})).status,401)
 const wrong=await f.post({hostname:'crew.uptilldawn.workers.dev'})
 assert.equal(wrong.status,403)
 assert.deepEqual(await wrong.json(),{status:'wrong_environment'})
 assert.equal((await f.post()).status,503)
 assert.equal(f.calls.length,0)
 assert.deepEqual(f.identities,['fixture-denied',scope,scope])
})

for(const [status,result] of [[401,'provider_rejected_key'],[402,'payment_required'],[429,'quota_exceeded'],[503,'provider_http_error']]){
 test('OCR diagnostics retain safe provider failure evidence: '+status,async t=>{
  const f=fixture(t,{reply:()=>new Response(key,{status,headers:{location:'/status','allow':'GET, POST'}})})
  const r=await f.post();const data=await r.json()
  assert.equal(r.status,502)
  assert.equal(r.headers.get('Cache-Control'),'no-store')
  assert.deepEqual(data,{status:result,providerHttpStatus:status,providerRedirected:false,
   providerHost:'api.cloudmersive.com',redirectHost:'api.cloudmersive.com',allowedMethods:'GET, POST'})
  assert.doesNotMatch(JSON.stringify(data),/fixture-secret/)
  assert.equal(f.calls.length,1)
 })
}

test('OCR diagnostics report match and rounded confidence without returning extracted content',async t=>{
 const f=fixture(t,{reply:()=>Response.json({TextResult:'UpTillDawn OCR test (fixture private text)',MeanConfidenceLevel:96.6})})
 const r=await f.post()
 assert.equal(r.status,200)
 assert.deepEqual(await r.json(),{status:'pass',matched:true,confidence:97})
})

test('OCR returns mismatch for a valid provider result that did not recognize the fixture',async t=>{
 const f=fixture(t,{reply:()=>Response.json({TextResult:'OCR only',MeanConfidenceLevel:'high'})})
 const r=await f.post()
 assert.equal(r.status,422)
 assert.deepEqual(await r.json(),{status:'text_mismatch',matched:false,confidence:null})
})

for(const reply of [()=>Response.json([]),()=>new Response('{broken'),()=>new Response(Uint8Array.of(0xff))]){
 test('OCR responds explicitly to an unusable provider result',async t=>{
  const f=fixture(t,{reply})
  const r=await f.post()
  assert.equal(r.status,502)
  assert.deepEqual(await r.json(),{status:'invalid_provider_response'})
 })
}

test('OCR stops collecting bytes at the response limit and cancels the local fixture stream',async t=>{
 let cancelled=0,pulls=0
 const f=fixture(t,{reply:()=>new Response(new ReadableStream({
  pull(controller){pulls++;controller.enqueue(new Uint8Array(32000));if(pulls===8)controller.close()},
  cancel(){cancelled++},
 }))})
 const r=await f.post()
 assert.equal(r.status,502)
 assert.deepEqual(await r.json(),{status:'provider_response_too_large'})
 assert.equal(cancelled,1)
 assert.ok(pulls<8)
})

test('OCR cancellation while reading does not claim a match or retry',async t=>{
 let release,cancelled=0
 const ready=new Promise(resolve=>{release=resolve})
 const f=fixture(t,{reply:()=>new Response(new ReadableStream({
  pull(){release();return new Promise(()=>{})},
  cancel(){cancelled++},
 }))})
 const controller=new AbortController()
 const awaiting=f.post({signal:controller.signal})
 await ready
 await new Promise(resolve=>setImmediate(resolve))
 controller.abort()
 const r=await awaiting
 assert.equal(r.status,503)
 assert.deepEqual(await r.json(),{status:'provider_unavailable'})
 assert.equal(f.calls.length,1)
 assert.equal(f.calls[0].signal.aborted,true)
 assert.equal(cancelled,1)
})
