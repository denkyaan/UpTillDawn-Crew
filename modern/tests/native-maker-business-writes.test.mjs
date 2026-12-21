import test from "node:test"
import assert from "node:assert/strict"
import {generateKeyPairSync} from "node:crypto"
import {makerReadResponse} from "../src/api/native-maker-reads.ts"
import app from "../src/api/worker.ts"
import {nativeMakerBusinessResponse} from "../src/api/native-maker-business-writes.ts"

const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const qa="https://npbjrtiolqperdgljnhi.supabase.co"
const cookie="uptilldawn-god-session=signed-maker-token"
const uuid="11111111-1111-4111-8111-111111111111"
const sha="a".repeat(40)
const date="2026-11-21T12:00:00Z"
function request(path,method="POST",body=null,headers={}){
 const h={Origin:origin,...headers}
 if(body!==null)h["Content-Type"]="application/json"
 return new Request(origin+path,{method,headers:h,
  ...(body===null?{}:{body:JSON.stringify(body)})})
}
function fixture({session=true,owner=true,changeError=null,repoSecret=null,repoError=null,connectionReceipt={data:null,error:changeError},stillCurrent=true,currentRule={automation_key:"crew-reminder",delay_minutes:4,reminder_minutes:5,escalation_minutes:6,cooldown_minutes:7,max_retries:2,channels:["in_app"]},reports=[{id:uuid,status:"failed",route:"/fixture",error_message:"synthetic only",created_at:date,last_reported_at:date,reported_count:1}]}={}){
 const calls=[]
 const db={
  rpc:(name,args)=>{
   const result=rpc(name,args)
   return Object.assign(result,{retry:enabled=>{assert.equal(enabled,false);return result},abortSignal:signal=>{assert.equal(signal.aborted,false);return result}})
  },
  from:table=>{
   assert.equal(table,"automation_rules")
   return {select:()=>({eq:()=>({single:async()=>{
    const saved=calls.find(entry=>entry.name==='upt_save_automation_rule')?.args
    const data=!saved?currentRule:Object.fromEntries([
     ['automation_key',saved.p_key],
     ...Object.entries(saved).filter(([field])=>field!=='p_key').map(([field,value])=>[field.slice(2),value]),
    ])
    return {data,error:null}
   }})})}
  }
 }
 async function rpc(name,args){
   calls.push({name,args})
   if(name==="upt_god_session_valid")return {data:session,error:null}
   if(name==="upt_current_is_owner")return {data:owner,error:null}
   if(name==="upt_god_repository_secret")return {data:repoSecret,error:repoError}
   if(name==="upt_god_open_error_report")return {data:reports.find(report=>report.id===args.p_report)??null,error:null}
   if(name==="upt_god_error_report_resolve_verified")return {data:stillCurrent,error:changeError}
   if(name==="upt_god_repository_connect"||name==="upt_god_repository_disconnect"){
    if(connectionReceipt instanceof Error)throw connectionReceipt
    return connectionReceipt
   }
   if(name==="upt_god_error_report_mark_working")return {data:null,error:changeError}
   if(name==="upt_save_automation_rule")return {data:{saved:true},error:changeError}
   if(name==="upt_god_data_mutate")return {data:{ok:true,row:{id:args.p_key.id,...args.p_values}},error:changeError}
   throw Error("unexpected RPC "+name)
 }
 return {db,calls}
}
const run=(f,kind,req,cookies=cookie,env=qa)=>
 nativeMakerBusinessResponse(f.db,req,cookies,{SUPABASE_URL:env},kind)
