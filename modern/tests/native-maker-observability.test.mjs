import test from "node:test"
import assert from "node:assert/strict"
import app from "../src/api/worker.ts"
import {makerObservabilityResponse} from "../src/api/native-maker-observability.ts"

const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const qa="https://npbjrtiolqperdgljnhi.supabase.co"
const env={SUPABASE_URL:qa}
const cookie="uptilldawn-god-session=maker-qa-token"
function request(path,headers={}){return new Request(origin+path,{headers})}
function fixture({session=true,secret=null}={}){
 const calls=[]
 const db={rpc:async(name,args)=>{
  calls.push([name,args])
  if(name==="upt_god_session_valid")return {data:session,error:null}
  if(name==="upt_god_maker_log_snapshot")return {data:{errors:[],recovery:[],audit:[]},error:null}
  if(name==="upt_god_database_secret")return {data:secret,error:null}
  throw Error("Unapproved Maker RPC: "+name)
 }}
 return {db,calls}
}
test("all three original observability routes require the expiring private God cookie",async()=>{
 for(const path of ["/api/god/logs","/api/god/platform-logs?environment=main",
  "/api/god/cloudflare-logs?environment=main"]){
  const f=fixture()
  const r=await makerObservabilityResponse(f.db,request(path),"",env,path.split("?")[0])
  assert.equal(r.status,401,path)
  assert.deepEqual(f.calls,[])
  const bad=fixture({session:false})
  const denied=await makerObservabilityResponse(bad.db,request(path),cookie,env,path.split("?")[0])
  assert.equal(denied.status,401)
  assert.deepEqual(bad.calls,[["upt_god_session_valid",{p_token:"maker-qa-token"}]])
 }
})
test("cross-origin Maker requests are rejected before any RPC or provider call",async()=>{
 for(const [name,headers] of [
  ["origin",{Origin:"https://attacker.invalid"}],
  ["fetch-site",{"Sec-Fetch-Site":"cross-site"}]
 ]){
  const f=fixture()
  const result=await makerObservabilityResponse(f.db,request("/api/god/logs",headers),cookie,env,"/api/god/logs")
  assert.equal(result.status,403,name)
  assert.deepEqual(f.calls,[])
 }
})
test("Main native Maker logs preserve the original snapshot, source and bounded limit",async()=>{
 const f=fixture()
 const result=await makerObservabilityResponse(f.db,request("/api/god/logs?limit=17"),
  cookie,env,"/api/god/logs")
 assert.equal(result.status,200)
 assert.deepEqual(await result.json(),{logs:{errors:[],recovery:[],audit:[]},
  environment:"main",source:"authenticated environment"})
 assert.equal(result.headers.get("cache-control"),"no-store")
 assert.deepEqual(f.calls,[
  ["upt_god_session_valid",{p_token:"maker-qa-token"}],
  ["upt_god_maker_log_snapshot",{p_token:"maker-qa-token",p_limit:17}]
 ])
})
test("production Maker diagnostics need the independent Management credential",async()=>{
 const f=fixture()
 const r=await makerObservabilityResponse(f.db,
  request("/api/god/logs?environment=production"),cookie,env,"/api/god/logs")
 assert.equal(r.status,428)
 assert.deepEqual(f.calls.map(c=>c[0]),["upt_god_session_valid","upt_god_database_secret"])
 const p=fixture()
 const platform=await makerObservabilityResponse(p.db,
  request("/api/god/platform-logs?environment=production"),cookie,env,"/api/god/platform-logs")
 assert.equal(platform.status,428)
 assert.deepEqual(p.calls.map(c=>c[0]),["upt_god_session_valid","upt_god_database_secret"])
})
test("invalid limits, environments and Cloudflare parameters are rejected without upstream calls",async()=>{
 for(const [path,expected] of [
  ["/api/god/logs?limit=101","/api/god/logs"],
  ["/api/god/logs?environment=other","/api/god/logs"],
  ["/api/god/platform-logs?environment=main&limit=999","/api/god/platform-logs"],
  ["/api/god/cloudflare-logs?environment=production&minutes=61","/api/god/cloudflare-logs"],
  ["/api/god/cloudflare-logs?environment=main&token=leak","/api/god/cloudflare-logs"]
 ]){
  const f=fixture()
  const result=await makerObservabilityResponse(f.db,request(path),cookie,env,expected)
  assert.equal(result.status,400,path)
  assert.equal(f.calls.length,1)
 }
})
test("Cloudflare is not queried without a separately configured Observability token",async()=>{
 const f=fixture()
 const res=await makerObservabilityResponse(f.db,
  request("/api/god/cloudflare-logs?environment=main"),cookie,env,"/api/god/cloudflare-logs")
 assert.equal(res.status,428)
 assert.deepEqual(f.calls.map(c=>c[0]),["upt_god_session_valid"])
})
test("Cloudflare results are double-filtered to the exact requested Worker name",async()=>{
 const f=fixture()
 const originalFetch=globalThis.fetch
 const calls=[]
 globalThis.fetch=async (url,options)=>{
  calls.push({url:String(url),headers:options.headers,body:JSON.parse(options.body)})
  return Response.json({success:true,result:{events:{events:[
   {timestamp:1730000000000,$metadata:{service:"uptilldawn-main",message:"safe"}},
   {timestamp:1730000000000,$metadata:{service:"other-app",message:"different customer"}},
   {timestamp:1730000000000,$metadata:{service:"uptilldawn-main",message:"Ambiguous source"},$workers:{scriptName:"retired-worker"}},
   {timestamp:1730000000000,$metadata:{service:"uptilldawn-crew",message:"production secret"}}
  ]}}})
 }
 try{
  const res=await makerObservabilityResponse(f.db,request("/api/god/cloudflare-logs?environment=main"),
   cookie,{...env,CLOUDFLARE_OBSERVABILITY_CONFIG:JSON.stringify({accountId:"a".repeat(32),token:"b".repeat(24)})},
   "/api/god/cloudflare-logs")
  assert.equal(res.status,200)
  const body=await res.json()
  assert.equal(body.logs.length,1)
  assert.equal(body.logs[0].message,"safe")
  assert.equal(calls.length,1)
  assert.ok(calls[0].url.startsWith("https://api.cloudflare.com/client/v4/accounts/"))
  assert.equal(calls[0].body.parameters.filters[0].value,"uptilldawn-main")
 }finally{globalThis.fetch=originalFetch}
})
test("Main-QA Worker anonymous GETs for the three native routes never proxy to Next",async()=>{
 let sourceCalls=0
 const workerEnv={
  SUPABASE_URL:qa,SUPABASE_ANON_KEY:"sb_publishable_fixture",
  UPT_MIGRATION_ALLOW_WRITES:"false",
  MAIN_AUTH:{fetch:async()=>{sourceCalls++;throw Error("LEGACY_PROXY_NOT_ALLOWED")}}
 }
 for(const path of ["/api/god/logs","/api/god/platform-logs","/api/god/cloudflare-logs"]){
  const r=await app.request(origin+path,{},workerEnv)
  assert.equal(r.status,401,path)
 }
 assert.equal(sourceCalls,0)
})

