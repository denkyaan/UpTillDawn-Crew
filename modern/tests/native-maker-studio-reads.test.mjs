import test from "node:test"
import assert from "node:assert/strict"
import app from "../src/api/worker.ts"
import {nativeMakerStudioReadResponse} from "../src/api/native-maker-studio-reads.ts"

const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const qa="https://npbjrtiolqperdgljnhi.supabase.co"
const cookie="uptilldawn-god-session=test-god-session"
const sha="a".repeat(40)
const req=(route,headers={})=>new Request(origin+route,{headers})
function fixture({session=true,repoSecret=null,repoError=null,dbSecret=null,diagnostic=null}={}){
 const calls=[]
 const db={rpc:async(name,args)=>{
  calls.push([name,args])
  if(name==="upt_god_session_valid")return {data:session,error:null}
  if(name==="upt_god_repository_secret")return {data:repoSecret,error:repoError}
  if(name==="upt_god_database_secret")return {data:dbSecret,error:null}
  if(name==="upt_god_sql_diagnostics")return {data:diagnostic,error:null}
  throw Error("Unexpected Maker RPC: "+name)
 }}
 return {db,calls}
}
async function call(f,path,cookies=cookie,env={SUPABASE_URL:qa},headers={}){
 return nativeMakerStudioReadResponse(f.db,req(path,headers),cookies,env,path.split("?")[0])
}
test("source and SQL status reject missing private God cookie without database or GitHub access",async()=>{
 for(const path of ["/api/god/source","/api/god/sql"]){
  const f=fixture()
  const r=await call(f,path,"")
  assert.equal(r.status,401)
  assert.deepEqual(f.calls,[])
 }
})
test("source and SQL status reject expired God sessions and cross-site Origin",async()=>{
 for(const path of ["/api/god/source","/api/god/sql"]){
  const bad=fixture({session:false})
  assert.equal((await call(bad,path)).status,401)
  assert.deepEqual(bad.calls.map(x=>x[0]),["upt_god_session_valid"])
  for(const headers of [{Origin:"https://attacker.invalid"},{"Sec-Fetch-Site":"cross-site"}]){
   const f=fixture()
   assert.equal((await call(f,path,cookie,{SUPABASE_URL:qa},headers)).status,403)
   assert.deepEqual(f.calls,[])
  }
 }
})
test("SQL GET reports connection state without leaking Management credential or issuing queries",async()=>{
 const f=fixture({dbSecret:"very-private-credential"})
 const r=await call(f,"/api/god/sql")
 assert.equal(r.status,200)
 assert.deepEqual(await r.json(),{connected:true,environment:"main",environments:["main","production"]})
 assert.equal(r.headers.get("cache-control"),"no-store")
 assert.deepEqual(f.calls.map(x=>x[0]),["upt_god_session_valid","upt_god_database_secret"])
 const missing=fixture()
 const a=await call(missing,"/api/god/sql")
 assert.equal((await a.json()).connected,false)
})
test("malformed SQL connection metadata is a retryable read, not a green or disconnected status",async()=>{
 for(const dbSecret of [false,[],{},1,"private value with whitespace","short"]){
  const f=fixture({dbSecret})
  const response=await call(f,"/api/god/sql")
  assert.equal(response.status,503)
  assert.equal(Object.hasOwn(await response.json(),"connected"),false)
  assert.deepEqual(f.calls.map(x=>x[0]),["upt_god_session_valid","upt_god_database_secret"])
 }
})
test("production database identity is not recognized by the isolated QA worker",async()=>{
 const f=fixture()
 const r=await call(f,"/api/god/sql",cookie,{SUPABASE_URL:"https://eakoavcieossazqzplke.supabase.co"})
 assert.equal(r.status,503)
 assert.deepEqual(f.calls,[])
})
test("repository tree lists only editable files and never returns the stored GitHub token",async()=>{
 const f=fixture({repoSecret:"github-secret-private"})
 const original=globalThis.fetch;const urls=[]
 globalThis.fetch=async (url,opts)=>{
  urls.push({url:String(url),auth:opts.headers.Authorization})
  if(String(url).includes("/git/ref/heads/main"))return Response.json({object:{sha}})
  if(String(url).includes("/git/trees/"))return Response.json({truncated:false,tree:[
   {path:"app/page.tsx",type:"blob",mode:"100644",sha,size:100},
   {path:".env.production",type:"blob",mode:"100644",sha,size:22},
   {path:"assets/banner.png",type:"blob",mode:"100644",sha,size:22},
   {path:"lib/security.ts",type:"blob",mode:"100644",sha,size:120}
  ]})
  throw Error("Unexpected GitHub URL")
 }
 try{
  const r=await call(f,"/api/god/source?action=tree")
  assert.equal(r.status,200)
  const body=await r.json()
  assert.deepEqual(body.files.map(x=>x.path),["app/page.tsx","lib/security.ts"])
  assert.equal(body.head,sha)
  assert.equal(body.connected,true)
  assert.ok(!JSON.stringify(body).includes("github-secret-private"))
  assert.equal(urls.length,2)
  assert.ok(urls.every(x=>x.auth==="Bearer github-secret-private"))
  assert.ok(urls.every(x=>x.url.startsWith("https://api.github.com/repos/denkyaan/UpTillDawn-Crew/")))
 }finally{globalThis.fetch=original}
})
test("source file GET returns exact UTF-8 content, rejects path traversal and oversized content",async()=>{
 const f=fixture()
 const original=globalThis.fetch;let count=0
 globalThis.fetch=async ()=>{
  count++
  const content="Welkom in God Mode"
  return Response.json({content:btoa(content),encoding:"base64",path:"lib/safe.ts",sha,size:content.length})
 }
 try{
  const bad=await call(f,"/api/god/source?action=file&path=../.env.production&ref="+sha)
  assert.equal(bad.status,400)
  assert.equal(count,0)
  const good=await call(f,"/api/god/source?action=file&path=lib%2Fsafe.ts&ref="+sha)
  assert.equal(good.status,200)
  assert.deepEqual(await good.json(),{path:"lib/safe.ts",sha,content:"Welkom in God Mode"})
  assert.equal(count,1)
 }finally{globalThis.fetch=original}
})
test("incomplete GitHub source responses are retryable without exposing or accepting a false draft",async()=>{
 const f=fixture(),original=globalThis.fetch
 const path="lib/safe.ts",callPath="/api/god/source?action=file&path=lib%2Fsafe.ts&ref="+sha
 const known={path,sha,size:3,content:"YWJj",encoding:"base64"}
 try{
  for(const [payload,status] of [
   [{...known,content:""},503],[{...known,path:"lib/not-safe.ts"},503],
   [{...known,size:2},503],[null,503],[{...known,size:500001},413],
   [{...known,size:0,content:""},200],
  ]){
   const methods=[]
   globalThis.fetch=async (_url,options)=>{methods.push(options?.method??"GET");return Response.json(payload)}
   const response=await call(f,callPath)
   assert.equal(response.status,status)
   assert.equal(response.headers.get("cache-control"),"no-store")
   const body=await response.json()
   assert.deepEqual(methods,["GET"])
   if(status===200)assert.deepEqual(body,{path,sha,content:""})
   else assert.equal(Object.hasOwn(body,"content"),false)
  }
 }finally{globalThis.fetch=original}
})
test("history and workflow checks preserve source DTO and only retain God Mode PRs",async()=>{
 const f=fixture(),repoUrl="https://github.com/denkyaan/UpTillDawn-Crew"
 const original=globalThis.fetch
 globalThis.fetch=async (url)=>{
  const path=String(url)
  if(path.includes("/commits?"))return Response.json([{sha,html_url:repoUrl+"/commit/"+sha,commit:{message:"ok",author:{date:"2026-12-13T16:00:00Z",email:"fixture@example.test"}}}])
  if(path.includes("/pulls?"))return Response.json([
   {number:2,html_url:repoUrl+"/pull/2",title:"Review",head:{sha,ref:"god-mode/preview",repo:{full_name:"denkyaan/UpTillDawn-Crew"}}},
   {number:3,head:{ref:"feature/unrelated",repo:{full_name:"denkyaan/UpTillDawn-Crew"}}},
   {number:4,head:{ref:"god-mode/evil",repo:{full_name:"external/repo"}}}
  ])
  if(path.includes("/actions/runs?"))return Response.json({total_count:1,workflow_runs:[
   {id:123,name:"CI main",path:".github/workflows/fast-change-validation.yml",
    head_sha:sha,status:"completed",conclusion:"success",
    html_url:"https://github.com/denkyaan/UpTillDawn-Crew/actions/runs/123",run_attempt:1,event:"pull_request"}
  ]})
  throw Error("Wrong GitHub URL "+path)
 }
 try{
  const history=await call(f,"/api/god/source?action=history")
  assert.equal(history.status,200)
  const body=await history.json()
  assert.deepEqual(body.pulls,[{number:2,html_url:repoUrl+"/pull/2",title:"Review",head:{sha,ref:"god-mode/preview"}}])
  assert.equal(JSON.stringify(body).includes("fixture@example.test"),false)
  const checks=await call(f,"/api/god/source?action=checks&sha="+sha)
  assert.equal(checks.status,200)
  const runs=(await checks.json()).runs
  assert.equal(runs.length,1)
  assert.deepEqual(Object.keys(runs[0]).sort(),
   ["id","name","path","head_sha","status","conclusion","html_url","run_attempt"].sort())
  assert.equal((await call(f,"/api/god/source?action=checks&sha=invalid")).status,400)
  for(const [commits,pulls,status] of [[[],[],200],[{message:"unavailable"},[],503],[[],[{}],503]]){
   globalThis.fetch=async url=>Response.json(String(url).includes("/commits?")?commits:pulls)
   const response=await call(f,"/api/god/source?action=history")
   assert.equal(response.status,status)
   assert.equal(response.headers.get("cache-control"),"no-store")
   if(status===200)assert.deepEqual(await response.json(),{commits:[],pulls:[]})
   else assert.equal(Object.hasOwn(await response.json(),"commits"),false)
  }
 }finally{globalThis.fetch=original}
})
test("GitHub authentication errors fail closed with no credential in response",async()=>{
 const f=fixture({repoSecret:"private-gh-token"})
 const original=globalThis.fetch
 globalThis.fetch=async()=>Response.json({message:"invalid key"},{status:403})
 try{
  const r=await call(f,"/api/god/source")
  assert.equal(r.status,403)
  assert.ok(!(await r.text()).includes("private-gh-token"))
 }finally{globalThis.fetch=original}
})
test("anonymous native source and SQL requests never hit the old Main Worker",async()=>{
 let next=0
 const env={
  SUPABASE_URL:qa,SUPABASE_ANON_KEY:"sb_publishable_fixture",
  UPT_MIGRATION_ALLOW_WRITES:"false",
  MAIN_AUTH:{fetch:async()=>{next++;throw Error("legacy Worker unexpectedly used")}}
 }
 for(const path of ["/api/god/source","/api/god/sql"]){
  const r=await app.request(origin+path,{},env)
  assert.equal(r.status,401,path)
 }
 assert.equal(next,0)
})