test("all five God Mode write methods require verified private Maker session before any other RPC",async()=>{
 for(const [kind,method,path] of [
  ["automation","POST","/api/god/automation-rules"],
  ["data","POST","/api/god/data"],
  ["report","POST","/api/god/error-reports"],
  ["connect","POST","/api/god/connection"],
  ["disconnect","DELETE","/api/god/connection"]
 ]){
  const req=request(path,method,{})
  const f=fixture()
  assert.equal((await run(f,kind,req,"")).status,401,kind)
  assert.deepEqual(f.calls,[])
  const expired=fixture({session:false})
  assert.equal((await run(expired,kind,req)).status,401)
  assert.deepEqual(expired.calls.map(x=>x.name),["upt_god_session_valid"])
  const wrong=fixture()
  assert.equal((await run(wrong,kind,req,cookie,"https://eakoavcieossazqzplke.supabase.co")).status,503)
  assert.deepEqual(wrong.calls,[])
 }
})
test("cross-origin and cross-site God Mode mutations abort before any database or external HTTP",async()=>{
 for(const [kind,path] of [
  ["automation","/api/god/automation-rules"],
  ["data","/api/god/data"],
  ["report","/api/god/error-reports"],
  ["connect","/api/god/connection"],
  ["disconnect","/api/god/connection"]
 ]){
  for(const h of [{Origin:"https://external.invalid"},{"Sec-Fetch-Site":"cross-site"}]){
   const f=fixture()
   const req=request(path,kind==="disconnect"?"DELETE":"POST",{},h)
   const result=await run(f,kind,req)
   assert.equal(result.status,403,path)
   assert.deepEqual(f.calls,[])
  }
 }
})
test("automation POST retains original defaults, owner RPC, and exact signed SQL procedure",async()=>{
 const f=fixture()
 const res=await run(f,"automation",request("/api/god/automation-rules","POST",{
  automation_key:"crew-reminder",enabled:true,delay_minutes:10
 }))
 assert.equal(res.status,200)
 assert.deepEqual(await res.json(),{ok:true})
 const rpc=f.calls.find(c=>c.name==="upt_save_automation_rule")
 assert.deepEqual(rpc.args,{p_key:"crew-reminder",p_enabled:true,
  p_delay_minutes:10,p_reminder_minutes:5,p_escalation_minutes:6,
  p_cooldown_minutes:7,p_max_retries:2,p_channels:["in_app"]})
 const denied=fixture({owner:false})
 const r=await run(denied,"automation",request("/api/god/automation-rules","POST",{
  automation_key:"crew-reminder",enabled:true
 }))
 assert.equal(r.status,403)
 assert.ok(!denied.calls.some(x=>x.name==="upt_save_automation_rule"))
})
test("automation mutations reject invalid keys and malformed channels before modifying any rule",async()=>{
 for(const payload of [
  {automation_key:"invalid key",enabled:true},
  {automation_key:"valid",enabled:"yes"},
  {automation_key:"valid",enabled:false,channels:["foreign-channel"]},
  {automation_key:"valid",enabled:true,max_retries:101}
 ]){
  const f=fixture()
  const r=await run(f,"automation",request("/api/god/automation-rules","POST",payload))
  assert.equal(r.status,400)
  assert.ok(!f.calls.some(c=>c.name==="upt_save_automation_rule"))
 }
})
test("God Mode data mutation keeps optimistic concurrency and strict table/key source contract",async()=>{
 const payload={table:"events",operation:"update",key:{id:uuid},
  before:{name:"old"},values:{name:"new"}}
 const f=fixture()
 const res=await run(f,"data",request("/api/god/data","POST",payload))
 assert.equal(res.status,200)
 assert.deepEqual(await res.json(),{ok:true,row:{id:uuid,name:"new"}})
 const write=f.calls.find(x=>x.name==="upt_god_data_mutate")
 assert.deepEqual(write.args,{p_token:"signed-maker-token",p_table:"events",
  p_operation:"update",p_key:{id:uuid},p_before:{name:"old"},p_values:{name:"new"}})
 const conflict=fixture({changeError:{code:"P0001",message:"Row changed; reload before saving"}})
 const rejected=await run(conflict,"data",request("/api/god/data","POST",payload))
 assert.equal(rejected.status,409)
 assert.equal((await rejected.json()).error,"Deze rij is intussen gewijzigd. Laad de gegevens opnieuw.")
 const invalid=fixture()
 const wrong=await run(invalid,"data",request("/api/god/data","POST",{...payload,unexpected:"private"}))
 assert.equal(wrong.status,400)
 assert.ok(!invalid.calls.some(x=>x.name==="upt_god_data_mutate"))
})
test("Maker report mark-working mutation uses the exact signed RPC then confirms the persisted status",async()=>{
 const f=fixture({reports:[{id:uuid,status:"maker_working",route:"/fixture",error_message:"synthetic only",created_at:date,last_reported_at:date,reported_count:1}]})
 const r=await run(f,"report",request("/api/god/error-reports","POST",{
  action:"mark_working",reportId:uuid
 }))
 assert.equal(r.status,200)
 assert.deepEqual(await r.json(),{ok:true})
 assert.deepEqual(f.calls.find(x=>x.name==="upt_god_error_report_mark_working").args,{
  p_token:"signed-maker-token",p_report:uuid
 })
})
test("Maker mark-working must not acknowledge an unchanged incident or a missing report",async()=>{
 const payload={action:"mark_working",reportId:uuid}
 for(const f of [fixture(),fixture({reports:[]})]){
  const r=await run(f,"report",request("/api/god/error-reports","POST",payload))
  assert.equal(r.status,409)
  assert.notEqual((await r.json()).ok,true)
  const reportCalls=f.calls.filter(x=>x.name==="upt_god_error_report_mark_working"||x.name==="upt_god_open_error_report")
  assert.equal(reportCalls.filter(x=>x.name==="upt_god_error_report_mark_working").length,1)
  assert.deepEqual(reportCalls.at(-1),{name:"upt_god_open_error_report",args:{p_token:"signed-maker-token",p_report:uuid}})
 }
})
test("Maker report closure requires latest successful Main deploy strictly newer than incident",async()=>{
 const original=globalThis.fetch
 const calls=[]
 let auditOnly=false
 globalThis.fetch=async (url,options)=>{
  calls.push({url:String(url),auth:options.headers.Authorization})
  if(String(url).includes("/actions/runs/123/jobs?"))return Response.json({jobs:[
   {run_id:123,name:"Publiceer Main",status:"completed",conclusion:auditOnly?"skipped":"success"},
   {run_id:123,name:"Controleer Main met testaccounts",status:"completed",conclusion:"success"},
  ]})
  return Response.json({workflow_runs:[
   {id:123,head_sha:sha,status:"completed",conclusion:"success",event:"workflow_run",head_branch:"main",
    created_at:"2026-11-22T12:00:00Z",updated_at:"2026-11-22T12:01:00Z"}
  ]})
 }
 try{
  const f=fixture({repoSecret:"synthetic-maker-evidence-read-key"})
  const payload={action:"resolve",reportId:uuid,note:"De root cause is bevestigd en de flow is opnieuw getest.",sha}
  const r=await run(f,"report",request("/api/god/error-reports","POST",payload))
  assert.equal(r.status,200)
  assert.deepEqual((await r.json()).evidence,{sha,runId:123,environment:"main"})
  const end=f.calls.find(x=>x.name==="upt_god_error_report_resolve_verified")
  assert.equal(end.args.p_report,uuid)
  assert.equal(end.args.p_expected_last_reported_at,date)
  assert.equal(end.args.p_expected_reported_count,1)
  assert.ok(end.args.p_note.includes("main deployment verified: "+sha))
  assert.equal(calls.length,2)
  assert.ok(calls[0].url.includes("/actions/workflows/deploy-main.yml/runs?"))
  assert.ok(calls.every(call=>call.auth==="Bearer synthetic-maker-evidence-read-key"))
  assert.doesNotMatch(JSON.stringify(end),/synthetic-maker-evidence-read-key/)
  const stale=fixture({reports:[{id:uuid,status:"failed",route:"/fixture",error_message:"synthetic only",created_at:date,last_reported_at:"2026-11-23T12:00:00Z",reported_count:2}]})
  const no=await run(stale,"report",request("/api/god/error-reports","POST",payload))
  assert.equal(no.status,409)
  assert.ok(!stale.calls.some(x=>x.name==="upt_god_error_report_resolve_verified"))
  const changed=fixture({stillCurrent:false})
  const conflict=await run(changed,"report",request("/api/god/error-reports","POST",payload))
  assert.equal(conflict.status,409,'a recurrence after the earlier read cannot be acknowledged as a repair')
  assert.equal(changed.calls.filter(x=>x.name==="upt_god_error_report_resolve_verified").length,1)
  for(const outcome of [{stillCurrent:null},{stillCurrent:"true"},{changeError:{message:"synthetic connection failure"}}]){
   const unknown=fixture(outcome)
   const result=await run(unknown,"report",request("/api/god/error-reports","POST",payload))
   assert.equal(result.status,503,"uncertain transport is not an authoritative changed-report decision")
   assert.equal((await result.json()).code,"maker_report_unconfirmed")
   assert.equal(unknown.calls.filter(x=>x.name==="upt_god_error_report_resolve_verified").length,1)
  }
  auditOnly=true
  const skipped=fixture()
  assert.equal((await run(skipped,"report",request("/api/god/error-reports","POST",payload))).status,409)
  assert.ok(!skipped.calls.some(x=>x.name==="upt_god_error_report_resolve_verified"))

 }finally{globalThis.fetch=original}
})
test("Maker incident evidence is read-only and unavailable evidence cannot close the report",async()=>{
 const original=globalThis.fetch
 let scenario="repository-read-failed"
 const calls=[]
 globalThis.fetch=async (url,init)=>{
  const path=new URL(String(url)).pathname
  calls.push({path,auth:init.headers.Authorization,method:init.method??"GET"})
  if(scenario==="expired-key"&&init.headers.Authorization)return Response.json({message:"private provider detail"},{status:401})
  if(scenario==="unavailable-list")return Response.json({internal:"private"}, {status:200})
  if(path.endsWith("/runs/123/jobs")){
   if(scenario==="limited-jobs")return Response.json({message:"secondary rate limit, private detail"},{status:403,headers:{"Retry-After":"120"}})
   if(scenario==="unavailable-jobs")return Response.json({jobs:[]})
   return Response.json({jobs:[{run_id:123,name:"Publiceer Main",status:"completed",conclusion:"success"}]})
  }
  return Response.json({workflow_runs:[{id:123,head_sha:sha,head_branch:"main",event:"workflow_run",
    status:"completed",conclusion:"success",created_at:"2026-11-22T12:00:00Z",updated_at:"2026-11-22T12:01:00Z"}]})
 }
 const payload={action:"resolve",reportId:uuid,note:"De oorzaak is bevestigd en de flow is opnieuw getest.",sha}
 const req=()=>request("/api/god/error-reports","POST",payload)
 try{
  for(const [caseName,expected] of [
   ["repository-read-failed",503],["limited-jobs",429],
   ["unavailable-list",503],["unavailable-jobs",503],["expired-key",200],
  ]){
   scenario=caseName
   calls.length=0
   const f=fixture({repoSecret:"fixture-evidence-"+caseName,repoError:caseName==="repository-read-failed"?{message:"private"}:null})
   const response=await run(f,"report",req())
   assert.equal(response.status,expected,caseName)
   assert.doesNotMatch(await response.text(),/private|fixture-evidence-/)
   assert.ok(calls.every(call=>call.method==="GET"))
   assert.equal(f.calls.some(x=>x.name==="upt_god_error_report_resolve_verified"),expected===200)
   if(caseName==="repository-read-failed")assert.equal(calls.length,0)
   if(caseName==="limited-jobs"){
    assert.equal(response.headers.get("retry-after"),"120")
    assert.equal(calls.length,2)
    assert.ok(calls.every(call=>call.auth))
    calls.length=0
    assert.equal((await run(f,"report",req())).status,429)
    assert.equal(calls.length,0,"warm cooldown blocks repeated requests")
   }
   if(caseName==="expired-key")assert.deepEqual(calls.map(call=>!!call.auth),[true,false,false])
  }
 }finally{globalThis.fetch=original}
})
test("GitHub connect validates exact repo push permission and never exposes repository token",async()=>{
 const original=globalThis.fetch;const calls=[]
 globalThis.fetch=async (url,options)=>{
  calls.push({url:String(url),header:options.headers.Authorization})
  return Response.json({full_name:"denkyaan/UpTillDawn-Crew",permissions:{push:true}})
 }
 try{
  const credential="a".repeat(32)
  const f=fixture()
  const r=await run(f,"connect",request("/api/god/connection","POST",{credential}))
  assert.equal(r.status,200)
  assert.deepEqual(await r.json(),{ok:true})
  assert.deepEqual(calls,[{url:"https://api.github.com/repos/denkyaan/UpTillDawn-Crew",
   header:"Bearer "+credential}])
  assert.equal(f.calls.find(x=>x.name==="upt_god_repository_connect").args.p_secret,credential)
  const disconnected=fixture()
  const result=await run(disconnected,"disconnect",request("/api/god/connection","DELETE"))
  assert.equal(result.status,200)
  assert.deepEqual(disconnected.calls.find(x=>x.name==="upt_god_repository_disconnect").args,
   {p_token:"signed-maker-token"})
 }finally{globalThis.fetch=original}
})
test("native Maker writes once and requires a complete void receipt for GitHub changes",async()=>{
 const original=globalThis.fetch
 const credential="fixture-only-credential-1234"
 globalThis.fetch=async()=>Response.json({full_name:"denkyaan/UpTillDawn-Crew",permissions:{push:true}})
 try{
  for(const [kind,method] of [["connect","POST"],["disconnect","DELETE"]]){
   for(const receipt of [{},{data:null},{error:null},{data:false,error:null},
    {data:null,error:{message:credential}},new Error(credential)]){
    const f=fixture({connectionReceipt:receipt})
    const r=await run(f,kind,request("/api/god/connection",method,method==="POST"?{credential}:null))
    assert.equal(r.status,503)
    const payload=await r.json()
    assert.equal(payload.code,"github_connection_unconfirmed")
    assert.equal(payload.ok,undefined)
    assert.ok(!JSON.stringify(payload).includes(credential))
    assert.equal(f.calls.filter(x=>x.name==="upt_god_repository_"+kind).length,1)
   }
  }
 }finally{globalThis.fetch=original}
})
test("GitHub transport failure does not store a connection or surface provider diagnostics",async t=>{
 const fixtureError="synthetic provider diagnostic"
 const send=t.mock.method(globalThis,"fetch",async()=>{throw new Error(fixtureError)})
 const f=fixture()
 const result=await run(f,"connect",request("/api/god/connection","POST",{credential:"q".repeat(32)}))
 assert.equal(result.status,500)
 const payload=await result.json()
 assert.deepEqual(Object.keys(payload),["error"])
 assert.equal(typeof payload.error,"string")
 assert.ok(!payload.error.includes(fixtureError))
 assert.equal(send.mock.callCount(),1)
 assert.ok(!f.calls.some(c=>c.name==="upt_god_repository_connect"))
})
test("wrong GitHub repo or no push permission refuses to store any credential",async()=>{
 const original=globalThis.fetch
 try{
  for(const invalid of [
   {full_name:"example/other",permissions:{push:true}},
   {full_name:"denkyaan/UpTillDawn-Crew",permissions:{push:false}}
  ]){
   globalThis.fetch=async()=>Response.json(invalid)
   const f=fixture()
   const r=await run(f,"connect",request("/api/god/connection","POST",{
    credential:"p".repeat(32)
   }))
   assert.equal(r.status,403)
   assert.deepEqual(await r.json(),{
    error:"Deze sleutel heeft geen schrijftoegang tot UpTillDawn-Crew."
   })
   assert.ok(!f.calls.some(c=>c.name==="upt_god_repository_connect"))
  }
 }finally{globalThis.fetch=original}
})
test("all seven candidate write methods are blocked before authentication or legacy proxy on public QA",async()=>{
 let oldWorker=0
 const env={SUPABASE_URL:qa,SUPABASE_ANON_KEY:"sb_publishable_fixture",
  UPT_MIGRATION_ALLOW_WRITES:"false",
  MAIN_AUTH:{fetch:async()=>{oldWorker++;throw Error("legacy Next Worker invoked")}}
 }
 for(const [path,method] of [
  ["/api/god/automation-rules","POST"],["/api/god/data","POST"],
  ["/api/god/error-reports","POST"],["/api/god/connection","POST"],
  ["/api/god/connection","DELETE"],["/api/administration/integrations","POST"],
  ["/api/administration/integrations","DELETE"]
 ]){
  const res=await app.request(origin+path,{
   method,headers:{"Content-Type":"application/json",Origin:origin},body:"{}"
  },env)
  assert.equal(res.status,503,method+" "+path)
  assert.deepEqual(await res.json(),{error:"migration_writes_disabled"})
 }
 assert.equal(oldWorker,0)
})