test('Main platform logs use only the signed read-only source and bounded visible messages',async t=>{
 const f=fixture({secret:'synthetic-management-token'})
 const requested=[]
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  requested.push([new URL(url),options])
  return Response.json({result:[
   {timestamp:'2035-01-01T10:00:00Z',source:'edge_logs',event_message:'a'.repeat(2200)},
   {timestamp:'2035-01-01T10:01:00Z',source:'not-supported',event_message:'must not appear'},
   {timestamp:'2035-01-01T10:02:00Z',source:'auth_logs',event_message:null},
   {timestamp:'not recorded',source:'postgres_logs',event_message:'Malformed row'},
   {timestamp:0,source:'postgres_logs',event_message:'invalid fixture time type'},
  ]})
 })
 const response=await makerObservabilityResponse(f.db,request('/api/god/platform-logs?environment=main&limit=5'),cookie,env,'/api/god/platform-logs')
 assert.equal(response.status,200)
 assert.equal(response.headers.get('cache-control'),'no-store')
 assert.deepEqual(await response.json(),{
  environment:'main',source:'supabase-management',readOnly:true,windowMinutes:60,logs:[
   {timestamp:'2035-01-01T10:00:00Z',source:'edge_logs',message:'a'.repeat(1800)},
   {timestamp:'2035-01-01T10:02:00Z',source:'auth_logs',message:''},
  ],
 })
 assert.equal(requested.length,1)
 const [[url,options]]=requested
 assert.equal(url.origin,'https://api.supabase.com')
 assert.equal(url.pathname,'/v1/projects/npbjrtiolqperdgljnhi/analytics/endpoints/logs')
 assert.equal(url.searchParams.get('sql'),'select timestamp,source,event_message from logs order by timestamp desc limit 5')
 assert.equal(Date.parse(url.searchParams.get('iso_timestamp_end'))-Date.parse(url.searchParams.get('iso_timestamp_start')),3600000)
 assert.equal(options.method??'GET','GET')
 assert.deepEqual(f.calls.map(x=>x[0]),['upt_god_session_valid','upt_god_database_secret'])
})
test('unavailable Main platform logs report unknown, not fake empty results or credential text',async t=>{
 const token='synthetic-management-token'
 const statuses=[
  [()=>new Response(token,{status:403}),403,/analytics:read/],
  [()=>new Response(token,{status:503}),503,/momenteel niet beschikbaar/],
  [()=>Response.json({error:token}),502,/geen geldige gegevens/],
  [()=>new Response('not json'),502,/onverwacht formaat/],
  [()=>new Response('{}',{headers:{'content-length':'1000001'}}),502,/onverwacht formaat/],
  [()=>new Response(new Uint8Array(1000001)),502,/onverwacht formaat/],
  [()=>new Response(null),502,/onverwacht formaat/],
 ]
 let responseFixture=()=>assert.fail('provider called before fixture selected')
 const mock=t.mock.method(globalThis,'fetch',async()=>responseFixture())
 for(const [fixtureResponse,status,message] of statuses){
  responseFixture=fixtureResponse
  const f=fixture({secret:token})
  const result=await makerObservabilityResponse(f.db,request('/api/god/platform-logs?environment=main'),cookie,env,'/api/god/platform-logs')
  assert.equal(result.status,status)
  const text=await result.text()
  assert.match(JSON.parse(text).error,message)
  assert.ok(!text.includes(token))
  assert.equal(JSON.parse(text).logs,undefined)
 }
 assert.equal(mock.mock.callCount(),statuses.length)
})

