import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {GOD_ENVIRONMENTS} from '../lib/god-mode-environments.ts'

const endpoint=name=>new URL('../app/api/god/'+name+'/route.ts',import.meta.url).href
const sources=['platform-logs','cloudflare-logs'].map(endpoint)
const hooks=registerHooks({resolve(id,context,next){
 if(sources.includes(context.parentURL)){
  if(id==='@/lib/god-studio-server')return {url:'data:text/javascript,'+encodeURIComponent(`
   export const authorizeStudio=async()=>globalThis.logsRouteFixture
   export class StudioError extends Error{constructor(message,status){super(message);this.status=status}}
   export const studioResponse=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}})
   export const studioFailure=error=>studioResponse({error:error instanceof StudioError?error.message:'fixture unavailable'},error instanceof StudioError?error.status:503)
  `),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 }
 return next(id,context)
}})
const routes=await Promise.all(sources.map(source=>import(source))).finally(()=>hooks.deregister())
const stamp='2030-01-01T10:00:00Z'
const sourceName='auth_logs'
const fixtureSecret='synthetic-management-token'
const row={timestamp:stamp,source:sourceName,event_message:'synthetic only'}
const cfAccount='11'.repeat(16)
const cfToken='synthetic-observability-token'
const cfConfig=JSON.stringify({accountId:cfAccount,token:cfToken})
const cfEvent=script=>({timestamp:Date.parse(stamp),$metadata:{service:script,message:'synthetic only'}})

async function read(kind,{environment='main',body,configured=true,secret=fixtureSecret,limit=15,cfSettings=cfConfig,signal,readSecret}={}){
 const previous={NEXT_PUBLIC_SUPABASE_URL:process.env.NEXT_PUBLIC_SUPABASE_URL,CLOUDFLARE_OBSERVABILITY_CONFIG:process.env.CLOUDFLARE_OBSERVABILITY_CONFIG}
 const previousFetch=globalThis.fetch,requests=[],calls=[]
 const script=environment==='main'?'uptilldawn-main':'uptilldawn-crew'
 process.env.NEXT_PUBLIC_SUPABASE_URL=configured?'https://'+GOD_ENVIRONMENTS.main.supabaseProject+'.supabase.co':'https://fixture.invalid'
 if(cfSettings===null)delete process.env.CLOUDFLARE_OBSERVABILITY_CONFIG
 else process.env.CLOUDFLARE_OBSERVABILITY_CONFIG=cfSettings
 globalThis.logsRouteFixture={token:'synthetic-maker-session',client:{async rpc(name,args){
  calls.push([name,args])
  return readSecret?readSecret():{data:secret,error:null}
 }}}
 globalThis.fetch=async (url,options)=>{
  const path=new URL(url)
  assert.equal(options.redirect,'manual')
  assert.equal(options.cache,'no-store')
  if(kind==='platform'){
   assert.equal(path.origin,'https://api.supabase.com')
   assert.equal(path.pathname,'/v1/projects/'+GOD_ENVIRONMENTS[environment].supabaseProject+'/analytics/endpoints/logs')
   assert.equal(options.method,'GET')
   assert.equal(options.headers.Authorization,'Bearer '+fixtureSecret)
   assert.equal(Date.parse(path.searchParams.get('iso_timestamp_end'))-Date.parse(path.searchParams.get('iso_timestamp_start')),3600000)
   assert.match(path.searchParams.get('sql'),new RegExp('limit '+limit+'$'))
  }else{
   assert.equal(path.origin,'https://api.cloudflare.com')
   assert.equal(path.pathname,'/client/v4/accounts/'+cfAccount+'/workers/observability/telemetry/query')
   assert.equal(options.method,'POST')
   assert.equal(options.headers.Authorization,'Bearer '+cfToken)
   const query=JSON.parse(options.body)
   assert.equal(query.dry,true)
   assert.equal(query.view,'events')
   assert.equal(query.limit,limit)
   assert.deepEqual(query.parameters.filters,[{key:'$metadata.service',type:'string',operation:'eq',kind:'filter',value:script}])
  }
  requests.push(path)
  return body?body(script,options):kind==='platform'?Response.json({result:[row]}):
   Response.json({success:true,result:{events:{events:[cfEvent(script)]}}})
 }
 try{
  const request=new Request('https://fixture.invalid/logs?environment='+environment+'&limit='+limit,{signal})
  const result=await routes[kind==='platform'?0:1].GET(request)
  assert.equal(result.headers.get('cache-control'),'no-store')
  return {status:result.status,data:await result.json(),requests,calls}
 }finally{
  globalThis.fetch=previousFetch
  delete globalThis.logsRouteFixture
  for(const [name,value] of Object.entries(previous)){
   if(value===undefined)delete process.env[name];else process.env[name]=value
  }
 }
}
test('Original platform logs read only the selected environment in local fixtures and preserve valid rows',async()=>{
 for(const environment of ['main','production']){
  const r=await read('platform',{environment,body:()=>Response.json({result:[row,{...row,source:'unlisted',event_message:'hidden'},{...row,timestamp:'not recorded',event_message:'Malformed row'},{...row,event_message:'a'.repeat(2200)}]})})
  assert.equal(r.status,200)
  assert.deepEqual(r.calls,[['upt_god_database_secret',{p_token:'synthetic-maker-session'}]])
  assert.equal(r.requests.length,1)
  assert.deepEqual(r.data,{environment,source:'supabase-management',readOnly:true,windowMinutes:60,logs:[
   {timestamp:stamp,source:sourceName,message:'synthetic only'},{timestamp:stamp,source:sourceName,message:'a'.repeat(1800)}
  ]})
 }
})
test('Original Cloudflare logs show only the selected Worker and keep the query read-only in fixtures',async()=>{
 for(const environment of ['main','production']){
  const r=await read('cloudflare',{environment,body:script=>Response.json({success:true,result:{events:{events:[
   cfEvent(script),cfEvent('other-worker'),{...cfEvent(script),$workers:{scriptName:'retired-worker'}},{...cfEvent(script),timestamp:null},null
  ]}}})})
  const script=environment==='main'?'uptilldawn-main':'uptilldawn-crew'
  assert.equal(r.status,200)
  assert.deepEqual(r.calls,[])
  assert.equal(r.requests.length,1)
  assert.deepEqual(r.data,{environment,source:'cloudflare-workers',readOnly:true,windowMinutes:60,script,logs:[
   {timestamp:new Date(stamp).toISOString(),source:'Cloudflare · '+script,message:'synthetic only'},
  ]})
 }
})
for(const kind of ['platform','cloudflare']){
 test('Original '+kind+' logs distinguish actual empty data, invalid provider replies and missing authorization',async()=>{
  const empty=await read(kind,{body:()=>kind==='platform'?Response.json({result:[]}):Response.json({success:true,result:{events:{events:[]}}})})
  assert.equal(empty.status,200)
  assert.deepEqual(empty.data.logs,[])
  const settings=kind==='platform'?[[{secret:null},428,0],[{configured:false},503,0]]:[
   [{cfSettings:null},428,0],[{cfSettings:'{'},503,0],[{cfSettings:'{}'},503,0]
  ]
  for(const [options,status,count] of [...settings,
   [{limit:101},400,0],
   [{body:()=>new Response(fixtureSecret,{status:403})},403,1],
   [{body:()=>new Response(fixtureSecret,{status:503})},503,1],
   [{body:()=>Response.json(null)},502,1],
   [{body:()=>new Response('not json')},502,1],
   [{body:()=>new Response('{}',{headers:{'content-length':'1000001'}})},502,1],
   [{body:()=>new Response(new Uint8Array(1000001))},502,1]
  ]){
   const r=await read(kind,options)
   assert.equal(r.status,status)
   assert.equal(r.requests.length,count)
   assert.equal(r.data.logs,undefined)
   assert.doesNotMatch(JSON.stringify(r.data),new RegExp(fixtureSecret+'|'+cfToken))
  }
 })
}

test('Original Cloudflare logs release an interrupted stream without returning an empty snapshot',async()=>{
 const client=new AbortController()
 let ready,finish,cancelled=false,transport,timer
 const reading=new Promise(resolve=>{ready=resolve})
 const stream=new ReadableStream({start(c){finish=()=>c.close()},pull(){ready()},cancel(){cancelled=true}},{highWaterMark:0})
 const pending=read('cloudflare',{signal:client.signal,body:(_script,options)=>{
  transport=options.signal
  return new Response(stream)
 }})
 await reading
 client.abort()
 const result=await Promise.race([pending,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),300)})])
 clearTimeout(timer)
 if(!result){finish();await pending}
 assert.ok(result,'operator navigation must release the log stream')
 assert.equal(result.status,503)
 assert.equal(result.data.logs,undefined)
 assert.equal(result.requests.length,1)
 assert.equal(transport.aborted,true)
 assert.equal(cancelled,true)
})