test("signed Main incident proof uses the installed read-only GitHub App without a personal key",async()=>{
 const original=globalThis.fetch
 const privateKey=generateKeyPairSync("rsa",{modulusLength:2048}).privateKey.export({format:"pem",type:"pkcs8"})
 const env={SUPABASE_URL:qa,MAKER_GITHUB_ENVIRONMENT:"main",MAKER_GITHUB_APP_ID:"12",
  MAKER_GITHUB_INSTALLATION_ID:"981",MAKER_GITHUB_PRIVATE_KEY:privateKey}
 const close=f=>nativeMakerBusinessResponse(f.db,request("/api/god/error-reports","POST",{
  action:"resolve",reportId:uuid,sha,note:"De oorzaak is bevestigd en de flow is opnieuw getest."
 }),cookie,env,"report")
 const provider=[]
 let deny=false
 globalThis.fetch=async (url,options)=>{
  const path=new URL(String(url)).pathname
  provider.push({path,method:options.method??"GET"})
  if(path==="/app/installations/981/access_tokens"){
   assert.equal(options.method,"POST")
   assert.deepEqual(JSON.parse(options.body),{repository_ids:[1380916685],permissions:{contents:"read",pull_requests:"read",actions:"read"}})
   return Response.json({token:"synthetic-native-installed-read",expires_at:new Date(Date.now()+3600000).toISOString(),
    permissions:{contents:"read",pull_requests:"read",actions:"read"},repositories:[{id:1380916685,full_name:"denkyaan/UpTillDawn-Crew"}]})
  }
  assert.equal(options.method??"GET","GET")
  assert.equal(options.headers.Authorization,"Bearer synthetic-native-installed-read")
  if(deny)return Response.json({message:"private provider payload"},{status:401})
  if(path.endsWith("/runs/123/jobs"))return Response.json({jobs:[
   {run_id:123,name:"Publiceer Main",status:"completed",conclusion:"success"},
   {run_id:123,name:"Controleer Main met testaccounts",status:"completed",conclusion:"success"},
  ]})
  assert.ok(path.endsWith("/workflows/deploy-main.yml/runs"))
  return Response.json({workflow_runs:[{id:123,head_sha:sha,head_branch:"main",event:"workflow_run",
    status:"completed",conclusion:"success",created_at:"2026-11-22T12:00:00Z",updated_at:"2026-11-22T12:01:00Z"}]})
 }
 try{
  const blocked=fixture({session:false})
  assert.equal((await close(blocked)).status,401)
  assert.equal(provider.length,0)
  const eligible=fixture({repoSecret:"expired-personal-fixture-key"})
  const verified=await close(eligible)
  assert.equal(verified.status,200,JSON.stringify(provider.map(({path,method})=>[path,method]))+" "+await verified.clone().text())
  assert.deepEqual(provider.map(call=>call.method),["POST","GET","GET"])
  assert.equal(eligible.calls.filter(call=>call.name==="upt_god_error_report_resolve_verified").length,1)
  assert.ok(eligible.calls.every(call=>call.name!=="upt_god_repository_secret"))
  assert.doesNotMatch(JSON.stringify(eligible.calls),/synthetic-native-installed-read|BEGIN PRIVATE KEY/)
  provider.length=0
  const storageDown=fixture({repoError:{code:"timeout"}})
  assert.equal((await close(storageDown)).status,200)
  assert.deepEqual(provider.map(call=>call.method),["GET","GET"])
  assert.equal(storageDown.calls.filter(call=>call.name==="upt_god_error_report_resolve_verified").length,1)
  assert.ok(storageDown.calls.every(call=>call.name!=="upt_god_repository_secret"))
  provider.length=0
  deny=true
  const unavailable=fixture({repoSecret:"expired-personal-fixture-key"})
  const failed=await close(unavailable)
  assert.equal(failed.status,503)
  assert.doesNotMatch(await failed.text(),/private provider payload/)
  assert.equal(provider.length,1,"installed read denial never falls back to anonymous")
  assert.ok(unavailable.calls.every(call=>call.name!=="upt_god_error_report_resolve_verified"))
  provider.length=0
  env.MAKER_GITHUB_ENVIRONMENT="production"
  const mismatch=fixture()
  assert.equal((await close(mismatch)).status,503)
  assert.equal(provider.length,0)
  assert.ok(mismatch.calls.every(call=>call.name!=="upt_god_error_report_resolve_verified"&&call.name!=="upt_god_repository_secret"))
 }finally{globalThis.fetch=original}
})

