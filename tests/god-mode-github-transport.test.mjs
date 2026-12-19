import test from 'node:test'
import assert from 'node:assert/strict'
import {canReadPublicRepository,godBoundedJson,godGitHubRequest,githubFailed,githubRetrySeconds,publicGodRepositoryReader,validGodGitHubPath} from '../lib/god-github-read.ts'
import {translateCompleteUi} from '../lib/ui-translation-complete.ts'

test('both God Mode runtimes accept only the literal Main pinned compare exception',()=>{
 const sha='a'.repeat(40)
 assert.equal(validGodGitHubPath('/compare/main...'+sha),true)
 assert.equal(validGodGitHubPath('/compare/main...'+sha+'\n'),false)
 assert.equal(validGodGitHubPath('/compare/production...'+sha),false)
 assert.equal(validGodGitHubPath('/compare/main...main'),false)
 assert.equal(validGodGitHubPath('/compare/main...'+sha+'?extra=1'),false)
})
test('public repo fallback is scoped to a request and bypasses only unusable credentials',async()=>{
 for(const status of [401,403]){
  const calls=[]
  const reader=publicGodRepositoryReader('fake-key',async(path,key)=>{
   calls.push([path,key])
   if(key)await githubFailed(new Response(null,{status}))
   return path
  },canReadPublicRepository)
  assert.equal(await reader.read('/public-first'),'/public-first')
  assert.equal(await reader.read('/public-next'),'/public-next')
  assert.equal(reader.degraded,true)
  assert.deepEqual(calls,[['/public-first','fake-key'],['/public-first',undefined],['/public-next',undefined]])
 }
})
test('public repo fallback never converts limits or upstream outages into missing write access',async()=>{
 for(const [status,headers,expected] of [
  [403,{'X-RateLimit-Remaining':'0'},429],[403,{'Retry-After':'60'},429],
  [429,{},429],[503,{'Retry-After':'60'},503],
 ]){
  let requests=0
  const reader=publicGodRepositoryReader('fake-key',async()=>{
   requests++
   await githubFailed(new Response('provider detail kept private',{status,headers}))
  },canReadPublicRepository)
  await assert.rejects(reader.read('/public'),error=>error.status===expected&&!error.message.includes('provider detail'))
  assert.equal(requests,1)
  assert.equal(reader.degraded,false)
 }
})

test('bounded provider responses reject oversized or malformed payloads with localized safe errors', async()=>{
 assert.deepEqual(await godBoundedJson(Response.json({ok:true})),{ok:true})
 await assert.rejects(godBoundedJson(new Response('123456'),4),{status:413})
 await assert.rejects(godBoundedJson(new Response('not json'),50),{status:502})
 for(const text of ['GitHub gaf geen bruikbaar antwoord.','GitHub-resultaat is te groot.',
  'De GitHub-API-limiet is bereikt. Probeer straks opnieuw.', 'De GitHub-sleutel is ongeldig of verlopen.']){
  assert.equal(translateCompleteUi(text,'nl'),text)
  assert.equal(new Set(['nl','fr','en','de'].map(locale=>translateCompleteUi(text,locale))).size,4)
 }
})

test('secondary limit 403 with only a message does not fall back, and uses the documented default minimum wait', async()=>{
 const now=1_800_000_000_000
 await assert.rejects(githubFailed(Response.json({
  message:'You have exceeded a secondary rate limit. Please wait a few minutes before you try again.'
 },{status:403,headers:{'X-RateLimit-Remaining':'91'}}),now),error=>
  error.status===429 && !canReadPublicRepository(error) && githubRetrySeconds(error,now)===60
 )
})

test('a stalled GitHub permission body is unavailable, not a confirmed permission denial',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let stream,discarded=false,requests=0
 const reader=publicGodRepositoryReader('fake-key',async(_path,key)=>{
  requests++
  if(!key)return 'PUBLIC_FALLBACK_MUST_NOT_START'
  return githubFailed(new Response(new ReadableStream({
   start(controller){stream=controller},cancel(){discarded=true},
  }),{status:403}))
 },canReadPublicRepository)
 const pending=reader.read('/public').then(value=>({value}),error=>({error}))
 try{
  await new Promise(setImmediate)
  t.mock.timers.tick(10001)
  const outcome=await Promise.race([pending,new Promise(resolve=>setImmediate(()=>resolve(null)))])
  assert.equal(outcome?.error?.status,503)
  assert.equal(discarded,true)
  assert.equal(requests,1)
  assert.equal(reader.degraded,false)
 }finally{
  if(!discarded)stream.close()
  await pending
 }
})
test('cooldown honors both provider timers without affecting a different credential bucket', async()=>{
 const now=Date.now()
 const reset=Math.ceil(now/1000)+135
 const requests=[]
 const send=async()=>{
  requests.push(1)
  return Response.json({message:'provider-only details'},{status:403,headers:{
   'X-RateLimit-Remaining':'0','X-RateLimit-Reset':String(reset),'Retry-After':'60'
  }})
 }
 for(let secondTry=0;secondTry<=1;secondTry++){
  await assert.rejects(godGitHubRequest('fixture-limited-key',send),error=>
   error.retryAt===reset*1000 && error.status===429 && !error.message.includes('provider-only')
  )
 }
 assert.equal(requests.length,1)
 assert.equal((await godGitHubRequest('fixture-independent-key',async()=>Response.json({ok:true}))).status,200)
})

for(const [description,limit,advertised,abort,status] of [
 ['oversized declared body',32,'33',false,413],
 ['already cancelled read with a valid size',32,'32',true,503],
])test('Maker stops reading an '+description+' even if stream disposal never settles',async()=>{
 const stopped=new AbortController()
 if(abort)stopped.abort()
 let pulled=0,discarded=0
 const stream=new ReadableStream({
  pull(){pulled++},
  cancel(){discarded++;return new Promise(()=>{})},
 },{highWaterMark:0})
 const response=new Response(stream,{status:200,headers:{'content-length':advertised}})
 let timer
 try{
  await assert.rejects(Promise.race([
   godBoundedJson(response,limit,stopped.signal),
   new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Body disposal blocked the UI')),100)}),
  ]),{status,providerStatus:200})
  assert.equal(pulled,0)
  assert.equal(discarded,1)
 }finally{clearTimeout(timer)}
})

test('Maker validates streamed GitHub JSON even when no length is available',async()=>{
 const body='{"ok":true}',encoded=new TextEncoder().encode(body)
 const read=items=>new Response(new ReadableStream({
  start(stream){for(const value of items)stream.enqueue(value);stream.close()},
 }))
 assert.deepEqual(await godBoundedJson(read([encoded.subarray(0,5),encoded.subarray(5)]),encoded.length),{ok:true})
 await assert.rejects(godBoundedJson(read([encoded.subarray(0,5),encoded.subarray(5)]),encoded.length-1),{status:413})
 await assert.rejects(godBoundedJson(read([Uint8Array.of(0xff)]),64),{status:502})
})