test("denied stored key falls back for public source only and leaves writes disconnected",async()=>{
 const f=fixture({repoSecret:"private-denied-key"})
 const original=globalThis.fetch; const requests=[]
 globalThis.fetch=async (url,options)=>{
  const path=String(url).split("/denkyaan/UpTillDawn-Crew")[1]
  requests.push([path,options.headers.Authorization||null])
  if(options.headers.Authorization)return Response.json({message:"Resource not accessible"},{status:403,headers:{"X-RateLimit-Remaining":"100"}})
  if(path==="/git/ref/heads/main")return Response.json({object:{sha}})
  if(path==="/git/trees/"+sha+"?recursive=1")return Response.json({tree:[{path:"app/page.tsx",type:"blob",mode:"100644",sha}]})
  throw Error("Unexpected read")
 }
 try{
  const result=await call(f,"/api/god/source")
  assert.equal(result.status,200)
  const data=await result.json()
  assert.equal(data.head,sha)
  assert.equal(data.connected,false)
  assert.equal(data.credentialStored,true)
  assert.deepEqual(requests,[["/git/ref/heads/main","Bearer private-denied-key"],["/git/ref/heads/main",null],["/git/trees/"+sha+"?recursive=1",null]])
  assert.equal(JSON.stringify(data).includes("private-denied-key"),false)
 }finally{globalThis.fetch=original}
})
test("explicit GitHub throttling is not retried through public access",async()=>{
 const original=globalThis.fetch; let calls=0
 globalThis.fetch=async()=>{
  calls++
  return Response.json({message:"rate-limited"},{status:403,headers:{"Retry-After":"60","X-RateLimit-Remaining":"0"}})
 }
 try{
  const response=await call(fixture({repoSecret:"private-limited-key"}),"/api/god/source")
  assert.equal(response.status,429)
  assert.equal(calls,1)
  assert.match((await response.json()).error,/API-limiet/)
 }finally{globalThis.fetch=original}
})