test('cross-environment Maker logs validate all three row shapes and never re-use the session credential',async()=>{
 const originalFetch=globalThis.fetch
 const fixtureKey='fixture-only-management-key'
 for(const [rows,expected] of [[[],200],[[{id:'malformed fixture row'}],502]]){
  const f=fixture({secret:fixtureKey}),calls=[]
  globalThis.fetch=async(url,config)=>{
   const body=JSON.parse(config.body)
   assert.equal(config.headers.Authorization,'Bearer '+fixtureKey)
   assert.equal(body.read_only,true)
   assert.equal(config.signal.aborted,false)
   calls.push(String(url))
   return Response.json(rows)
  }
  try{
   const result=await makerObservabilityResponse(f.db,request('/api/god/logs?environment=production&limit=5'),cookie,env,'/api/god/logs')
   assert.equal(result.status,expected)
   assert.equal(calls.length,3)
   assert.ok(calls.every(path=>path==='https://api.supabase.com/v1/projects/eakoavcieossazqzplke/database/query'))
  }finally{globalThis.fetch=originalFetch}
 }
})
test('Maker logs distinguish a cancelled credential read from a missing key',async()=>{
 const controller=new AbortController()
 const f=fixture({secret:null})
 const read=f.db.rpc
 f.db.rpc=(name,args)=>{
  if(name!=='upt_god_database_secret')return read(name,args)
  const pending=new Promise(()=>{})
  pending.abortSignal=signal=>{queueMicrotask(()=>controller.abort());assert.equal(signal.aborted,false);return pending}
  return pending
 }
 const result=await makerObservabilityResponse(f.db,
  new Request(origin+'/api/god/logs?environment=production',{signal:controller.signal}),cookie,env,'/api/god/logs')
 assert.equal(result.status,503)
 assert.doesNotMatch((await result.json()).error,/Koppel/)
})

