import test from "node:test"
import assert from "node:assert/strict"
import {GOD_SCHEMA_BASELINE} from "../../lib/god-schema-baseline.ts"
import app from "../src/api/worker.ts"
import {nativeMakerStudioReadResponse} from "../src/api/native-maker-studio-reads.ts"

const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const qa="https://npbjrtiolqperdgljnhi.supabase.co"
const cookie="uptilldawn-god-session=owner-session"
const head="a".repeat(40),before="b".repeat(40)
function request(path,headers={}){return new Request(origin+path,{headers})}
function fixture({session=true,ghKey=null,dbKey=null,reportError=null,reports=null}={}){
 const calls=[]
 const db={rpc:async(name,args)=>{
  calls.push([name,args])
  if(name==="upt_god_session_valid")return {data:session,error:null}
  if(name==="upt_god_repository_secret")return {data:ghKey,error:null}
  if(name==="upt_god_database_secret")return {data:dbKey,error:null}
  if(name==="upt_god_error_reports")return {data:reports??[
   {status:"resolved",maker_action_required:false},{status:"reported",maker_action_required:false},{status:"needs_maker",maker_action_required:true},
   {status:"failed",maker_action_required:false}
  ],error:reportError}
  throw Error("Unexpected Maker overview RPC "+name)
 }}
 return {db,calls}
}
function get(f,path="/api/god/overview",headers={}){
 return nativeMakerStudioReadResponse(f.db,request(path,headers),cookie,{SUPABASE_URL:qa},"/api/god/overview")
}
function fakeGithubCalls({baseline,productionReports}={}){
 const seen=[]
 const make=(event,workflow,sha,id,status="completed",conclusion="success")=>({
  id, name:workflow, event,head_sha:sha,head_branch:"main",
  status,conclusion,html_url:"https://github.com/denkyaan/UpTillDawn-Crew/actions/runs/"+id,
  created_at:"2026-11-23T17:00:00Z"
 })
 const fake=async (url,options)=>{
  const path=String(url);seen.push({path,headers:options?.headers,body:options?.body})
  if(path.includes("/git/ref/heads/main"))return Response.json({object:{sha:head}})
  if(path.includes("/actions/workflows/fast-change-validation.yml/"))
   return Response.json({workflow_runs:[
    make("pull_request","CI main",before,600),make("push","CI main",head,500),
    make("push","CI main",before,400)
   ]})
  if(path.includes("/actions/workflows/deploy-main.yml/"))
   return Response.json({workflow_runs:[make("workflow_run","Deploy main",head,900)]})
  if(path.includes("/actions/runs/900/jobs?"))return Response.json({jobs:[
   {run_id:900,name:"Publiceer Main",status:"completed",conclusion:"success"},
  ]})
  if(path.includes("/actions/workflows/ci.yml/"))
   return Response.json({workflow_runs:[make("workflow_dispatch","CI production",before,800)]})
  if(path.includes("/actions/workflows/deploy-cloudflare.yml/"))
   return Response.json({workflow_runs:[make("workflow_dispatch","Deploy production",before,700)]})
  if(path.includes("api.supabase.com")){
   const b=JSON.parse(options.body)
   assert.equal(b.read_only,true)
   if(b.query.includes("information_schema.columns"))return Response.json(baseline??GOD_SCHEMA_BASELINE.map(key=>{
    const [tab,col]=key.split(":")
    return {tab,col,present:key!=="admin_financial_documents:id"}
   }))
   return Response.json(productionReports??[{checked:8,open:3,needs_maker:1,failed:1}])
  }
  throw Error("Unknown external source "+path)
 }
 return {seen,fake}
}
test("Maker overview GET rejects expired, missing and cross-origin God session before external calls",async()=>{
 const r=fixture()
 const missing=await nativeMakerStudioReadResponse(r.db,request("/api/god/overview"),"",{SUPABASE_URL:qa},"/api/god/overview")
 assert.equal(missing.status,401)
 assert.deepEqual(r.calls,[])
 const expired=fixture({session:false})
 assert.equal((await get(expired)).status,401)
 assert.deepEqual(expired.calls.map(x=>x[0]),["upt_god_session_valid"])
 const x=fixture()
 assert.equal((await get(x,"/api/god/overview",{Origin:"https://outside.invalid"})).status,403)
 assert.deepEqual(x.calls,[])
})
test("Main native overview correctly identifies current deployed SHA and counts Maker errors",async()=>{
 const f=fixture({ghKey:"private-gh-key",dbKey:"private-db-key"})
 const {seen,fake}=fakeGithubCalls()
 const original=globalThis.fetch;globalThis.fetch=fake
 try{
  const r=await get(f)
  assert.equal(r.status,200)
  const body=await r.json()
  assert.equal(body.repository,"denkyaan/UpTillDawn-Crew")
  assert.equal(body.environment,"main")
  assert.equal(body.head,head)
  assert.equal(body.mainHead,head)
  assert.equal(body.deployedSha,head)
  assert.equal(body.ci.current,true)
  assert.equal(body.deploy.current,true)
  assert.deepEqual(body.reports,{checked:4,open:3,needsMaker:1,failed:1})
  assert.deepEqual(body.checks,{code:true,ci:true,deploy:true,reports:true})
  assert.equal(body.githubConnected,true)
  assert.equal(body.databaseConnected,true)
  assert.ok(!JSON.stringify(body).includes("private-gh-key"))
  assert.ok(!JSON.stringify(body).includes("private-db-key"))
  assert.ok(seen.every(x=>!x.path.includes("api.supabase.com")))
  assert.ok(seen.every(x=>x.headers.Authorization==="Bearer private-gh-key"))
 }finally{globalThis.fetch=original}
})
test("Production overview only performs explicitly read-only management requests and cannot claim deployed release",async()=>{
 const f=fixture({ghKey:"private-gh-key",dbKey:"private-db-key"})
 const {seen,fake}=fakeGithubCalls(),original=globalThis.fetch
 globalThis.fetch=fake
 try{
  const r=await get(f,"/api/god/overview?environment=production")
  assert.equal(r.status,200)
  const body=await r.json()
  assert.equal(body.environment,"production")
  assert.equal(body.deployedSha,null)
  assert.equal(body.productionReleaseShaVerified,false)
  assert.equal(body.head,before)
  assert.deepEqual(body.productionSchema,{
   ready:false,missing:["admin_financial_documents:id"],checked:18
  })
  assert.deepEqual(body.reports,{checked:8,open:3,needsMaker:1,failed:1})
  const management=seen.filter(x=>x.path.startsWith("https://api.supabase.com"))
  assert.equal(management.length,2)
  assert.ok(management.every(x=>x.path.includes("/projects/eakoavcieossazqzplke/database/query")))
  assert.ok(management.every(x=>x.headers.Authorization==="Bearer private-db-key"))
  assert.ok(!JSON.stringify(body).includes("private-db-key"))
 }finally{globalThis.fetch=original}
})
test("Unconfigured Production connection must never request Supabase production data",async()=>{
 const f=fixture()
 const {seen,fake}=fakeGithubCalls(),original=globalThis.fetch;globalThis.fetch=fake
 try{
  const r=await get(f,"/api/god/overview?environment=production")
  assert.equal(r.status,200)
  const body=await r.json()
  assert.equal(body.databaseConnected,false)
  assert.equal(body.productionSchema,null)
  assert.equal(body.reports,null)
  assert.equal(body.productionReleaseShaVerified,false)
  assert.ok(seen.every(x=>!x.path.startsWith("https://api.supabase.com")))
 }finally{globalThis.fetch=original}
})
test("Anonymous Hono overview never forwards to legacy Main",async()=>{
 let proxied=0
 const env={SUPABASE_URL:qa,SUPABASE_ANON_KEY:"sb_publishable_test",
  UPT_MIGRATION_ALLOW_WRITES:"false",
  MAIN_AUTH:{fetch:async()=>{proxied++;return Response.json({secret:"no"})}}}
 const r=await app.request(origin+"/api/god/overview",{},env)
 assert.equal(r.status,401)
 assert.equal(proxied,0)
})