test("local GitHub connection status remains available on provider outage and never exposes the secret",async()=>{
 const original=globalThis.fetch
 let providerCalls=0
 globalThis.fetch=async()=>{
  providerCalls++
  return Response.json({message:"provider unavailable"},{status:429})
 }
 try{
  const path="/api/god/source?action=connection-status"
  const stored=fixture({repoSecret:"synthetic-private-stored-key"})
  assert.equal((await call(stored,"/api/god/source")).status,429)
  const response=await call(stored,path)
  assert.equal(response.status,200)
  assert.equal(response.headers.get("cache-control"),"no-store")
  assert.deepEqual(await response.json(),{credentialStored:true,managedReadStatus:'not-configured'})
  const absent=await call(fixture(),path)
  assert.deepEqual(await absent.json(),{credentialStored:false,managedReadStatus:'not-configured'})
  const dbFailure=await call(fixture({repoError:{message:"private db detail"}}),path)
  assert.equal(dbFailure.status,200)
  assert.deepEqual(await dbFailure.json(),{credentialStored:null,managedReadStatus:'not-configured'})
  assert.equal((await call(fixture({session:false}),path)).status,401)
  assert.equal((await call(fixture(),path,"")).status,401)
  assert.equal(providerCalls,1)
 }finally{globalThis.fetch=original}
})

test("message-only secondary limitation does not retry and keeps local connection controls available",async()=>{
 const original=globalThis.fetch
 const fake=fixture({repoSecret:"fixture-secondary-limit-key"})
 const requests=[]
 globalThis.fetch=async (url,options)=>{
  requests.push([String(url),options.headers.Authorization])
  return Response.json({message:"You have exceeded a secondary rate limit; internal detail"},{status:403})
 }
 try{
  for(let i=0;i<2;i++){
   const response=await call(fake,"/api/god/source")
   assert.equal(response.status,429)
   assert.match(response.headers.get("retry-after"),/^(59|60)$/)
   assert.doesNotMatch(await response.text(),/internal detail/)
  }
  assert.equal(requests.length,1)
  assert.ok(requests[0][1].startsWith("Bearer "))
  assert.deepEqual(await (await call(fake,"/api/god/source?action=connection-status")).json(),{credentialStored:true,managedReadStatus:'not-configured'})
 }finally{globalThis.fetch=original}
})

