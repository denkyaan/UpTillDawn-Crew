import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../src/api/native-original-ocr-diagnostic.ts',import.meta.url).href
const trusted='fixture-signed-main-deploy'
const host='uptilldawn-main.uptilldawn.workers.dev'
const provider='https://api.cloudmersive.com/ocr/image/toText'
const syntheticKey='synthetic-key-not-for-network'
const hook=registerHooks({resolve(specifier,context,next){
 if(context.parentURL===source&&specifier.endsWith('/github-oidc-deploy-identity.ts')){
  return {url:'data:text/javascript,export const verifyMainDeployOIDC=async token=>token===' + JSON.stringify(trusted),shortCircuit:true}
 }
 return next(specifier,context)
}})
const {nativeMainOcrDiagnostic}=await import(source).finally(()=>hook.deregister())

const request=(site=host,token=trusted)=>new Request('https://'+site+'/diagnostic',{
 headers:token?{authorization:'Bearer '+token}:{}
})
const fake=(body,options={})=>{
 const response=new Response(body,options)
 Object.defineProperty(response,'url',{value:provider})
 return response
}
const parse=async(response,http,status)=>{
 assert.equal(response.status,http)
 assert.equal(response.headers.get('cache-control'),'no-store')
 assert.equal(response.headers.get('x-content-type-options'),'nosniff')
 const json=await response.json()
 assert.equal(json.status,status)
 assert.ok(!JSON.stringify(json).includes(syntheticKey))
 return json
}
test('the synthetic diagnostic never contacts the provider for unsigned, wrong-environment or unconfigured requests',async t=>{
 const fetch=t.mock.method(globalThis,'fetch',()=>{throw Error('must not fetch')})
 await parse(await nativeMainOcrDiagnostic(request(host,''),syntheticKey),401,'unauthorized')
 await parse(await nativeMainOcrDiagnostic(request(host,'invalid-fixture'),syntheticKey),401,'unauthorized')
 await parse(await nativeMainOcrDiagnostic(request('uptilldawn-production.example.invalid'),syntheticKey),403,'wrong_environment')
 await parse(await nativeMainOcrDiagnostic(request()),503,'secret_missing')
 assert.equal(fetch.mock.callCount(),0)
})
test('only the built-in synthetic image is sent and the successful result retains no provider text',async t=>{
 const secretText='UP TILL DAWN OCR TEST – TEXT MUST STAY PRIVATE'
 const fetch=t.mock.method(globalThis,'fetch',async(url,init)=>{
  assert.equal(url,provider)
  assert.equal(init.redirect,'manual')
  assert.equal(init.cache,'no-store')
  assert.ok(init.signal instanceof AbortSignal)
  assert.equal(init.method,'POST')
  const file=init.body.get('imageFile')
  assert.equal(file.name,'uptilldawn-ocr-smoke.png')
  assert.equal(file.type,'image/png')
  assert.deepEqual([...new Uint8Array(await file.arrayBuffer()).slice(0,8)],[137,80,78,71,13,10,26,10])
  const bytes=new TextEncoder().encode(JSON.stringify({TextResult:secretText,MeanConfidenceLevel:97.8}))
  const split=bytes.findIndex(x=>x>127)+1
  return fake(new ReadableStream({start(controller){
   controller.enqueue(bytes.slice(0,split));controller.enqueue(bytes.slice(split));controller.close()
  }}))
 })
 const json=await parse(await nativeMainOcrDiagnostic(request(),syntheticKey),200,'pass')
 assert.deepEqual(json,{status:'pass',matched:true,confidence:98})
 assert.equal(fetch.mock.callCount(),1)
})
for(const [http,status] of [[401,'provider_rejected_key'],[403,'provider_rejected_key'],[429,'quota_exceeded'],[402,'payment_required'],[302,'provider_http_error']]){
 test('diagnostic reports provider status '+http+' without the provider payload',async t=>{
  t.mock.method(globalThis,'fetch',()=>fake('private provider text',{status:http,headers:{location:'https://mock.example.invalid/hidden',allow:'POST, OPTIONS'}}))
  const json=await parse(await nativeMainOcrDiagnostic(request(),syntheticKey),502,status)
  assert.equal(json.providerHttpStatus,http)
  assert.equal(json.providerHost,'api.cloudmersive.com')
  assert.equal(json.redirectHost,'mock.example.invalid')
  assert.equal(json.allowedMethods,'POST, OPTIONS')
  assert.ok(!JSON.stringify(json).includes('/hidden'))
  assert.ok(!JSON.stringify(json).includes('private provider text'))
 })
}
test('an oversized declared response is rejected without consuming its body',async t=>{
 let pulls=0,cancels=0
 const stream=new ReadableStream({pull(controller){pulls++;controller.close()},cancel(){cancels++}},{highWaterMark:0})
 t.mock.method(globalThis,'fetch',()=>fake(stream,{headers:{'content-length':'60001'}}))
 await parse(await nativeMainOcrDiagnostic(request(),syntheticKey),502,'provider_response_too_large')
 assert.equal(pulls,0)
 assert.equal(cancels,1)
})
test('an oversized streaming response is stopped immediately without reading later chunks',async t=>{
 let pulls=0,cancels=0
 const stream=new ReadableStream({
  pull(controller){
   if(++pulls===1){controller.enqueue(new Uint8Array(60_001));return}
   controller.close()
  },
  cancel(){cancels++;return new Promise(()=>{})}
 },{highWaterMark:0})
 t.mock.method(globalThis,'fetch',()=>fake(stream))
 await parse(await nativeMainOcrDiagnostic(request(),syntheticKey),502,'provider_response_too_large')
 assert.equal(pulls,1)
 assert.equal(cancels,1)
})
test('malformed provider bodies and transport failure are never reported as a successful diagnostic',async t=>{
 let response='not json'
 t.mock.method(globalThis,'fetch',()=>{if(response===undefined)throw Error('synthetic transport outage');return fake(response)})
 await parse(await nativeMainOcrDiagnostic(request(),syntheticKey),502,'invalid_provider_response')
 response='[]'
 await parse(await nativeMainOcrDiagnostic(request(),syntheticKey),502,'invalid_provider_response')
 response=JSON.stringify({TextResult:'some different text'})
 assert.deepEqual(await parse(await nativeMainOcrDiagnostic(request(),syntheticKey),422,'text_mismatch'),{status:'text_mismatch',matched:false,confidence:null})
 response=undefined
 await parse(await nativeMainOcrDiagnostic(request(),syntheticKey),503,'provider_unavailable')
})

test('the byte limit includes its exact boundary, handles a blank body, and reports a broken stream separately',async t=>{
 const useful=JSON.stringify({TextResult:'UPTILLDAWN OCR TEST'})
 let response=fake(useful.padEnd(60000,' '))
 t.mock.method(globalThis,'fetch',()=>response)
 await parse(await nativeMainOcrDiagnostic(request(),syntheticKey),200,'pass')
 response=fake(null)
 await parse(await nativeMainOcrDiagnostic(request(),syntheticKey),502,'invalid_provider_response')
 response=fake(new ReadableStream({start(controller){controller.error(Error('synthetic interrupted body'))}}))
 await parse(await nativeMainOcrDiagnostic(request(),syntheticKey),503,'provider_unavailable')
})