test('Main Cloudflare logs release an interrupted stream without returning an empty snapshot',async t=>{
 const client=new AbortController(),f=fixture()
 let ready,finish,cancelled=false,transport,timer
 const reading=new Promise(resolve=>{ready=resolve})
 const stream=new ReadableStream({start(c){finish=()=>c.close()},pull(){ready()},cancel(){cancelled=true}},{highWaterMark:0})
 const fetch=t.mock.method(globalThis,'fetch',async(_url,options)=>{
  transport=options.signal
  return new Response(stream)
 })
 const req=new Request(request('/api/god/cloudflare-logs?environment=main'),{signal:client.signal})
 const pending=makerObservabilityResponse(f.db,req,cookie,
  {...env,CLOUDFLARE_OBSERVABILITY_CONFIG:JSON.stringify({accountId:'a'.repeat(32),token:'b'.repeat(24)})},
  '/api/god/cloudflare-logs')
 await reading
 client.abort()
 const result=await Promise.race([pending,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),300)})])
 clearTimeout(timer)
 if(!result){finish();await pending}
 assert.ok(result,'operator navigation must release the log stream')
 assert.equal(result.status,503)
 assert.equal((await result.json()).logs,undefined)
 assert.equal(fetch.mock.callCount(),1)
 assert.equal(transport.aborted,true)
 assert.equal(cancelled,true)
})

test('Main Cloudflare distinguishes a denied token and unavailable service without reading either response body',async t=>{
 const f=fixture(),statuses=[403,503],signals=[]
 const fetch=t.mock.method(globalThis,'fetch',async(_url,options)=>{
  signals.push(options.signal)
  const status=statuses.shift()
  return new Response('synthetic private upstream detail',{status})
 })
 const path='/api/god/cloudflare-logs'
 for(const status of [403,503]){
  const res=await makerObservabilityResponse(f.db,request(path+'?environment=main'),cookie,
   {...env,CLOUDFLARE_OBSERVABILITY_CONFIG:JSON.stringify({accountId:'a'.repeat(32),token:'b'.repeat(24)})},path)
  assert.equal(res.status,status)
  const body=await res.json()
  assert.equal(body.logs,undefined)
  assert.doesNotMatch(body.error,/synthetic private/)
  assert.match(body.error,status===403?/queryrechten/:/tijdelijk niet beschikbaar/)
 }
 assert.equal(fetch.mock.callCount(),2)
 assert.equal(new Set(signals).size,2)
})

for(const phase of ['credential','body']){
 test('Main platform logs release a cancelled '+phase+' without requesting a new key',async t=>{
  const client=new AbortController(),f=fixture()
  let started,finish,transport,cancelled=false,timer
  const reading=new Promise(resolve=>{started=resolve})
  const rpc=f.db.rpc,secret='synthetic-management-key'
  f.db.rpc=(name,args)=>{
   if(name!=='upt_god_database_secret')return rpc(name,args)
   if(phase==='body')return Promise.resolve({data:secret,error:null})
   return new Promise(resolve=>{finish=()=>resolve({data:secret,error:null});started()})
  }
  const fetch=t.mock.method(globalThis,'fetch',async(_url,options)=>{
   if(phase==='credential')assert.fail('cancelled credential read must not start provider transport')
   transport=options.signal
   return new Response(new ReadableStream({start(c){finish=()=>c.close()},pull(){started()},cancel(){cancelled=true}},{highWaterMark:0}))
  })
  const req=new Request(request('/api/god/platform-logs?environment=main'),{signal:client.signal})
  const pending=makerObservabilityResponse(f.db,req,cookie,env,'/api/god/platform-logs')
  await reading
  client.abort()
  const result=await Promise.race([pending,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),300)})])
  clearTimeout(timer)
  if(!result){finish();await pending}
  assert.ok(result)
  assert.equal(result.status,503)
  assert.equal((await result.json()).logs,undefined)
  if(phase==='credential'){finish();await new Promise(setImmediate);assert.equal(fetch.mock.callCount(),0)}
  else{assert.equal(fetch.mock.callCount(),1);assert.equal(transport.aborted,true);assert.equal(cancelled,true)}
 })
}

test('Main platform logs distinguish a failed credential lookup from a confirmed absent credential',async t=>{
 const f=fixture(),rpc=f.db.rpc
 f.db.rpc=(name,args)=>name==='upt_god_database_secret'
  ?Promise.resolve({data:null,error:{message:'private internal error'}}):rpc(name,args)
 const fetch=t.mock.method(globalThis,'fetch',async()=>assert.fail('unconfirmed credentials must not reach network'))
 const path='/api/god/platform-logs'
 const failed=await makerObservabilityResponse(f.db,request(path+'?environment=main'),cookie,env,path)
 assert.equal(failed.status,503)
 assert.doesNotMatch((await failed.json()).error,/private internal/)
 const absent=await makerObservabilityResponse(fixture().db,request(path+'?environment=main'),cookie,env,path)
 assert.equal(absent.status,428)
 assert.equal(fetch.mock.callCount(),0)
})