test("signed Maker reads share one scoped installation; unsupported actions do not mint",async()=>{
 const {generateKeyPairSync}=await import("node:crypto")
 const key=generateKeyPairSync("rsa",{modulusLength:2048}).privateKey.export({format:"pem",type:"pkcs8"})
 const env={SUPABASE_URL:qa,MAKER_GITHUB_APP_ID:"12",MAKER_GITHUB_INSTALLATION_ID:"981",MAKER_GITHUB_PRIVATE_KEY:key,MAKER_GITHUB_ENVIRONMENT:"main"}
 const temporary="synthetic-github-installation-token"
 const root="https://api.github.com/repos/denkyaan/UpTillDawn-Crew"
 const original=globalThis.fetch
 let mints=0,reads=0,deny=false
 globalThis.fetch=async (url,options)=>{
  if(url==="https://api.github.com/app/installations/981/access_tokens"){
   mints++
   assert.equal(options.method,"POST")
   assert.deepEqual(JSON.parse(options.body),{repository_ids:[1380916685],
    permissions:{contents:"read",pull_requests:"read",actions:"read"}})
   return Response.json({token:temporary,expires_at:new Date(Date.now()+3600000).toISOString(),
    permissions:{contents:"read",pull_requests:"read",actions:"read",metadata:"read"},
    repositories:[{id:1380916685,full_name:"denkyaan/UpTillDawn-Crew"}]})
  }
  assert.ok(url.startsWith(root))
  if(url===root){
   assert.equal(options.method,undefined)
   const key=options.headers.Authorization
   if(key==="Bearer expired-personal-fixture-key")return Response.json({message:"Bad credentials"},{status:401})
   assert.equal(key,"Bearer confirmed-personal-fixture-key")
   return Response.json({full_name:"denkyaan/UpTillDawn-Crew",permissions:{push:true}})
  }
  assert.equal(options.headers.Authorization,"Bearer "+temporary)
  assert.equal(options.method,undefined)
  reads++
  if(deny)return Response.json({message:"Resource not accessible"},{status:403})
  if(url.includes("/git/ref/heads/main"))return Response.json({object:{sha}})
  if(url.includes("/git/trees/"))return Response.json({tree:[]})
  if(url.includes("/actions/workflows/")||url.includes("/actions/runs?"))return Response.json({total_count:0,workflow_runs:[]})
  if(url.includes("/commits?")||url.includes("/pulls?"))return Response.json([])
  if(url.includes("/contents/app/layout.tsx?"))return Response.json({content:btoa("confirmed file"),encoding:"base64",path:"app/layout.tsx",sha,size:14})
  throw Error("unexpected request")
 }
 try{
  const path="/api/god/source"
  const f=fixture()
  assert.equal((await call(fixture({session:false}),path,cookie,env)).status,401)
  assert.equal((await call(f,path,cookie,env,{Origin:"https://other.invalid"})).status,403)
  assert.equal((await call(f,path+"?action=file&path=..&ref=bad",cookie,env)).status,400)
  assert.equal((await call(f,path+"?action=unknown",cookie,env)).status,400)
  const status=await call(f,path+"?action=connection-status",cookie,env)
  assert.deepEqual(await status.json(),{credentialStored:false,managedReadStatus:'configured'})
  const personalOutage=await call(fixture({repoError:{message:"private db detail"}}),path+"?action=connection-status",cookie,env)
  assert.equal(personalOutage.status,200)
  assert.deepEqual(await personalOutage.json(),{credentialStored:null,managedReadStatus:'configured'})
  const partial={...env,MAKER_GITHUB_PRIVATE_KEY:undefined}
  assert.deepEqual(await (await call(f,path+"?action=connection-status",cookie,partial)).json(),{credentialStored:false,managedReadStatus:'invalid'})
  const wrongEnvironment={...env,MAKER_GITHUB_ENVIRONMENT:'production'}
  assert.deepEqual(await (await call(f,path+"?action=connection-status",cookie,wrongEnvironment)).json(),{credentialStored:false,managedReadStatus:'invalid'})

  const wrongStage=await call(f,path,cookie,{...env,MAKER_GITHUB_ENVIRONMENT:"production"})
  assert.equal(wrongStage.status,503)
  assert.equal(mints,0)
  assert.equal(reads,0)
  const [a,b]=await Promise.all([call(f,path,cookie,env),call(f,path,cookie,env)])
  for(const response of [a,b]){
   assert.equal(response.status,200)
   const result=await response.json()
   assert.equal(result.managedReadConnected,true)
   assert.equal(result.connected,false)
   assert.equal(result.credentialStored,false)
   assert.ok(!JSON.stringify(result).includes(temporary))
  }
  const fOverview=fixture({repoSecret:"expired-personal-fixture-key"})
  const overview=await call(fOverview,"/api/god/overview",cookie,env)
  const summary=await overview.json()
  assert.ok(fOverview.calls.every(([name])=>name!=="upt_god_repository_secret"))
  assert.equal(summary.head,sha)
  assert.equal(summary.managedReadConnected,true)
  assert.equal(summary.githubConnected,false)
  assert.equal(mints,1)
  assert.equal(reads,7)
  deny=true
  assert.equal((await call(f,path,cookie,env)).status,403)
  assert.equal(reads,8)
  assert.equal(mints,1)
  deny=false
  const files=fixture({repoSecret:"expired-personal-fixture-key"})
  const history=fixture({repoError:{code:"timeout"}})
  const checks=fixture({repoSecret:"expired-personal-fixture-key"})
  for(const [actor,suffix,expected] of [
   [files,"?action=file&path=app/layout.tsx&ref="+sha,{path:"app/layout.tsx",sha,content:"confirmed file"}],
   [history,"?action=history",{commits:[],pulls:[]}],
   [checks,"?action=checks&sha="+sha,{runs:[]}],
  ]){
   const response=await call(actor,path+suffix,cookie,env)
   assert.equal(response.status,200)
   assert.deepEqual(await response.json(),expected)
   assert.ok(actor.calls.every(([name])=>name!=="upt_god_repository_secret"))
  }
  assert.equal(reads,12)
  const invalid=fixture({repoSecret:"expired-personal-fixture-key"})
  assert.equal((await call(invalid,path+"?action=history",cookie,wrongEnvironment)).status,503)
  assert.ok(invalid.calls.every(([name])=>name!=="upt_god_repository_secret"))
  assert.equal(reads,12)
  assert.equal(mints,1)
  for(const [actor,write] of [
   [fixture({repoSecret:"expired-personal-fixture-key"}),"denied"],
   [fixture({repoSecret:"confirmed-personal-fixture-key"}),"verified"],
   [fixture({repoError:{code:"timeout"}}),"unavailable"],
   [fixture({repoSecret:{stored:true}}),"unavailable"],
   [fixture({repoSecret:"   "}),"unavailable"],
   [fixture(),"none"],
  ]){
   const response=await call(actor,path,cookie,env)
   assert.equal(response.status,200)
   const tree=await response.json()
   assert.equal(tree.head,sha)
   assert.equal(tree.managedReadConnected,true)
   assert.equal(tree.personalWriteStatus,write)
   assert.equal(tree.connected,write==="verified")
   assert.equal(tree.credentialStored,write==="unavailable"?null:write!=="none")
   assert.doesNotMatch(JSON.stringify(tree),/personal-fixture-key|synthetic-github-installation-token/)
  }
  assert.equal(reads,24)
  assert.equal(mints,1)
 }finally{globalThis.fetch=original}
})

