import assert from 'node:assert/strict'
import test from 'node:test'
import {prepareOfflineOcr} from '../lib/offline-ocr-precache.ts'

function browsers(t,{cache=true,discard=false}={}){
 const stored=new Set(),reads=[],writes=[]
 for(const [name,value] of [
  ['window',cache?{caches:{}}:{}],
  ['caches',{async open(name){
   assert.equal(name,'uptilldawn-ocr-v1')
   return {
    async match(url){reads.push(url);return stored.has(url)?new Response('cached'):undefined},
    async put(url){writes.push(url);if(!discard)stored.add(url)},
   }
  }}],
 ]){
  const before=Object.getOwnPropertyDescriptor(globalThis,name)
  Object.defineProperty(globalThis,name,{value,configurable:true})
  t.after(()=>{if(before)Object.defineProperty(globalThis,name,before);else delete globalThis[name]})
 }
 return {stored,reads,writes}
}
const runtimeFlush=()=>new Promise(resolve=>setImmediate(resolve))

test('offline OCR validates language and cache availability before issuing any request',async t=>{
 browsers(t,{cache:false})
 const fetch=t.mock.method(globalThis,'fetch',()=>assert.fail('unexpected asset fetch'))
 await assert.rejects(prepareOfflineOcr('spa'),{message:'offline_ocr_invalid_language'})
 await assert.rejects(prepareOfflineOcr('nld'),{message:'offline_ocr_cache_unavailable'})
 assert.equal(fetch.mock.callCount(),0)
})

test('offline OCR uses only bounded same-origin asset batches, preserves the existing cache and loads the chosen language',async t=>{
 const fixture=browsers(t)
 const progress=[]
 let current=0,peak=0
 const fetch=t.mock.method(globalThis,'fetch',async(url,options)=>{
  assert.match(url,/^\/vendor\/ocr\//)
  assert.equal(options.credentials,'omit')
  assert.equal(options.redirect,'error')
  current++;peak=Math.max(peak,current)
  await Promise.resolve()
  current--
  return new Response('asset fixture')
 })
 assert.equal(await prepareOfflineOcr('nld',(done,total)=>progress.push([done,total])),12)
 assert.deepEqual(progress,Array.from({length:13},(_,i)=>[i,12]))
 assert.equal(peak,3)
 assert.equal(fetch.mock.callCount(),12)
 assert.ok(fixture.stored.has('/vendor/ocr/lang/nld.traineddata.gz'))
 assert.equal(await prepareOfflineOcr('fra'),12)
 assert.equal(fetch.mock.callCount(),13)
 assert.ok(fixture.stored.has('/vendor/ocr/lang/fra.traineddata.gz'))
})

test('offline OCR reports unavailable assets and notices a cache that lost stored files',async t=>{
 browsers(t,{discard:true})
 const fetch=t.mock.method(globalThis,'fetch',()=>new Response(null,{status:503}))
 await assert.rejects(prepareOfflineOcr('eng'),{message:'offline_ocr_asset_unavailable'})
 fetch.mock.mockImplementation(()=>({ok:true,type:'opaque'}))
 await assert.rejects(prepareOfflineOcr('eng'),{message:'offline_ocr_asset_unavailable'})
 fetch.mock.mockImplementation(()=>new Response('asset fixture'))
 await assert.rejects(prepareOfflineOcr('eng'),{message:'offline_ocr_cache_incomplete'})
})

test('a stalled offline asset stops blocking and a retry fetches only missing files',async t=>{
 const fixture=browsers(t)
 t.mock.timers.enable({apis:['setTimeout']})
 let stalledSignal,finished
 const failUrl='/vendor/ocr/manifest.json'
 const fetch=t.mock.method(globalThis,'fetch',(url,options)=>{
  if(url!==failUrl)return Promise.resolve(new Response('asset fixture'))
  stalledSignal=options.signal
  return new Promise((_,reject)=>stalledSignal?.addEventListener('abort',()=>reject(stalledSignal.reason),{once:true}))
 })
 void prepareOfflineOcr('deu').then(()=>{finished='false success'},error=>{finished=error.name})
 await runtimeFlush()
 assert.equal(fetch.mock.callCount(),3)
 t.mock.timers.tick(45000)
 await runtimeFlush()
 assert.equal(finished,'TimeoutError')
 assert.equal(stalledSignal.aborted,true)
 assert.equal(fixture.stored.size,2)
 const attempts=[]
 fetch.mock.mockImplementation((url)=>{attempts.push(url);return new Response('asset fixture')})
 assert.equal(await prepareOfflineOcr('deu'),12)
 assert.equal(attempts.length,10)
 assert.equal(attempts[0],failUrl)
})

test('leaving the offline preparation view aborts the request and ignores late asset bodies',async t=>{
 const fixture=browsers(t),controller=new AbortController()
 const waiting=[]
 const fetch=t.mock.method(globalThis,'fetch',()=>new Promise(resolve=>waiting.push(resolve)))
 const progress=[]
 const run=prepareOfflineOcr('nld',(done)=>progress.push(done),controller.signal)
 await runtimeFlush()
 controller.abort()
 await assert.rejects(run,{name:'AbortError'})
 for(const complete of waiting)complete(new Response('late asset'))
 await runtimeFlush()
 assert.equal(fetch.mock.callCount(),3)
 assert.deepEqual(progress,[0])
 assert.deepEqual(fixture.writes,[])
})