test("independent public overview reads recover concurrently from a denied token",async()=>{
 const f=fixture({ghKey:"rejected-main-token"})
 const {fake}=fakeGithubCalls()
 const original=globalThis.fetch; const rejected=[]
 globalThis.fetch=async (url,opts)=>{
  if(opts.headers.Authorization){
   rejected.push(String(url))
   return Response.json({message:"Bad credentials"},{status:401})
  }
  return fake(url,opts)
 }
 try{
  const response=await get(f)
  assert.equal(response.status,200)
  const body=await response.json()
  assert.equal(body.mainHead,head)
  assert.equal(body.ci.current,true)
  assert.equal(body.deploy.current,true)
  assert.equal(body.githubConnected,false)
  assert.equal(rejected.length,3)
 }finally{globalThis.fetch=original}
})


test("successful audit-only Main run never claims the deployed SHA",async()=>{
 const f=fixture(),{fake}=fakeGithubCalls()
 const original=globalThis.fetch
 globalThis.fetch=async (url,options)=>{
  if(String(url).includes("/actions/workflows/deploy-main.yml/"))return Response.json({workflow_runs:[
   {id:901,name:"Deploy main",event:"workflow_run",head_sha:before,head_branch:"main",status:"completed",conclusion:"success",html_url:"https://github.com/denkyaan/UpTillDawn-Crew/actions/runs/901",created_at:"2026-03-16T18:00:00Z"},
   {id:900,name:"Deploy main",event:"workflow_run",head_sha:head,head_branch:"main",status:"completed",conclusion:"success",html_url:"https://github.com/denkyaan/UpTillDawn-Crew/actions/runs/900",created_at:"2026-03-16T18:00:00Z"},
  ]})
  if(String(url).includes("/actions/runs/901/jobs?"))return Response.json({jobs:[
   {run_id:901,name:"Publiceer Main",status:"completed",conclusion:"skipped"},
   {run_id:901,name:"Controleer Main met testaccounts",status:"completed",conclusion:"success"},
  ]})
  return fake(url,options)
 }
 try{
  const result=await get(f)
  assert.equal(result.status,200)
  const data=await result.json()
  assert.equal(data.deployedSha,head)
  assert.equal(data.deploy.id,900)
 }finally{globalThis.fetch=original}
})

