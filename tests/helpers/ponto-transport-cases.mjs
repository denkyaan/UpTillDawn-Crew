import assert from 'node:assert/strict'
import test from 'node:test'
import {requestPontoJson} from '../../lib/administration/ponto-transport.ts'

const endpoint=new URL('https://api.myponto.com/accounts')
const init={method:'GET',headers:{Accept:'application/json'}}
const jsonHeaders={'content-type':'application/vnd.api+json; charset=UTF-8'}
const read=(signal)=>requestPontoJson(endpoint,init,2048,signal)
function fetchFixture(t,respond){
 return t.mock.method(globalThis,'fetch',async(url,options)=>{
  assert.equal(String(url),endpoint.href)
  assert.equal(options.method,'GET')
  assert.equal(options.cache,'no-store')
  assert.ok(options.signal instanceof AbortSignal)
  return respond(options.signal)
 })
}

test('the bank provider transport reads vendor JSON across chunks without truncating accented labels',async t=>{
 const expected={data:[{name:'Compte Événement'}]}
 const encoded=new TextEncoder().encode(JSON.stringify(expected))
 const split=encoded.indexOf(195)+1
 const fixture=fetchFixture(t,()=>new Response(new ReadableStream({
  start(controller){controller.enqueue(encoded.slice(0,split));controller.enqueue(encoded.slice(split));controller.close()},
 }),{headers:{...jsonHeaders,'content-length':String(encoded.length)}}))
 assert.deepEqual(await read(),expected)
 assert.equal(fixture.mock.callCount(),1)
})

for(const [name,respond,message] of [
 ['expired connection',()=>new Response(null,{status:401}),'ponto_unauthorized'],
 ['provider offline',()=>new Response(null,{status:503}),'ponto_unavailable'],
 ['maintenance brochure',()=>new Response('<html>Temporarily offline</html>',{headers:{'content-type':'text/html'}}),'ponto_invalid_content'],
 ['provider acknowledged without data',()=>new Response(null,{status:204,headers:jsonHeaders}),'ponto_invalid_content'],
 ['interrupted JSON transfer',()=>new Response('{"data":',{headers:jsonHeaders}),'ponto_invalid_content'],
 ['invalid UTF-8 transfer',()=>new Response(Uint8Array.from([123,34,110,34,58,34,195,34,125]),{headers:jsonHeaders}),'ponto_invalid_content'],
 ['connection lost before response',()=>Promise.reject(Error('offline')),'ponto_unavailable'],
])test('shared Ponto transport distinguishes '+name+' from a confirmed empty account list',async t=>{
 let attempt=0
 const fixture=fetchFixture(t,()=>++attempt===1?respond():Response.json({data:[]}))
 await assert.rejects(read(),{message})
 assert.equal(fixture.mock.callCount(),1)
 assert.deepEqual(await read(),{data:[]})
 assert.equal(fixture.mock.callCount(),2)
})

test('leaving the bank page releases a stalled stream without treating partial data as a valid account list',async t=>{
 const entered=Promise.withResolvers(),left=Promise.withResolvers()
 const parent=new AbortController()
 const fixture=fetchFixture(t,()=>new Response(new ReadableStream({
  pull(){entered.resolve()},
  cancel(){left.resolve()},
 }),{headers:jsonHeaders}))
 const interrupted=assert.rejects(read(parent.signal),{message:'ponto_unavailable'})
 await entered.promise
 parent.abort()
 await interrupted
 await left.promise
 assert.equal(fixture.mock.callCount(),1)
})
