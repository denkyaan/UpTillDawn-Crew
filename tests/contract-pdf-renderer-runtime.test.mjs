import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'

const imports=registerHooks({resolve(id,context,next){
 if(id==='server-only'&&context.parentURL?.endsWith('/contract-pdf-renderer.ts')){
  return {url:'data:text/javascript,export%20%7B%7D',shortCircuit:true}
 }
 return next(id,context)
}})
const {createContractPdfRenderer}=await import('../lib/administration/contract-pdf-renderer.ts')
imports.deregister()

const endpoint='https://renderer.example.invalid/render'
const token='fixture-only-token-that-will-not-leave-node'
const pdf=new TextEncoder().encode('%PDF-1.7\nSynthetic renderer fixture\n%%EOF\n')
const headers={'content-type':'application/pdf'}
const fixture=(t,fetchImpl,config={})=>{
 t.mock.method(globalThis,'fetch',fetchImpl)
 for(const [key,value] of Object.entries({
  CONTRACT_PDF_RENDER_URL:Object.hasOwn(config,'endpoint')?config.endpoint:endpoint,
  CONTRACT_PDF_RENDER_TOKEN:Object.hasOwn(config,'token')?config.token:token,
 })){
  const previous=process.env[key]
  if(value===undefined)delete process.env[key]
  else process.env[key]=value
  t.after(()=>{if(previous===undefined)delete process.env[key];else process.env[key]=previous})
 }
}

test('PDF renderer sends only the bounded draft to the configured renderer and returns streamed bytes',async t=>{
 fixture(t,async(url,request)=>{
  assert.equal(url,endpoint)
  assert.equal(request.method,'POST')
  assert.equal(request.body,'<p>Fictief contract</p>')
  assert.equal(request.headers.Authorization,'Bearer '+token)
  assert.equal(request.headers.Accept,'application/pdf')
  assert.equal(request.redirect,'error')
  assert.equal(request.cache,'no-store')
  assert.ok(request.signal instanceof AbortSignal)
  return new Response(new ReadableStream({start(controller){
   controller.enqueue(pdf.slice(0,4))
   controller.enqueue(pdf.slice(4))
   controller.close()
  }}),{headers:{'content-type':'Application/PDF; version=1.7','content-length':String(pdf.length)}})
 })
 assert.deepEqual(await createContractPdfRenderer()('<p>Fictief contract</p>'),pdf)
 assert.equal(fetch.mock.callCount(),1)
})

for(const [name,config,expected] of [
 ['missing endpoint',{endpoint:undefined},/not configured/],
 ['missing token',{token:undefined},/not configured/],
 ['short token',{token:'small'},/authentication token/],
 ['invalid URL',{endpoint:'not-a-url'},/Invalid PDF renderer URL/],
 ['HTTP endpoint',{endpoint:'http://renderer.example.invalid/render'},/HTTPS endpoint/],
]){
 test('PDF renderer rejects '+name+' before reading or sending HTML',t=>{
  fixture(t,()=>assert.fail('no renderer request allowed'),config)
  assert.throws(createContractPdfRenderer,expected)
  assert.equal(fetch.mock.callCount(),0)
 })
}

test('PDF renderer measures request size in UTF-8 bytes before sending',async t=>{
 fixture(t,()=>assert.fail('no renderer request allowed'))
 await assert.rejects(createContractPdfRenderer()('é'.repeat(256_001)),/HTML exceeds/)
 assert.equal(fetch.mock.callCount(),0)
})

for(const [name,reply,expected] of [
 ['non-success response',()=>new Response(pdf,{status:503,headers}),/rendering failed/],
 ['HTML instead of PDF',()=>new Response('<html></html>',{headers:{'content-type':'text/html'}}),/rendering failed/],
 ['invalid declared size',()=>new Response(pdf,{headers:{...headers,'content-length':'unknown'}}),/Invalid renderer response length/],
 ['declared oversize',()=>new Response(pdf,{headers:{...headers,'content-length':String(15*1024*1024+1)}}),/too large/],
 ['no body',()=>new Response(null,{headers}),/empty stream/],
 ['size mismatch',()=>new Response(pdf,{headers:{...headers,'content-length':String(pdf.length+1)}}),/length mismatch/],
 ['compressed delivery',()=>new Response(pdf,{headers:{...headers,'content-encoding':'gzip'}}),/Compressed PDF/],
 ['wrong PDF signature',()=>new Response('not actually PDF\n%%EOF\n',{headers}),/invalid PDF/],
 ['incomplete PDF',()=>new Response('%PDF-1.7\ntruncated',{headers}),/incomplete PDF/],
]){
 test('PDF renderer rejects '+name,async t=>{
  fixture(t,reply)
  await assert.rejects(createContractPdfRenderer()('<p>Fixture</p>'),expected)
  assert.equal(fetch.mock.callCount(),1)
 })
}

test('PDF renderer cancels an oversized stream even when no response size was declared',async t=>{
 let cancelled=false
 fixture(t,()=>new Response(new ReadableStream({
  start(controller){controller.enqueue(new Uint8Array(15*1024*1024+1))},
  cancel(){cancelled=true},
 }),{headers}))
 await assert.rejects(createContractPdfRenderer()('<p>Fixture</p>'),/too large/)
 assert.equal(cancelled,true)
})