test("incomplete or malformed catalog evidence never reports production schema readiness",async()=>{
 const original=globalThis.fetch
 try{
  const valid=GOD_SCHEMA_BASELINE.map(key=>{const [tab,col]=key.split(":");return {tab,col,present:true}})
  for(const [baseline,expected] of [
   [valid,{ready:true,missing:[],checked:18}],
   [[],null],
   [[{tab:"wrong",col:"missing"}],null],
   [[...valid.slice(1),valid[1]],null],
   [[...valid.slice(1),{...valid[0],present:"true"}],null],
  ]){
   globalThis.fetch=fakeGithubCalls({baseline}).fake
   const response=await get(fixture({dbKey:"private-db-key"}),"/api/god/overview?environment=production")
   const body=await response.json()
   assert.deepEqual(body.productionSchema,expected)
   assert.equal(body.productionReleaseShaVerified,false)
  }
 }finally{globalThis.fetch=original}
})

test("Malformed incident snapshots preserve other confirmed Maker checks without inventing zero",async()=>{
 const original=globalThis.fetch
 try{
  for(const [target,options,provider] of [
   ["main",{reports:[{status:"failed"}]},{}],
   ["main",{reports:[{status:"reported",maker_action_required:"false"}]},{}],
   ["production",{dbKey:"fixture-db-key"},{productionReports:[{checked:4,open:0,needs_maker:0}]}],
   ["production",{dbKey:"fixture-db-key"},{productionReports:[{checked:4,open:1,needs_maker:0,failed:2}]}],
  ]){
   globalThis.fetch=fakeGithubCalls(provider).fake
   const response=await get(fixture(options),"/api/god/overview?environment="+target)
   assert.equal(response.status,200)
   const result=await response.json()
   assert.equal(result.reports,null)
   assert.equal(result.checks.reports,false)
   assert.equal(result.ci.current,true)
  }
 }finally{globalThis.fetch=original}
})