test('native cross-environment logs release all unfinished response bodies on navigation',async t=>{
 const parent=new AbortController(),start=Promise.withResolvers(),streams=[]
 let reads=0,cancels=0
 const f=fixture({secret:'fixture-management-key'})
 const provider=t.mock.method(globalThis,'fetch',async()=>new Response(new ReadableStream({
  start(controller){streams.push(controller)},pull(){if(++reads===3)start.resolve()},cancel(){cancels++},
 },{highWaterMark:0})))
 const req=new Request(request('/api/god/logs?environment=production'),{signal:parent.signal})
 const pending=makerObservabilityResponse(f.db,req,cookie,env,'/api/god/logs')
 await start.promise
 parent.abort()
 const result=await pending
 try{
  assert.equal(result.status,503)
  assert.equal((await result.json()).logs,undefined)
  assert.equal(provider.mock.callCount(),3)
  assert.equal(cancels,3,'each started response body must be released')
 }finally{if(cancels===0)for(const stream of streams)stream.close()}
})

for(const scope of ['platform','cloudflare'])test('Main '+scope+' logs reject a non-empty but unusable sample',async t=>{
 const f=fixture({secret:'synthetic-management-token'}),path=scope==='platform'?'/api/god/platform-logs':'/api/god/cloudflare-logs'
 const script='uptilldawn-main',other='unrelated-fixture'
 const payload=scope==='platform'?{result:[null,{timestamp:7,source:'auth_logs'}]}:
  {success:true,result:{events:{events:[{timestamp:null,$metadata:{service:script}},{timestamp:1700000000000,$metadata:{service:other}}]}}}
 const fetch=t.mock.method(globalThis,'fetch',async()=>Response.json(payload))
 const response=await makerObservabilityResponse(f.db,request(path+'?environment=main'),cookie,
  {...env,CLOUDFLARE_OBSERVABILITY_CONFIG:JSON.stringify({accountId:'a'.repeat(32),token:'b'.repeat(24)})},path)
 assert.equal(response.status,502)
 const reply=await response.json()
 assert.equal(reply.logs,undefined)
 assert.doesNotMatch(JSON.stringify(reply),/unrelated-fixture|synthetic-management-token/)
 assert.equal(fetch.mock.callCount(),1)
})

test('Worker platform logs do not return a successful empty snapshot for a malformed date',async t=>{
 const f=fixture({secret:'synthetic-management-token'})
 t.mock.method(globalThis,'fetch',async()=>Response.json({result:[
  {timestamp:'date not recorded',source:'auth_logs',event_message:'Synthetic malformed event'},
 ]}))
 const response=await makerObservabilityResponse(f.db,request('/api/god/platform-logs?environment=main'),cookie,env,'/api/god/platform-logs')
 assert.equal(response.status,502)
 assert.equal(response.headers.get('cache-control'),'no-store')
 assert.equal((await response.json()).logs,undefined)
})