test("an older exact open incident can be read without trusting the recent list or accepting an unexpected row",async()=>{
 const f=fixture()
 const route="/api/god/error-reports"
 const read=(query="",signed=cookie)=>makerReadResponse(f.db,request(route+query,"GET"),signed,route)
 assert.equal((await read("?id="+uuid,"")).status,401)
 assert.equal((await read("?id="+uuid+"&id="+uuid)).status,400)
 const exact=await read("?id="+uuid)
 assert.equal(exact.status,200)
 assert.equal((await exact.json()).report.id,uuid)
 assert.deepEqual(f.calls.filter(x=>x.name==="upt_god_open_error_report"),[{name:"upt_god_open_error_report",args:{p_token:"signed-maker-token",p_report:uuid}}])
 assert.deepEqual(await (await read("?id=00000000-0000-4000-8000-00000000a321")).json(),{report:null})
 const raw=f.db.rpc
 f.db.rpc=(name,args)=>name==="upt_god_error_reports"?Promise.resolve({data:null,error:null}):raw(name,args)
 assert.equal((await read("?limit=60")).status,503)
 f.db.rpc=(name,args)=>name==="upt_god_open_error_report"?raw(name,{...args,p_report:uuid}):raw(name,args)
 assert.equal((await read("?id=00000000-0000-4000-8000-00000000a321")).status,503)
})

