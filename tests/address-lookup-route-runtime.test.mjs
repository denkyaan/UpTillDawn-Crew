import {addressRpc} from '../modern/tests/fixtures/address-rpc.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {nativeGeoapifyAutocompleteResponse as main} from '../modern/src/api/native-standalone-routes.ts'

const nextRoute=new URL('../app/api/geocode/autocomplete/route.ts',import.meta.url).href
const geoapify=new URL('../lib/geoapify.ts',import.meta.url).href
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===nextRoute||ctx.parentURL===geoapify){
  if(id==='next/server')return next('next/server.js',ctx)
  if(id==='server-only')return {url:'data:text/javascript,export {}',shortCircuit:true}
  if(id==='@/lib/supabase/crew-server')return {url:'data:text/javascript,export const createClient=async()=>globalThis.__lookupFixture',shortCircuit:true}
  if(id.startsWith('@/lib/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 }
 return next(id,ctx)
}})
const {GET:next}=await import(nextRoute).finally(()=>hook.deregister())
const place={place_id:'test-location',name:'Testzaal',formatted:'Teststraat 7, 3000 Teststad',
 address_line1:'Teststraat 7',address_line2:'3000 Teststad',lat:50.8,lon:4.7,street:'Teststraat',
 housenumber:'7',postcode:'3000',city:'Teststad',country_code:'be'}
const key='fixture-address-service-no-network'
const open={data:true,error:null}
const allowed={data:{allowed:true,retry_after:0},error:null}
const authId='1943397b-a8c0-496c-9e44-2051a3303341'
async function route(t,runtime,{lang='nl',query='Teststraat',results=[place],payload,profile=open,
 rate=allowed,token=key,response,actor={id:authId},controller=new AbortController(),onProvider}= {}){
 const calls=[],upstream=[]
 const url=new URL('http://127.0.0.1/api/geocode/autocomplete')
 if(lang!==null)url.searchParams.set('lang',lang)
 if(query!==null)url.searchParams.set('q',query)
 const db={auth:{getUser:async()=>({data:{user:actor},error:null})},rpc:addressRpc(async(name,signal)=>{
  calls.push(name)
  assert.ok(['upt_is_approved','upt_geoapify_rate_limit'].includes(name))
  const value=name==='upt_is_approved'?profile:rate
  return typeof value==='function'?value(signal):value
 })}
 const mock=t.mock.method(globalThis,'fetch',async(input,options)=>{
  const outbound=new URL(input)
  assert.equal(outbound.origin,'https://api.geoapify.com')
  assert.equal(outbound.pathname,'/v1/geocode/autocomplete')
  assert.equal(options.cache,'no-store')
  assert.equal(outbound.searchParams.get('apiKey'),key)
  upstream.push(outbound)
  onProvider?.(options.signal)
  return response??Response.json(payload===undefined?{results}:payload)
 })
 globalThis.__lookupFixture=db
 const previous=process.env.GEOAPIFY_API_KEY
 if(token)process.env.GEOAPIFY_API_KEY=token
 else delete process.env.GEOAPIFY_API_KEY
 try{
  const res=runtime==='Main'?await main(db,new Request(url,{signal:controller.signal}),token):await next({nextUrl:url,signal:controller.signal})
  assert.equal(res.headers.get('cache-control'),'no-store')
  return {res,calls,upstream}
 }finally{
  mock.mock.restore()
  delete globalThis.__lookupFixture
  if(previous===undefined)delete process.env.GEOAPIFY_API_KEY
  else process.env.GEOAPIFY_API_KEY=previous
 }
}
for(const runtime of ['Main','Next']){
 test(runtime+' keeps address search retryable on unconfirmed approval or throttle',async t=>{
  for(const [fixture,calls] of [
   [{profile:{data:null,error:{message:'fixture unavailable'}}},['upt_is_approved']],
   [{profile:{data:null,error:null}},['upt_is_approved']],
   [{profile:{data:'true',error:null}},['upt_is_approved']],
   [{rate:{data:{},error:null}},['upt_is_approved','upt_geoapify_rate_limit']],
   [{rate:{data:{allowed:'false',retry_after:9},error:null}},['upt_is_approved','upt_geoapify_rate_limit']],
  ]){
   const out=await route(t,runtime,fixture)
   assert.equal(out.res.status,503)
   assert.equal(out.res.headers.get('retry-after'),null)
   assert.deepEqual(out.calls,calls)
   assert.deepEqual(out.upstream,[])
  }
 })
 test(runtime+' only treats a verified empty provider result as no addresses',async t=>{
  for(const payload of [{},{results:null},{results:'unavailable'},{results:[{name:'Incomplete place'}]},{results:[null]},{results:Array(101).fill(place)}]){
   const {res,upstream}=await route(t,runtime,{payload})
   assert.equal(upstream.length,1)
   assert.equal(res.status,502)
   assert.deepEqual(await res.json(),{error:'Locaties konden niet worden opgezocht.'})
  }
  const {res}=await route(t,runtime,{results:[]})
  assert.equal(res.status,200)
  assert.deepEqual(await res.json(),{results:[]})
 })
 test(runtime+' never loses usable suggestions because other rows are incomplete',async t=>{
  const {res}=await route(t,runtime,{results:[place,null,{...place,place_id:'invalid',lat:99},place]})
  assert.equal(res.status,200)
  const {results}=await res.json()
  assert.equal(results.length,1)
  assert.deepEqual(results[0],{id:'test-location',name:'Testzaal',formatted:place.formatted,
   addressLine1:'Teststraat 7',addressLine2:'3000 Teststad',latitude:50.8,longitude:4.7,
   resultType:'unknown',streetAddress:'Teststraat 7',postalCode:'3000',city:'Teststad',countryCode:'BE'})
 })
 test(runtime+' approved local autocomplete sends one scoped request in each language',async t=>{
  for(const lang of ['nl','fr','en','de','unknown']){
   const {res,upstream,calls}=await route(t,runtime,{lang,query:'  Teststraat 7  '})
   assert.equal(res.status,200)
   assert.deepEqual(calls,['upt_is_approved','upt_geoapify_rate_limit'])
   assert.equal(upstream.length,1)
   assert.equal(upstream[0].searchParams.get('lang'),lang==='unknown'?'nl':lang)
   assert.equal(upstream[0].searchParams.get('text'),'Teststraat 7')
   assert.equal(upstream[0].searchParams.get('limit'),'6')
  }
 })
 test(runtime+' handles missing input and a valid retry delay without fabricated results',async t=>{
  const blank=await route(t,runtime,{lang:null,query:null})
  assert.deepEqual(await blank.res.json(),{results:[]})
  assert.deepEqual(blank.calls,['upt_is_approved'])
  assert.deepEqual(blank.upstream,[])
  const defaultLocale=await route(t,runtime,{lang:null})
  assert.equal(defaultLocale.res.status,200)
  assert.equal(defaultLocale.upstream[0].searchParams.get('lang'),'nl')
  for(const retry_after of [undefined,0,-1,'9',2.5]){
   const blocked=await route(t,runtime,{rate:{data:{allowed:false,retry_after},error:null}})
   assert.equal(blocked.res.status,429)
   assert.equal(blocked.res.headers.get('retry-after'),'60')
   assert.deepEqual(blocked.upstream,[])
  }
 })
 test(runtime+' blocked and over-limit requests do not reach the provider',async t=>{
  for(const [fixture,status,calls] of [
   [{query:'a'},200,['upt_is_approved']],
   [{query:'a'.repeat(201)},400,['upt_is_approved']],
   [{profile:{data:false,error:null}},403,['upt_is_approved']],
   [{rate:{data:null,error:{message:'fixture unavailable'}}},503,['upt_is_approved','upt_geoapify_rate_limit']],
   [{rate:{data:{allowed:false,retry_after:9}}},429,['upt_is_approved','upt_geoapify_rate_limit']],
   [{token:''},503,['upt_is_approved','upt_geoapify_rate_limit']],
  ]){
   const out=await route(t,runtime,fixture)
   assert.equal(out.res.status,status)
   assert.deepEqual(out.calls,calls)
   assert.deepEqual(out.upstream,[])
   if(status===429)assert.equal(out.res.headers.get('retry-after'),'9')
   if(fixture.token==='')assert.equal((await out.res.json()).code,'lookup_unconfigured')
  }
 })
}
test('Next address screen with expired sign-in never reaches address configuration',async t=>{
 const out=await route(t,'Next',{actor:null})
 assert.equal(out.res.status,401)
 assert.deepEqual(out.calls,[])
 assert.deepEqual(out.upstream,[])
})