test('Main Maker logs keep a confirmed empty subsection separate from unavailable diagnostic rows and can refresh cleanly',async t=>{
 const upstream=t.mock.method(globalThis,'fetch',async()=>assert.fail('Main logs must use signed local snapshot only'))
 const seen=[]
 const errorRow={id:'fixture error',error_name:null,error_message:'Fictional inventory lookup interrupted',
  route:'/inventory',status:'failed',created_at:'2026-03-16T18:00:00.010001Z'}
 const recoveryRow={id:'fixture check',check_type:'local',status:'checked',checked_at:'2026-03-16T18:00:01.010001Z'}
 const auditRow={id:'fixture audit',action:'read',entity_type:'event',created_at:'2026-03-16T18:00:02.010001Z'}
 let snapshot
 const db={rpc(name,args){
  seen.push([name,args])
  const query={retry(enabled){assert.equal(enabled,false);return query},abortSignal(signal){
   assert.equal(signal.aborted,false)
   if(name==='upt_god_session_valid')return Promise.resolve({data:true,error:null})
   assert.equal(name,'upt_god_maker_log_snapshot')
   if(snapshot instanceof Error)throw snapshot
   return Promise.resolve(snapshot)
  }}
  return query
 }}
 for(const [receipt,status,expected] of [
  [{data:{errors:[errorRow],recovery:[],audit:null},error:null},200,{errors:[errorRow],recovery:[],audit:null}],
  [{data:{errors:[{...errorRow,created_at:'2026-02-29T18:00:00Z'}],recovery:[recoveryRow],audit:[]},error:null},200,
   {errors:null,recovery:[recoveryRow],audit:[]}],
  [{data:{errors:[errorRow,errorRow],recovery:[],audit:[auditRow]},error:null},200,{errors:null,recovery:[],audit:[auditRow]}],
  [{data:{errors:null,recovery:null,audit:null},error:null},503,null],
  [{data:{errors:[],recovery:[],audit:[]},error:{message:'snapshot temporarily unavailable'}},503,null],
  [new Error('Fixture offline'),503,null],
  [{data:{errors:[errorRow],recovery:[recoveryRow],audit:[auditRow]},error:null},200,
   {errors:[errorRow],recovery:[recoveryRow],audit:[auditRow]}],
 ]){
  snapshot=receipt
  const response=await makerObservabilityResponse(db,request('/api/god/logs?limit=1'),cookie,env,'/api/god/logs')
  assert.equal(response.status,status)
  assert.equal(response.headers.get('cache-control'),'no-store')
  const result=await response.json()
  if(expected)assert.deepEqual(result,{logs:expected,environment:'main',source:'authenticated environment'})
  else assert.equal(result.logs,undefined)
 }
 assert.deepEqual(seen,Array.from({length:7},()=>[
  ['upt_god_session_valid',{p_token:'maker-qa-token'}],['upt_god_maker_log_snapshot',{p_token:'maker-qa-token',p_limit:1}],
 ]).flat())
 assert.equal(upstream.mock.callCount(),0)
})

test('Maker runtime diagnostics preserve available health and audit data while one log source is temporarily unavailable',async t=>{
 const errors=[{id:'local-error',error_name:'Fixture interruption',error_message:'Draft view briefly unavailable',
  status:'failed',route:'/inventory',created_at:'2025-03-16T18:00:00Z'}]
 const recovery=[{id:'local-health',check_type:'storage',status:'checked',checked_at:'2025-03-16T18:00:00Z'}]
 const audit=[{id:'local-audit',action:'read',entity_type:'event',created_at:'2025-03-16T18:00:00Z'}]
 const names=['user_error_reports','recovery_checks','upt_audit_logs']
 const good=Object.fromEntries(names.map((name,i)=>[name,[errors,recovery,audit][i]]))
 let outputs={},calls=[]
 t.mock.method(globalThis,'fetch',async(_url,options)=>{
  const {query,read_only}=JSON.parse(options.body)
  assert.equal(read_only,true)
  const name=names.find(key=>query.includes('from public.'+key))
  assert.ok(name)
  assert.match(query,/ limit 2$/)
  calls.push(name)
  const rows=outputs[name]
  if(rows instanceof Error)throw rows
  if(typeof rows==='number')return new Response(null,{status:rows})
  return Response.json(rows??good[name])
 })
 for(const [changes,status,logs] of [
  [{user_error_reports:503},200,{errors:null,recovery,audit}],
  [{recovery_checks:{rows:recovery},upt_audit_logs:[]},200,{errors,recovery:null,audit:[]}],
  [{user_error_reports:503,recovery_checks:503,upt_audit_logs:503},503,undefined],
  [{user_error_reports:{rows:[]},recovery_checks:{rows:[]},upt_audit_logs:{rows:[]}},502,undefined],
  [{user_error_reports:new Error('Synthetic interrupted request')},200,{errors:null,recovery,audit}],
  [{},200,{errors,recovery,audit}],
 ]){
  outputs=changes
  calls=[]
  const f=fixture({secret:'synthetic-management-token'})
  const result=await makerObservabilityResponse(f.db,request('/api/god/logs?environment=production&limit=2'),cookie,env,'/api/god/logs')
  assert.equal(result.status,status)
  assert.equal(result.headers.get('cache-control'),'no-store')
  const body=await result.json()
  assert.deepEqual(body.logs,logs)
  if(logs){assert.equal(body.environment,'production');assert.equal(body.source,'management read-only')}
  assert.deepEqual(calls.sort(),names.slice().sort())
 }
})