test("a stalled SQL connection or app-report read cannot hide verified GitHub status",{timeout:10000},async t=>{
 t.mock.timers.enable({apis:["setTimeout"]})
 const {seen,fake}=fakeGithubCalls(),original=globalThis.fetch
 const started=Promise.withResolvers(),requestController=new AbortController()
 const stopWaiting=()=>started.reject(t.signal.reason)
 t.signal.addEventListener("abort",stopWaiting,{once:true})
 const signalByRpc=new Map(),githubStartedBeforeAbort=[]
 let heldReads=0,headRequests=0
 const observe=()=>{if(heldReads===3&&headRequests===2)started.resolve()}
 globalThis.fetch=(path,init)=>{
  if(String(path).includes("/git/ref/heads/main")){headRequests++;observe()}
  return fake(path,init)
 }
 const f=fixture({ghKey:"private-gh-key"})
 const rpc=f.db.rpc
 f.db.rpc=(name,args)=>{
  if(name==="upt_god_database_secret"||name==="upt_god_error_reports"){
   const pending=new Promise(()=>{})
   return Object.assign(pending,{abortSignal(signal){
    signalByRpc.set(name,signal)
    heldReads++
    observe()
    signal.addEventListener("abort",()=>githubStartedBeforeAbort.push(seen.some(call=>call.path.includes("/git/ref/heads/main"))),{once:true})
    return pending
   }})
  }
  return rpc(name,args)
 }
 const launch=path=>nativeMakerStudioReadResponse(f.db,new Request(origin+path,{
  signal:requestController.signal,
 }),cookie,{SUPABASE_URL:qa},"/api/god/overview")
 const pending=Promise.all([launch("/api/god/overview"),launch("/api/god/overview?environment=production")])
 try{
  await started.promise
  assert.equal(seen.filter(call=>call.path.includes("/git/ref/heads/main")).length,2)
  t.mock.timers.tick(4499)
  assert.equal(signalByRpc.get("upt_god_database_secret")?.aborted,false)
  assert.equal(signalByRpc.get("upt_god_error_reports")?.aborted,false)
  t.mock.timers.tick(1)
  const result=await pending
  const [main,production]=await Promise.all(result.map(r=>r.json()))
  for(const body of [main,production]){
   assert.equal(body.mainHead,head)
   assert.equal(body.githubAvailable,true)
   assert.equal(body.checks.ci,true)
   assert.equal(body.databaseConnected,false)
   assert.equal(body.checks.reports,false)
   assert.equal(body.reports,null)
  }
  assert.equal(main.deployedSha,head)
  assert.equal(production.productionSchema,null)
  assert.equal(production.productionReleaseShaVerified,false)
  assert.equal(signalByRpc.get("upt_god_database_secret")?.aborted,true)
  assert.equal(signalByRpc.get("upt_god_error_reports")?.aborted,true)
  assert.deepEqual(githubStartedBeforeAbort,[true,true,true])
  assert.ok(seen.every(call=>!call.path.includes("api.supabase.com")))
 }finally{
  t.signal.removeEventListener("abort",stopWaiting)
  requestController.abort()
  await pending.catch(()=>{})
  globalThis.fetch=original
 }
})

test("leaving Maker overview cancels report, SQL and GitHub reads without a second request",{timeout:2000},async t=>{
 const f=fixture({ghKey:"private-gh-key"}),original=f.db.rpc
 const expected=new Set(["upt_god_database_secret","upt_god_error_reports"])
 const rpcSignals=[],githubSignals=[],ready=Promise.withResolvers()
 const note=()=>{if(rpcSignals.length===2&&githubSignals.length===3)ready.resolve()}
 f.db.rpc=(name,args)=>{
  if(!expected.has(name))return original(name,args)
  const query={retry(enabled){assert.equal(enabled,false);return query},abortSignal(signal){
   rpcSignals.push(signal);note();return new Promise(()=>{})
  }}
  return query
 }
 t.mock.method(globalThis,"fetch",async(path,init)=>{
  assert.equal(new URL(path).origin,"https://api.github.com")
  assert.equal(init?.method??"GET","GET")
  githubSignals.push(init.signal);note()
  return new Promise(()=>{})
 })
 const ask=new AbortController()
 const pending=nativeMakerStudioReadResponse(f.db,new Request(origin+"/api/god/overview",{signal:ask.signal}),cookie,{SUPABASE_URL:qa},"/api/god/overview")
 await ready.promise
 ask.abort()
 const response=await pending
 assert.equal(response.status,503)
 assert.equal(response.headers.get("cache-control"),"no-store")
 assert.equal(rpcSignals.length,2)
 assert.equal(githubSignals.length,3)
 assert.ok([...rpcSignals,...githubSignals].every(signal=>signal.aborted))
})