test('Main automation toggles preserve null timing and reject uncertain prior settings',async()=>{
 const path="/api/god/automation-rules",key="event_close_ready"
 const row={automation_key:key,delay_minutes:0,reminder_minutes:null,escalation_minutes:null,cooldown_minutes:60,max_retries:3,channels:["push","in_app"]}
 const body={automation_key:key,enabled:false}
 const f=fixture({currentRule:row})
 assert.equal((await run(f,"automation",request(path,"POST",body))).status,200)
 assert.deepEqual(f.calls.at(-1),{name:"upt_save_automation_rule",args:{
  p_key:key,p_enabled:false,p_delay_minutes:0,p_reminder_minutes:null,p_escalation_minutes:null,
  p_cooldown_minutes:60,p_max_retries:3,p_channels:["push","in_app"],
 }})
 for(const currentRule of [null,{...row,automation_key:"other"},{...row,escalation_minutes:undefined}]){
  const bad=fixture({currentRule})
  assert.equal((await run(bad,"automation",request(path,"POST",body))).status,503)
  assert.ok(!bad.calls.some(x=>x.name==="upt_save_automation_rule"))
 }
 for(const fields of [{max_retries:21},{escalation_minutes:0}]){
  const bad=fixture({currentRule:row})
  assert.equal((await run(bad,"automation",request(path,"POST",{...body,...fields}))).status,400)
  assert.ok(!bad.calls.some(x=>x.name==="upt_save_automation_rule"))
 }
})

