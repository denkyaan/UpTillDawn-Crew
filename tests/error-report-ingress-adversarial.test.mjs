import test from 'node:test'
import assert from 'node:assert/strict'
import {boundedErrorReportBody} from '../lib/error-report-ingest-receipt.ts'
import {readStrictJson} from '../lib/strict-json-body.ts'
import {readFileSync} from 'node:fs'

const url='https://uptilldawn-main.uptilldawn.workers.dev/api/error-reports'
const req=(body,headers={})=>new Request(url,{method:'POST',headers,body})

test('bounded error reporting accepts only a valid small UTF-8 JSON object',async()=>{
 const result=await readStrictJson(req('{"route":"/events","errorMessage":"test"}'))
 assert.equal(result.route,'/events')
 assert.equal(result.errorMessage,'test')
})

test('declared oversized error report is rejected before parsing',async()=>{
 await assert.rejects(readStrictJson(req('{"ok":true}',{'content-length':'999999'})),{message:'too_large'})
})

test('streamed oversized request cannot evade the size limit by omitting Content-Length',async()=>{
 const chunks=[new Uint8Array(12000),new Uint8Array(12000),new Uint8Array(12000)]
 const body=new ReadableStream({pull(controller){
  if(!chunks.length){controller.close();return}
  controller.enqueue(chunks.shift())
 }})
 const request=new Request(url,{method:'POST',body,duplex:'half'})
 await assert.rejects(readStrictJson(request),{message:'too_large'})
})

test('broken JSON and invalid UTF-8 produce an explicit malformed-input error',async()=>{
 for(const body of ['not-json','{"x":','{"x":,}']){
  await assert.rejects(readStrictJson(req(body)),{message:'invalid_json'})
 }
 await assert.rejects(readStrictJson(req(new Uint8Array([0xc3,0x28]))),{message:'invalid_json'})
})

test('both endpoints apply the bounded reader before the report schema',()=>{
 for(const path of ['app/api/error-reports/route.ts','modern/src/api/native-error-ingest.ts']){
  const route=readFileSync(path,'utf8')
  assert.match(route,/boundedErrorReportBody\(request\)/)
  assert.ok(route.indexOf('boundedErrorReportBody(request)')<route.indexOf('reportSchema.safeParse'))
  assert.doesNotMatch(route,/await request\.json\(\)/)
 }
})

test('the body deadline cancels even with a still-connected client and no Content-Length',async()=>{
 let cancelled=0
 const body=new ReadableStream({
  start(controller){controller.enqueue(new TextEncoder().encode('{"route":"/events"'))},
  cancel(){cancelled++},
 })
 const input=new Request(url,{method:'POST',body,duplex:'half'})
 const {failure}=await boundedErrorReportBody(input,20)
 assert.equal(failure.status,408)
 assert.equal(failure.headers.get('cache-control'),'no-store')
 assert.equal(cancelled,1)
})

test('native and Next share the exact malformed and oversized distinctions',async()=>{
 for(const [input,status] of [[req('not-json'),400],[req('{}',{'content-length':'32769'}),413]]){
  const {failure}=await boundedErrorReportBody(input)
  assert.equal(failure.status,status)
  assert.equal(failure.headers.get('cache-control'),'no-store')
 }
})