test("an abandoned overview cannot continue from a pending deployment verification",{timeout:2000},async t=>{
 const f=fixture({ghKey:"private-gh-key"})
 const {fake}=fakeGithubCalls(),started=Promise.withResolvers(),paths=[]
 t.mock.method(globalThis,"fetch",async(path,init)=>{
  const url=new URL(path)
  assert.equal(url.origin,"https://api.github.com")
  paths.push(url.pathname)
  if(url.pathname.endsWith("/actions/runs/900/jobs")){
   started.resolve(init.signal)
   return new Promise(()=>{})
  }
  return fake(path,init)
 })
 const abort=new AbortController()
 const pending=nativeMakerStudioReadResponse(f.db,new Request(origin+"/api/god/overview",{signal:abort.signal}),cookie,{SUPABASE_URL:qa},"/api/god/overview")
 const signal=await started.promise
 abort.abort()
 const response=await pending
 assert.equal(response.status,503)
 assert.equal(signal.aborted,true)
 assert.equal(paths.filter(path=>path.endsWith("/jobs")).length,1)
})

test("closing the overview during the saved credential read makes no GitHub request",{timeout:2000},async t=>{
 const f=fixture(),rpc=f.db.rpc,started=Promise.withResolvers()
 f.db.rpc=(name,args)=>{
  if(name!=="upt_god_repository_secret")return rpc(name,args)
  const query={retry(enabled){assert.equal(enabled,false);return query},abortSignal(signal){
   started.resolve(signal);return new Promise(()=>{})
  }}
  return query
 }
 const fetch=t.mock.method(globalThis,"fetch",()=>{throw Error("unexpected provider read")})
 const abort=new AbortController()
 const pending=nativeMakerStudioReadResponse(f.db,new Request(origin+"/api/god/overview",{signal:abort.signal}),cookie,{SUPABASE_URL:qa},"/api/god/overview")
 const signal=await started.promise
 abort.abort()
 const response=await pending
 assert.equal(response.status,503)
 assert.equal(signal.aborted,true)
 assert.equal(fetch.mock.callCount(),0)
})

test("the overview preserves Error AI counts when the saved GitHub connection stalls",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]})
 const f=fixture(),rpc=f.db.rpc
 let reads=0,signal
 f.db.rpc=(name,args)=>{
  if(name!=="upt_god_repository_secret")return rpc(name,args)
  reads++
  const query={retry(enabled){assert.equal(enabled,false);return query},abortSignal(value){signal=value;return new Promise(()=>{})},then(){}}
  return query
 }
 const fetch=t.mock.method(globalThis,"fetch",()=>{throw Error("unexpected provider call")})
 let received
 const response=get(f).then(value=>{received=value;return value})
 for(let i=0;i<35&&reads===0;i++)await Promise.resolve()
 assert.equal(reads,1)
 t.mock.timers.tick(3950)
 for(let i=0;i<40&&!received;i++)await Promise.resolve()
 assert.ok(received,"overview blocked by one optional read")
 assert.equal((await response).status,200)
 const body=await received.json()
 assert.deepEqual(body.reports,{checked:4,open:3,needsMaker:1,failed:1})
 assert.equal(body.githubAvailable,false)
 assert.equal(body.head,null)
 assert.equal(body.checks.reports,true)
 assert.equal(signal.aborted,true)
 assert.equal(fetch.mock.callCount(),0)
})