test("signed SQL diagnostics are bound to project and allow-list; never read a management key",async()=>{
 const sql="/api/god/sql?"
 const trusted={ok:true,mode:"managed-diagnostics",readOnly:true,secret:"must not be serialized"}
 const actor=fixture({diagnostic:trusted})
 const scopes=["diagnostic=query&environment=main","diagnostic=connection&environment=main&query=foo",
  "diagnostic=connection&diagnostic=schema&environment=main","diagnostic=connection&environment=main&environment=main"]
 for(const invalid of scopes)assert.equal((await call(actor,sql+invalid)).status,400)
 assert.equal((await call(actor,sql+"diagnostic=connection&environment=production")).status,403)
 assert.equal((await call(fixture({session:false,diagnostic:trusted}),sql+"diagnostic=connection&environment=main")).status,401)
 assert.ok(actor.calls.every(([name])=>name==="upt_god_session_valid"))
 const response=await call(actor,sql+"diagnostic=connection&environment=main")
 assert.equal(response.status,200)
 assert.deepEqual(await response.json(),{environment:"main",diagnostic:{ok:true,mode:"managed-diagnostics",readOnly:true}})
 assert.equal(response.headers.get("cache-control"),"no-store")
 assert.deepEqual(actor.calls.at(-1),["upt_god_sql_diagnostics",{p_token:"test-god-session",p_check:"connection"}])
 assert.equal((await call(fixture({diagnostic:{...trusted,readOnly:false}}),sql+"diagnostic=connection&environment=main")).status,503)
})

