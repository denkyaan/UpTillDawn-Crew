import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {nativeTranslateChat} from '../modern/src/api/native-push-translation.ts'

const source=new URL('../app/api/translate-chat/route.ts',import.meta.url).href
const doubles={
 '@opennextjs/cloudflare':'export const getCloudflareContext=()=>({env:{AI:globalThis.__translationFixture.ai}})',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>globalThis.__translationFixture.user',
}
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===source){
  if(doubles[id])return {url:'data:text/javascript,'+encodeURIComponent(doubles[id]),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 }
 return next(id,ctx)
}})
const {POST}=await import(source).finally(()=>hook.deregister())
const origin='https://chat.fixture.invalid'
function translatedRequest(locale='fr',controller,text='  Fictieve tekst @Alex 🎵  '){
 return new Request(origin+'/api/translate-chat',{method:'POST',
  headers:{Origin:origin,'Content-Type':'application/json'},signal:controller?.signal,
  body:JSON.stringify({targetLanguage:locale,text})})
}
async function run(runtime,ai,locale,controller,text){
 const request=translatedRequest(locale,controller,text)
 if(runtime==='Main')return nativeTranslateChat(request,ai)
 globalThis.__translationFixture={ai,user:{approved:true,account_blocked:false}}
 try{return await POST(request)}finally{delete globalThis.__translationFixture}
}
for(const runtime of ['Main','Next']){
 test(runtime+' accepts the same character limit for normal multilingual text and preserves its complete request',async()=>{
  const far='€'.repeat(2800)+' fin.'
  assert.ok(far.length<=4000&&new TextEncoder().encode(far).length>8192)
  let calls=0
  const provider={run:async(_model,input)=>{
   calls++
   assert.equal(JSON.parse(input.messages[1].content).message,far)
   return {response:'Fixture: message traduit'}
  }}
  assert.equal((await run(runtime,provider,'fr',undefined,far)).status,200)
  assert.equal((await run(runtime,provider,'fr',undefined,'a'.repeat(4001))).status,400)
  assert.equal(calls,1)
 })
 test(runtime+' cancels an interrupted incoming message before calling the translator',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  let cancelled=0,modelCalls=0
  const stream=new ReadableStream({
   start(controller){controller.enqueue(new TextEncoder().encode('{"text":"part'))},
   cancel(){cancelled++},
  })
  const incoming=new Request(origin+'/api/translate-chat',{
   method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:stream,duplex:'half',
  })
  const ai={run(){modelCalls++;return Promise.resolve({response:'Not expected'})}}
  globalThis.__translationFixture={ai,user:{approved:true,account_blocked:false}}
  t.after(()=>delete globalThis.__translationFixture)
  const pending=runtime==='Main'?nativeTranslateChat(incoming,ai):POST(incoming)
  let result
  void pending.then(response=>{result=response})
  await new Promise(setImmediate)
  t.mock.timers.tick(3500)
  await new Promise(setImmediate)
  assert.equal(result?.status,400)
  assert.equal(cancelled,1)
  assert.equal(modelCalls,0)
 })
 test(runtime+' translates ordinary fixture text into the requested four-language target',async()=>{
  for(const [code,language] of [['nl','Dutch'],['fr','French'],['en','English'],['de','German']]){
   const calls=[]
   const response=await run(runtime,{run:async(model,input)=>{calls.push({model,input});return {response:'  Fixture @Alex 🎵  '}}},code)
   assert.equal(response.status,200)
   assert.equal(response.headers.get('cache-control'),'no-store')
   assert.deepEqual(await response.json(),{translated:'Fixture @Alex 🎵'})
   assert.equal(calls.length,1)
   assert.match(calls[0].input.messages[0].content,new RegExp(language))
   assert.deepEqual(JSON.parse(calls[0].input.messages[1].content),{message:'Fictieve tekst @Alex 🎵'})
  }
 })
 test(runtime+' does not mistake an unavailable or empty translation service for a successful translation',async()=>{
  for(const [provider,expected] of [
   [undefined,503],[{run:async()=>{throw Error('fixture offline')}},503],
   [{run:async()=>({response:'  '})},502],
  ]){
   const response=await run(runtime,provider)
   assert.equal(response.status,expected)
   assert.equal(typeof (await response.json()).error,'string')
  }
 })
 test(runtime+' stops waiting for stalled or abandoned requests without replaying and accepts a new request',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  for(const cancel of [false,true]){
   let resolveProvider, response, count=0
   const controller=new AbortController()
   const pending=run(runtime,{run(){count++;return new Promise(resolve=>{resolveProvider=resolve})}},'fr',controller)
   void pending.then(value=>{response=value})
   await new Promise(setImmediate)
   assert.equal(count,1)
   if(cancel)controller.abort()
   else t.mock.timers.tick(8000)
   await new Promise(setImmediate)
   assert.equal(response?.status,503,'return control without waiting for the delayed provider')
   resolveProvider({response:'Late answer'})
   await new Promise(setImmediate)
   assert.equal(count,1)
   assert.equal((await response.json()).translated,undefined)
  }
  const retried=await run(runtime,{run:async()=>({response:'Nieuwe test'})})
  assert.deepEqual(await retried.json(),{translated:'Nieuwe test'})
 })
}

test('Next no longer reads chat text or starts translation after the signed session deadline',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const identity=Promise.withResolvers()
 let providers=0
 globalThis.__translationFixture={user:identity.promise,ai:{run(){providers++;return {response:'Late answer'}}}}
 const request=translatedRequest()
 const pending=POST(request)
 let observed
 void pending.then(response=>{observed=response})
 try{
  await new Promise(setImmediate)
  t.mock.timers.tick(4500)
  await new Promise(setImmediate)
  assert.equal(observed?.status,503)
  assert.equal(observed.headers.get('cache-control'),'no-store')
  assert.equal(request.bodyUsed,false)
  assert.equal(providers,0)
 }finally{
  identity.resolve({id:'synthetic'})
  await pending
  delete globalThis.__translationFixture
 }
 assert.equal(request.bodyUsed,false)
 assert.equal(providers,0)
})

test('browser translation preserves the originating app context before taking any request body',async t=>{
 const ai={run(){assert.fail('never call a translator for another origin')}}
 globalThis.__translationFixture={ai,get user(){assert.fail('no session lookup for a different origin')}}
 t.after(()=>delete globalThis.__translationFixture)
 for(const makeResponse of [POST,request=>nativeTranslateChat(request,ai)]){
  const request=new Request(origin+'/api/translate-chat',{
   method:'POST',headers:{Origin:'https://another.fixture.invalid','Content-Type':'application/json'},
   body:JSON.stringify({targetLanguage:'nl',text:'Fictieve tekst'}),
  })
  const result=await makeResponse(request)
  assert.equal(result.status,403)
  assert.equal(request.bodyUsed,false)
  assert.deepEqual(await result.json(),{error:'Ongeldige oorsprong.'})
 }
})