test('Original Cloudflare logs time out a hung query and discard a delayed result',async t=>{
 let ready,finish,transport,cancelled=false
 const reading=new Promise(resolve=>{ready=resolve})
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const pending=read('cloudflare',{body:(_script,options)=>{
   transport=options.signal
   return new Promise(resolve=>{finish=resolve;ready()})
  }})
  await reading
  t.mock.timers.tick(15_000)
  const result=await pending
  assert.equal(result.status,503)
  assert.equal(result.data.logs,undefined)
  assert.equal(result.requests.length,1)
  assert.equal(transport.reason.name,'TimeoutError')
  finish(new Response(new ReadableStream({cancel(){cancelled=true}})))
  await new Promise(setImmediate)
  assert.equal(cancelled,true)
 }finally{t.mock.timers.reset()}
})

for(const phase of ['credential','body']){
 test('Original platform logs release a cancelled '+phase+' without requesting a new key',async()=>{
  const client=new AbortController()
  let started,finish,transport,cancelled=false,timer
  const startedRead=new Promise(resolve=>{started=resolve})
  const options={signal:client.signal}
  if(phase==='credential'){
   options.readSecret=()=>new Promise(resolve=>{finish=()=>resolve({data:fixtureSecret,error:null});started()})
  }else{
   const stream=new ReadableStream({start(c){finish=()=>c.close()},pull(){started()},cancel(){cancelled=true}},{highWaterMark:0})
   options.body=(_script,init)=>{transport=init.signal;return new Response(stream)}
  }
  const pending=read('platform',options)
  await startedRead
  client.abort()
  const result=await Promise.race([pending,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),300)})])
  clearTimeout(timer)
  if(!result){finish();await pending}
  assert.ok(result)
  assert.equal(result.status,503)
  assert.equal(result.data.logs,undefined)
  assert.equal(result.requests.length,phase==='credential'?0:1)
  if(phase==='credential'){finish();await new Promise(setImmediate);assert.equal(result.requests.length,0)}
  else{assert.equal(transport.aborted,true);assert.equal(cancelled,true)}
 })
}