test('observability detects an unavailable environment binding before asking for logs or credentials',async t=>{
 const upstream=t.mock.method(globalThis,'fetch',async()=>assert.fail('Unbound diagnostics must not access any upstream'))
 for(const [path,expected] of [
  ['/api/god/logs?environment=main',/Onbekende God Mode-omgeving/],
  ['/api/god/platform-logs?environment=main',/Maker-omgeving is niet herkend/],
 ]){
  const f=fixture()
  const res=await makerObservabilityResponse(f.db,request(path),cookie,{},path.split('?')[0])
  assert.equal(res.status,503)
  assert.match((await res.json()).error,expected)
  assert.deepEqual(f.calls.map(([name])=>name),['upt_god_session_valid'])
 }
 assert.equal(upstream.mock.callCount(),0)
})

test('Workers diagnostics show the requested environment and normalize available messages without fabricating a healthy empty log',async t=>{
 const wallTime=Date.parse('2025-03-16T18:00:00Z')
 t.mock.timers.enable({apis:['Date'],now:wallTime})
 const path='/api/god/cloudflare-logs'
 const localConfiguration={...env,CLOUDFLARE_OBSERVABILITY_CONFIG:
  JSON.stringify({accountId:'a'.repeat(32),token:'placeholder-for-local-fixture'})}
 let expected,rows,shape
 const upstream=t.mock.method(globalThis,'fetch',async(_path,options)=>{
  const query=JSON.parse(options.body)
  assert.deepEqual(query.timeframe,{from:wallTime-5*60_000,to:wallTime})
  assert.equal(query.limit,8)
  assert.equal(query.dry,true)
  assert.equal(query.parameters.filters[0].value,expected)
  return shape??Response.json({success:true,result:{events:{events:rows}}})
 })
 for(const [environment,script] of [['main','uptilldawn-main'],['production','uptilldawn-crew']]){
  expected=script
  const load=(configuration=localConfiguration)=>makerObservabilityResponse(fixture().db,
   request(path+'?environment='+environment+'&minutes=5&limit=8'),cookie,configuration,path)
  const timestamp=wallTime-1000
  const standard={timestamp,$metadata:{service:script}}
  rows=[
   {...standard,$metadata:{service:script,error:'Fixture failed',message:'Do not replace an error'}},
   {...standard,$metadata:{service:script,message:'Manual check complete'},source:'Other text'},
   {...standard,source:'No additional detail'},
   {...standard,source:{stage:'checkout',status:'held'}},
   {...standard,source:33},
   null,{...standard,timestamp:'2025-03-16T17:59:59Z'},
   {...standard,timestamp:8.65e15},
  ]
  let response=await load()
  assert.equal(response.status,200)
  assert.equal(response.headers.get('cache-control'),'no-store')
  assert.deepEqual(await response.json(),{environment,source:'cloudflare-workers',readOnly:true,windowMinutes:5,script,
   logs:['Fixture failed','Manual check complete','No additional detail','{"stage":"checkout","status":"held"}',''].map(message=>
    ({timestamp:'2025-03-16T17:59:59.000Z',source:'Cloudflare · '+script,message}))})
  rows=[null,{...standard,timestamp:null}]
  response=await load()
  assert.equal(response.status,502)
  assert.equal((await response.json()).logs,undefined)
  rows=[]
  response=await load()
  assert.equal(response.status,200)
  assert.deepEqual((await response.json()).logs,[])
  shape=new Response('unfinished diagnostics',{status:200})
  response=await load()
  assert.equal(response.status,502)
  assert.equal((await response.json()).logs,undefined)
  shape=null
 }
 for(const config of ['{','{}']){
  const res=await makerObservabilityResponse(fixture().db,request(path+'?environment=main'),cookie,
   {...env,CLOUDFLARE_OBSERVABILITY_CONFIG:config},path)
  assert.equal(res.status,503)
  assert.match((await res.json()).error,/niet correct geconfigureerd/)
 }
 assert.equal(upstream.mock.callCount(),8)
})