test('Main stops waiting on a cancelled report status change without repeating the write',async()=>{
 const action='upt_god_error_report_mark_working'
 const f=fixture(),regular=f.db.rpc
 const controller=new AbortController()
 let called=0,signal,entered
 const started=new Promise(resolve=>{entered=resolve})
 f.db.rpc=(name,args)=>{
  if(name!==action)return regular(name,args)
  called++
  assert.deepEqual(args,{p_token:"signed-maker-token",p_report:uuid})
  const pending=new Promise(()=>{})
  return Object.assign(pending,{
   retry(on){assert.equal(on,false);return pending},
   abortSignal(inner){signal=inner;entered();return pending},
  })
 }
 const response=run(f,'report',new Request(request('/api/god/error-reports','POST',{action:'mark_working',reportId:uuid}),{signal:controller.signal}))
 await Promise.race([started,response.then(()=>assert.fail('No report write started'))])
 controller.abort()
 assert.equal((await response).status,503)
 assert.equal(signal.aborted,true)
 assert.equal(called,1)
 assert.equal(f.calls.some(x=>x.name==='upt_god_open_error_report'),false)
})

test("Main automation cancellation on signed rule read or save does not replay a mutation",async()=>{
 const path="/api/god/automation-rules"
 for(const stage of ["owner","read","write","confirm"]){
  const controller=new AbortController()
  const f=fixture()
  let calls=0,aborts=0,retries=0,writes=0
  const rpc=f.db.rpc,table=f.db.from
  const stop=()=>({
   retry(value){assert.equal(value,false);retries++;return this},
   abortSignal(signal){
    calls++
    const blocked=new Promise(()=>{})
    setImmediate(()=>controller.abort())
    signal.addEventListener("abort",()=>aborts++,{once:true})
    return blocked
   }
  })
  f.db.rpc=(name,args)=>{
   if(name==="upt_save_automation_rule"){writes++;if(stage==="write")return stop()}
   if(name==="upt_current_is_owner"&&stage==="owner")return stop()
   return rpc(name,args)
  }
  f.db.from=()=>stage==="read"||stage==="confirm"&&writes
   ?{select:()=>({eq:()=>({single:stop})})}:table("automation_rules")
  const req=new Request(request(path,"POST",{automation_key:"crew-reminder",enabled:true}),{signal:controller.signal})
  const response=await run(f,"automation",req)
  assert.equal(response.status,503,stage)
  assert.match((await response.json()).error,stage==="write"||stage==="confirm"?/Wijziging niet bevestigd/:/tijdelijk niet controleerbaar/)
  assert.deepEqual([calls,aborts,retries,writes],[1,1,1,stage==="write"||stage==="confirm"?1:0],stage)
 }
})