test('Original platform logs distinguish a failed credential lookup from a confirmed absent credential',async()=>{
 const failed=await read('platform',{readSecret:async()=>({data:null,error:{message:'private internal error'}})})
 assert.equal(failed.status,503)
 assert.equal(failed.requests.length,0)
 assert.doesNotMatch(failed.data.error,/private internal/)
 const absent=await read('platform',{secret:null})
 assert.equal(absent.status,428)
 assert.equal(absent.requests.length,0)
})

test('Original log routes cannot present an entirely unusable provider sample as no logs',async()=>{
 const platform=await read('platform',{body:()=>Response.json({result:[null,{timestamp:7,source:sourceName}]})})
 const cloudflare=await read('cloudflare',{body:script=>Response.json({success:true,result:{events:{events:[
  {...cfEvent(script),timestamp:null},cfEvent('different-worker')
 ]}}})})
 for(const {status,data,requests} of [platform,cloudflare]){
  assert.equal(status,502)
  assert.equal(data.logs,undefined)
  assert.equal(requests.length,1)
 }
})

test('Original Cloudflare logs accept either confirmed source shape but not contradictory or absent identity',async()=>{
 for(const environment of ['main','production']){
  const r=await read('cloudflare',{environment,body:script=>Response.json({success:true,result:{events:{events:[
   {timestamp:Date.parse(stamp),source:'Worker only',$workers:{scriptName:script}},
   {timestamp:Date.parse(stamp),source:'Both agree',$metadata:{service:script},$workers:{scriptName:script}},
   {timestamp:Date.parse(stamp),source:'Missing both'},
   {timestamp:Date.parse(stamp),source:'Disagreement',$metadata:{service:'archived-fixture'},$workers:{scriptName:script}},
  ]}}})})
  assert.equal(r.status,200)
  assert.deepEqual(r.data.logs.map(row=>row.message),['Worker only','Both agree'])
  assert.equal(r.requests.length,1)
 }
})