test("an interrupted source credential read remains retryable without another provider request",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]})
 const original=globalThis.fetch
 let providerCalls=0
 globalThis.fetch=async ()=>{providerCalls++;throw Error("unexpected provider request")}
 try{
  for(const action of ["history","checks&sha="+sha,"tree&purpose=proposal","connection-status"]){
   const f=fixture(),rpc=f.db.rpc
   let requestCount=0,signal,retries
   f.db.rpc=(name,args)=>{
    if(name!=="upt_god_repository_secret")return rpc(name,args)
    requestCount++
    const query={
     retry(value){retries=value;return query},
     abortSignal(value){signal=value;return new Promise(()=>{})},
     then(){/* An older adapter would wait here indefinitely. */},
    }
    return query
   }
   let received
   const response=call(f,"/api/god/source?action="+action).then(value=>{received=value;return value})
   for(let i=0;i<30&&requestCount===0;i++)await Promise.resolve()
   assert.equal(requestCount,1)
   t.mock.timers.tick(3950)
   for(let i=0;i<24&&!received;i++)await Promise.resolve()
   assert.ok(received,"no response after the credential read deadline")
   assert.equal((await response).headers.get("cache-control"),"no-store")
   assert.equal(retries,false)
   assert.equal(signal.aborted,true)
   if(action==="connection-status"){
    assert.equal(received.status,200)
    assert.deepEqual(await received.json(),{credentialStored:null,managedReadStatus:"not-configured"})
   }else{
    assert.equal(received.status,503)
    assert.match((await received.json()).error,/tijdelijk/)
   }
  }
  assert.equal(providerCalls,0)
 }finally{globalThis.fetch=original}
})

test("closing the source view cancels credential transport without starting GitHub or requesting setup",async()=>{
 const route="/api/god/source?action=tree&purpose=proposal"
 const f=fixture(),rpc=f.db.rpc,controller=new AbortController()
 let ready
 const started=new Promise(resolve=>{ready=resolve})
 f.db.rpc=(name,args)=>{
  if(name!=="upt_god_repository_secret")return rpc(name,args)
  return {abortSignal:signal=>{ready(signal);return new Promise(()=>{})}}
 }
 const response=nativeMakerStudioReadResponse(f.db,new Request(origin+route,{signal:controller.signal}),cookie,{SUPABASE_URL:qa},"/api/god/source")
 const signal=await started
 controller.abort()
 const result=await response
 assert.equal(signal.aborted,true)
 assert.equal(result.status,503)
 assert.match((await result.json()).error,/tijdelijk/)
 const absent=await call(fixture(),route)
 assert.equal(absent.status,428,"only authoritative absence prompts for setup")
})

test('Maker source gives a retryable result for an interrupted permission body, without an anonymous retry',{timeout:2000},async t=>{
 const f=fixture({repoSecret:'fictional-active-repository-key'})
 const controller=new AbortController()
 const entered=Promise.withResolvers()
 const calls=[]
 let bodyCancelled=false
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  const url=new URL(input)
  assert.equal(url.origin,'https://api.github.com')
  assert.equal(init?.method??'GET','GET')
  calls.push(init?.headers.Authorization)
  return new Response(new ReadableStream({
   pull(){entered.resolve()},
   cancel(){bodyCancelled=true},
  }),{status:403})
 })
 const path='/api/god/source?action=tree'
 const pending=nativeMakerStudioReadResponse(f.db,new Request(origin+path,{signal:controller.signal}),cookie,{SUPABASE_URL:qa},'/api/god/source')
 await entered.promise
 await new Promise(setImmediate)
 controller.abort()
 const response=await pending
 assert.equal(response.status,503)
 assert.equal(response.headers.get('cache-control'),'no-store')
 assert.match((await response.json()).error,/tijdelijk/)
 assert.equal(bodyCancelled,true)
 assert.deepEqual(calls,['Bearer fictional-active-repository-key'])
})

test('Maker source stops an interrupted headers read even if the transport ignores cancellation',{timeout:2000},async t=>{
 const f=fixture({repoSecret:'fictional-active-repository-key'})
 const request=new AbortController()
 const reached=Promise.withResolvers()
 const late=Promise.withResolvers()
 let calls=0
 let cancelled=false
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  assert.equal(new URL(input).origin,'https://api.github.com')
  assert.equal(init?.method??'GET','GET')
  calls++
  reached.resolve(init.signal)
  return late.promise
 })
 const path='/api/god/source?action=tree'
 const pending=nativeMakerStudioReadResponse(f.db,new Request(origin+path,{signal:request.signal}),cookie,{SUPABASE_URL:qa},'/api/god/source')
 try{
  const signal=await reached.promise
  request.abort()
  const response=await pending
  assert.equal(signal.aborted,true)
  assert.equal(response.status,503)
  assert.equal(response.headers.get('cache-control'),'no-store')
  assert.match((await response.json()).error,/tijdelijk/)
  assert.equal(calls,1)
 }finally{
  late.resolve(new Response(new ReadableStream({cancel(){cancelled=true}})))
 }
 await new Promise(setImmediate)
 assert.equal(cancelled,true)
 assert.equal(calls,1)
})