test("Main Maker closure is cancelled during the optional legacy connection read, before any provider or closure operation",async t=>{
 const f=fixture(),base=f.db.rpc,controller=new AbortController()
 const network=t.mock.method(globalThis,"fetch",async()=>Response.json({workflow_runs:[]}))
 let entered,release,signal,retry,count=0
 const started=new Promise(resolve=>{entered=resolve}),late=new Promise(resolve=>{release=resolve})
 f.db.rpc=(name,args)=>{
  if(name!=="upt_god_repository_secret")return base(name,args)
  count++
  return {retry(flag){retry=flag;return this},abortSignal(value){signal=value;return this},
   then(resolve,reject){entered();return late.then(resolve,reject)}}
 }
 const body={action:"resolve",reportId:uuid,sha,note:"Synthetic documented verification note, no data changed."}
 const response=run(f,"report",new Request(request("/api/god/error-reports","POST",body),{signal:controller.signal}))
 await started
 controller.abort()
 release({data:null,error:null})
 const result=await response
 assert.equal(result.status,503)
 assert.equal(result.headers.get("cache-control"),"no-store")
 assert.equal(signal?.aborted,true)
 assert.equal(retry,false)
 assert.equal(count,1)
 assert.equal(network.mock.callCount(),0)
 assert.ok(f.calls.every(({name})=>name!=="upt_god_error_report_resolve_verified"))
})