for(const runtime of ['Main','Next']){
 for(const stage of ['profile','rate']){
  test(runtime+' aborts stalled '+stage+' without replay or provider access',async t=>{
   t.mock.timers.enable({apis:['setTimeout']})
   let start,finish,signal
   const started=new Promise(resolve=>{start=resolve})
   const response=route(t,runtime,{[stage]:s=>{signal=s;return new Promise(resolve=>{finish=resolve;start()})}})
   await started
   t.mock.timers.tick(2_000)
   const result=await response
   assert.equal(result.res.status,503)
   assert.equal(signal.aborted,true)
   finish(stage==='profile'?open:allowed)
   await Promise.resolve()
   assert.deepEqual(result.calls,stage==='profile'?['upt_is_approved']:['upt_is_approved','upt_geoapify_rate_limit'])
   assert.deepEqual(result.upstream,[])
  })
 }
 test(runtime+' cancels provider body and never reports empty success on deadline',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  let start, cancelCount=0
  const started=new Promise(resolve=>{start=resolve})
  const stream=new ReadableStream({pull(){start();return new Promise(()=>{})},cancel(){cancelCount++}})
  let sent
  const providerStarted=new Promise(resolve=>{sent=resolve})
  const pending=route(t,runtime,{response:new Response(stream),onProvider:sent})
  await providerStarted
  await started
  // The provider is already running; timeout must cover a partial response.
  t.mock.timers.tick(5_000)
  const {res,upstream}=await pending
  assert.equal(res.status,502)
  assert.equal(upstream.length,1)
  assert.equal(cancelCount,1)
 })
 test(runtime+' does not start provider after the client abandons a pending throttle',async t=>{
  const controller=new AbortController()
  let start,finish
  const started=new Promise(resolve=>{start=resolve})
  const pending=route(t,runtime,{controller,rate:()=>new Promise(resolve=>{finish=resolve;start()})})
  await started
  controller.abort()
  finish(allowed)
  const {res,calls,upstream}=await pending
  assert.equal(res.status,503)
  assert.deepEqual(calls,['upt_is_approved','upt_geoapify_rate_limit'])
  assert.deepEqual(upstream,[])
 })
}