test('Maker gives a retryable result at the existing repository deadline without reopening the request',{timeout:2000},async t=>{
 const f=fixture({repoSecret:'fictional-active-repository-key'})
 const entered=Promise.withResolvers()
 const durations=[]
 t.mock.timers.enable({apis:['setTimeout']})
 const schedule=globalThis.setTimeout
 t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>{
  if(ms===20_000)durations.push(ms)
  return schedule(fn,ms,...args)
 })
 let calls=0
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  assert.equal(new URL(input).origin,'https://api.github.com')
  assert.equal(init?.method??'GET','GET')
  calls++
  entered.resolve(init.signal)
  return new Promise(()=>{})
 })
 const pending=call(f,'/api/god/source?action=tree')
 const signal=await entered.promise
 assert.deepEqual(durations,[20_000])
 t.mock.timers.tick(20_000)
 const response=await pending
 assert.equal(signal.aborted,true)
 assert.equal(response.status,503)
 assert.equal(response.headers.get('cache-control'),'no-store')
 assert.equal(calls,1)
})

test('Main does not fall back to public GitHub on incomplete vault receipts',async()=>{
 const original=globalThis.fetch
 let providerCalls=0
 globalThis.fetch=async()=>{providerCalls++;throw Error('unexpected provider read')}
 try{
  for(const payload of [{data:null},{data:'fixture-only-value'},{data:null,error:false},{data:'',error:null}]){
   const f=fixture(),rpc=f.db.rpc
   let vaultReads=0
   f.db.rpc=(name,args)=>{
    if(name!=='upt_god_repository_secret')return rpc(name,args)
    vaultReads++
    return Promise.resolve(payload)
   }
   for(const action of ['history','tree&purpose=proposal']){
    const result=await call(f,'/api/god/source?action='+action)
    assert.equal(result.status,503)
    assert.equal(result.headers.get('cache-control'),'no-store')
    assert.match((await result.json()).error,/tijdelijk/)
   }
   assert.equal(vaultReads,2)
  }
  assert.equal(providerCalls,0)
 }finally{globalThis.fetch=original}
})

test('Maker proposal tree stays on its reviewed revision after Main advances',async t=>{
 const route='/api/god/source?action=tree&purpose=proposal'
 const pinned='b'.repeat(40)
 const root='https://api.github.com/repos/denkyaan/UpTillDawn-Crew'
 const credential='fixture-pinned-proposal-credential'
 const item={path:'app/page.tsx',type:'blob',mode:'100644',sha,size:100}
 const requests=[]
 t.mock.method(globalThis,'fetch',async(url,settings)=>{
  requests.push(url)
  assert.equal(url,root+'/git/trees/'+pinned+'?recursive=1')
  assert.equal(settings.headers.Authorization,'Bearer '+credential)
  return Response.json({tree:[item]})
 })
 const invalid=fixture({repoSecret:credential})
 const invalidReply=await call(invalid,route+'&ref=unavailable')
 assert.equal(invalidReply.status,400)
 assert.deepEqual(invalid.calls.map(call=>call[0]),['upt_god_session_valid'])
 assert.deepEqual(requests,[])
 const selected=fixture({repoSecret:credential})
 const tree=await call(selected,route+'&ref='+pinned)
 assert.equal(tree.status,200)
 const dto=await tree.json()
 assert.equal(dto.head,pinned)
 assert.equal(dto.connected,false,'preview does not silently grant writing')
 assert.deepEqual(dto.files,[item])
 assert.deepEqual(requests,[root+'/git/trees/'+pinned+'?recursive=1'])
 assert.deepEqual(selected.calls.map(call=>call[0]),['upt_god_session_valid','upt_god_repository_secret'])
})

test('an interrupted Maker tree read returns a recoverable generic result and a fresh read can succeed',async t=>{
 const fixtureDb=fixture({repoSecret:'fixture-source-read'})
 const visits=[]
 t.mock.method(globalThis,'fetch',async input=>{
  const {pathname}=new URL(String(input))
  visits.push(pathname)
  if(visits.length===1)throw new TypeError('Fixture connection closed before a response')
  if(pathname.endsWith('/git/ref/heads/main'))return Response.json({object:{sha}})
  if(pathname.endsWith('/git/trees/'+sha))return Response.json({truncated:false,tree:[]})
  assert.fail('Unexpected provider request: '+pathname)
 })
 const failed=await call(fixtureDb,'/api/god/source?action=tree')
 assert.equal(failed.status,500)
 assert.equal(failed.headers.get('cache-control'),'no-store')
 assert.deepEqual(await failed.json(),{error:'De actie kon niet worden voltooid. Vernieuw de status voordat je opnieuw opslaat.'})
 assert.equal(visits.length,1)
 const recovered=await call(fixtureDb,'/api/god/source?action=tree')
 assert.equal(recovered.status,200)
 assert.equal((await recovered.json()).head,sha)
 assert.equal(visits.length,3)
})