test('unexpected automation read failures return recoverable status with no write or raw diagnostics',async()=>{
 const f=fixture()
 f.db.from=()=>{throw Error('fixture-private-backend-diagnostics')}
 const reply=await run(f,'automation',request('/api/god/automation-rules','POST',{
  automation_key:'crew-reminder',enabled:true,delay_minutes:10
 }))
 assert.equal(reply.status,503)
 assert.equal(reply.headers.get('cache-control'),'no-store')
 assert.doesNotMatch(await reply.text(),/fixture-private-backend-diagnostics/)
 assert.deepEqual(f.calls.map(entry=>entry.name),['upt_god_session_valid','upt_current_is_owner'])
})

test('Worker incident closure distinguishes completed verification, later recurrence and audit-only workflow runs',async t=>{
 const originalSha='b'.repeat(40)
 const dateOf=micros=>'2026-11-22T12:00:00.00000'+micros+'Z'
 const published={id:123,head_sha:sha,head_branch:'main',event:'workflow_run',status:'completed',conclusion:'success',
  created_at:dateOf(3),updated_at:dateOf(6)}
 const later={...published,id:124,head_sha:originalSha,created_at:dateOf(7),updated_at:dateOf(9)}
 const incident={id:uuid,status:'failed',route:'/fixture',error_message:'synthetic only',
  created_at:dateOf(1),last_reported_at:dateOf(2),reported_count:5}
 const requestBody={action:'resolve',reportId:uuid,sha,note:'Fictional retest was completed twice after correcting the observed issue.'}
 let listing,lastJob,requested
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  const path=new URL(String(url)).pathname
  requested.push(path)
  assert.equal(init?.method??'GET','GET')
  if(path.endsWith('/deploy-main.yml/runs'))return Response.json({workflow_runs:listing})
  const id=path.endsWith('/124/jobs')?124:123
  assert.ok(path.endsWith('/'+id+'/jobs'))
  return Response.json({jobs:[{run_id:id,name:'Publiceer Main',status:'completed',conclusion:id===124?lastJob:'success'}]})
 })
 for(const [report,runs,job,status,message] of [
  [{...incident,last_reported_at:dateOf(3)},[published],null,409,/laatste foutmelding/],
  [{...incident,last_reported_at:dateOf(4)},[published],null,409,/laatste foutmelding/],
  [incident,[{...published,updated_at:dateOf(2)}],null,503,/tijdelijk niet controleerbaar/],
  [incident,[published,{...later,updated_at:dateOf(1)}],null,503,/tijdelijk niet controleerbaar/],
  [incident,[published,later],'success',409,/laatst succesvol gedeployde versie/],
  [incident,[published,{...later,conclusion:'failure'}],'success',409,/geen succesvol/i],
  [incident,[published,later],'skipped',200,null],
 ]){
  listing=runs
  lastJob=job
  requested=[]
  const f=fixture({reports:[report]})
  const result=await run(f,'report',request('/api/god/error-reports','POST',requestBody))
  assert.equal(result.status,status,JSON.stringify([report,runs,job]))
  const body=await result.json()
  const writes=f.calls.filter(call=>call.name==='upt_god_error_report_resolve_verified')
  if(message){
   assert.match(body.error,message)
   assert.deepEqual(writes,[])
  }else{
   assert.deepEqual(body.evidence,{sha,runId:123,environment:'main'})
   assert.equal(writes.length,1)
   assert.equal(writes[0].args.p_expected_last_reported_at,dateOf(2))
   assert.equal(writes[0].args.p_expected_reported_count,5)
  }
  assert.ok(requested[0].endsWith('/deploy-main.yml/runs'))
  // A backwards run is inconsistent evidence, so it must not advance to any job read.
  assert.equal(requested.length,runs.some(row=>row.created_at>row.updated_at)?1:runs.length+1)
 }
})