test('incomplete repository references and blob metadata cannot appear as a confirmed Maker tree',async t=>{
 const fixtureDb=fixture({repoSecret:'fixture-tree-metadata'})
 const visits=[]
 let stage='reference'
 const files=[{path:'app/page.tsx',type:'blob',mode:'100644',sha,size:100}]
 t.mock.method(globalThis,'fetch',async input=>{
  const {pathname}=new URL(String(input))
  visits.push(pathname)
  if(pathname.endsWith('/git/ref/heads/main'))return Response.json(stage==='reference'?{object:{}}:{object:{sha}})
  if(pathname.endsWith('/git/trees/'+sha))return Response.json({truncated:false,tree:stage==='tree'?[...files,{type:'blob'}]:files})
  assert.fail('Unexpected provider request: '+pathname)
 })
 for(const [next,expectedCalls] of [['reference',1],['tree',2]]){
  stage=next;visits.length=0
  const result=await call(fixtureDb,'/api/god/source?action=tree')
  assert.equal(result.status,503)
  assert.deepEqual(await result.json(),{error:'De repository kon niet worden geladen.'})
  assert.equal(visits.length,expectedCalls)
 }
 stage='complete';visits.length=0
 const complete=await call(fixtureDb,'/api/god/source?action=tree')
 assert.equal(complete.status,200)
 assert.deepEqual((await complete.json()).files,files)
 assert.equal(visits.length,2)
})

test('Maker database overview distinguishes a verified missing table from an incomplete metadata response',async t=>{
 t.mock.method(globalThis,'fetch',()=>assert.fail('read-only diagnostics use only the fixture transport'))
 const mode={mode:'managed-diagnostics',readOnly:true}
 const names=['admin_financial_documents','events','incidents','inventory_items','portal_role_assignments','work_sessions']
 const relations=names.map(name=>({name,exists:name!=='inventory_items'}))
 const f=fixture()
 let observation
 const original=f.db.rpc
 f.db.rpc=(name,args)=>{
  if(name!=='upt_god_sql_diagnostics')return original(name,args)
  f.calls.push([name,args])
  return Promise.resolve(observation)
 }
 const recent=['20261220130100','20261217142806','20261211184500']
 for(const [check,reply,expected] of [
  ['schema',{data:{...mode,relations:relations.slice(1)},error:null},null],
  ['schema',{data:{...mode,relations:[...relations.slice(1),relations[1]]},error:null},null],
  ['schema',{data:{...mode,relations:[{...relations[0],exists:null},...relations.slice(1)]},error:null},null],
  ['schema',{data:{...mode,relations:relations.map(row=>({...row,fixtureInternal:'not a public field'}))},error:null},{relations}],
  ['migrations',{data:{...mode,versions:[recent[1],recent[0]]},error:null},null],
  ['migrations',{data:{...mode,versions:[recent[0],recent[0]]},error:null},null],
  ['migrations',{data:{...mode,versions:[recent[0],'draft']},error:null},null],
  ['migrations',{data:{...mode,versions:Array(21).fill(recent[0])},error:null},null],
  ['migrations',{data:{...mode,versions:recent},error:{message:'unconfirmed fixture reply'}},null],
  ['migrations',{error:null},null],
  ['migrations',{data:{...mode,versions:[]},error:null},{versions:[]}],
  ['migrations',{data:{...mode,versions:recent},error:null},{versions:recent}],
 ]){
  observation=reply
  const start=f.calls.length
  const response=await call(f,'/api/god/sql?diagnostic='+check+'&environment=main')
  assert.equal(response.status,expected?200:503)
  assert.equal(response.headers.get('cache-control'),'no-store')
  assert.deepEqual(await response.json(),expected?{environment:'main',diagnostic:{...expected,...mode}}:
   {error:'Databasecontrole tijdelijk niet beschikbaar.'})
  assert.deepEqual(f.calls.slice(start),[
   ['upt_god_session_valid',{p_token:'test-god-session'}],
   ['upt_god_sql_diagnostics',{p_token:'test-god-session',p_check:check}],
  ])
 }
 assert.equal(fetch.mock.callCount(),0)
})

test('Maker CI cannot show a partial provider page as the runs for a revision',async()=>{
 const original=globalThis.fetch
 const path='/api/god/source?action=checks&sha='+sha
 const completed={id:123,name:'CI main',head_sha:sha,status:'completed',conclusion:'success',
  path:'.github/workflows/fast-change-validation.yml',run_attempt:1,
  html_url:'https://github.com/denkyaan/UpTillDawn-Crew/actions/runs/123'}
 try{
  for(const payload of [
   {total_count:101,workflow_runs:[completed]},
   {total_count:1,workflow_runs:[]},
   {total_count:0,workflow_runs:[completed]},
   {total_count:null,workflow_runs:[]},
   {workflow_runs:[]},
   null,
  ]){
   globalThis.fetch=async url=>{
    assert.match(String(url),/\/actions\/runs\?head_sha=[a-f0-9]{40}&per_page=100$/)
    return Response.json(payload)
   }
   const response=await call(fixture(),path)
   assert.equal(response.status,503)
   assert.equal(response.headers.get('cache-control'),'no-store')
   assert.equal(Object.hasOwn(await response.json(),'runs'),false)
  }
  globalThis.fetch=async()=>Response.json({total_count:0,workflow_runs:[]})
  const response=await call(fixture(),path)
  assert.equal(response.status,200)
  assert.deepEqual(await response.json(),{runs:[]})
 }finally{globalThis.fetch=original}
})
