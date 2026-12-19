import test from "node:test"
import assert from "node:assert/strict"
import app from "../src/api/worker.ts"
import {nativeMakerSourcePost} from "../src/api/native-maker-source-post.ts"
import {nativeMakerSqlPost} from "../src/api/native-maker-sql-post.ts"
const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const qa="https://npbjrtiolqperdgljnhi.supabase.co"
const god="uptilldawn-god-session=private-owner-session"
const a="a".repeat(40),b="b".repeat(40),c="c".repeat(40)
const request=(path,body,headers={})=>new Request(origin+path,{
 method:"POST",headers:{Origin:origin,"Content-Type":"application/json",...headers},
 body:JSON.stringify(body)
})
function fixture({session=true,secret="private-fixture-credential",credentialError=null,databaseSecret="db-management-credential",sqlReceipt={data:null,error:null}}={}){
 const calls=[]
 const db={rpc:(name,args)=>{
  calls.push({name,args})
  if(name==="upt_god_session_valid")return {data:session,error:null}
  if(name==="upt_god_repository_secret"){
   const q={retry(value){assert.equal(value,false);return q},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return Promise.resolve({data:secret,error:credentialError})}}
   return q
  }
  if(name==="upt_god_database_secret")return {data:databaseSecret,error:null}
  if(["upt_god_database_connect","upt_god_database_disconnect"].includes(name)){
   const q={retry(enabled){assert.equal(enabled,false);return q},
    abortSignal(signal){assert.equal(signal.aborted,false);return sqlReceipt instanceof Error?Promise.reject(sqlReceipt):Promise.resolve(sqlReceipt)}}
   return q
  }
  throw Error("Unexpected RPC: "+name)
 }}
 return {db,calls}
}
const source=(f,body,cookies=god,env={SUPABASE_URL:qa},headers={})=>
 nativeMakerSourcePost(f.db,request("/api/god/source",body,headers),cookies,env)
const sql=(f,body,cookies=god,env={SUPABASE_URL:qa},headers={})=>
 nativeMakerSqlPost(f.db,request("/api/god/sql",body,headers),cookies,env)
test("Maker source & SQL mutations deny unauthenticated, expired, cross-site and production identities before HTTP",async()=>{
 for(const kind of ["source","sql"]){
  const run=kind==="source"?source:sql
  const f=fixture()
  assert.equal((await run(f,{action:"disconnect"},"")).status,401)
  assert.equal(f.calls.length,0)
  const expired=fixture({session:false})
  assert.equal((await run(expired,{action:"disconnect"})).status,401)
  assert.deepEqual(expired.calls.map(x=>x.name),["upt_god_session_valid"])
  const cross=fixture()
  assert.equal((await run(cross,{action:"disconnect"},god,{SUPABASE_URL:qa},{Origin:"https://external.invalid"})).status,403)
  assert.deepEqual(cross.calls,[])
  const prod=fixture()
  assert.equal((await run(prod,{action:"disconnect"},god,{SUPABASE_URL:"https://eakoavcieossazqzplke.supabase.co"})).status,503)
  assert.deepEqual(prod.calls,[])
 }
})
test("SQL read-only Production management query is explicit and never includes session cookie",async()=>{
 const f=fixture()
 const old=globalThis.fetch;const seen=[]
 globalThis.fetch=async (url,opts)=>{
  seen.push({url:String(url),headers:opts.headers,body:JSON.parse(opts.body)})
  return Response.json([{database:"postgres"}])
 }
 try{
  const r=await sql(f,{action:"query",query:"select 1",write:false,environment:"production"})
  assert.equal(r.status,200)
  assert.deepEqual(await r.json(),{environment:"production",data:[{database:"postgres"}]})
  assert.equal(seen.length,1)
  assert.equal(seen[0].url,"https://api.supabase.com/v1/projects/eakoavcieossazqzplke/database/query")
  assert.equal(seen[0].body.read_only,true)
  assert.equal(seen[0].headers.Authorization,"Bearer db-management-credential")
  assert.ok(!JSON.stringify(seen).includes("private-owner-session"))
 }finally{globalThis.fetch=old}
})
test("SQL can never write to production from QA and requires separate explicit local opt-in",async()=>{
 const f=fixture()
 const old=globalThis.fetch;let calls=0
 globalThis.fetch=async()=>{calls++;return Response.json({ok:true})}
 try{
  const production=await sql(f,{action:"query",query:"delete from profiles",write:true,environment:"production"})
  assert.equal(production.status,403)
  assert.equal(calls,0)
  const main=await sql(f,{action:"query",query:"select 1",write:true})
  assert.equal(main.status,403)
  assert.equal(calls,0)
  const enabled=await sql(f,{action:"query",query:"select 1",write:true},god,{
   SUPABASE_URL:qa,UPT_MIGRATION_SQL_WRITES_ENABLED:"true"
  })
  assert.equal(enabled.status,200)
  assert.equal(calls,1)
 }finally{globalThis.fetch=old}
})
test("SQL connect probes its real QA project read-only before storing management secret",async()=>{
 const f=fixture()
 const old=globalThis.fetch;const urls=[]
 globalThis.fetch=async (url,opts)=>{
  urls.push({url:String(url),read_only:JSON.parse(opts.body).read_only})
  return Response.json([{database:"postgres"}])
 }
 try{
  const r=await sql(f,{action:"connect",credential:"x".repeat(32)})
  assert.equal(r.status,200)
  assert.deepEqual(await r.json(),{ok:true,environment:"main"})
  assert.ok(urls[0].url.endsWith("/npbjrtiolqperdgljnhi/database/query"))
  assert.equal(urls[0].read_only,true)
  assert.equal(f.calls.find(x=>x.name==="upt_god_database_connect").args.p_secret,"x".repeat(32))
  const disconnected=fixture()
  assert.equal((await sql(disconnected,{action:"disconnect"})).status,200)
  assert.ok(disconnected.calls.some(x=>x.name==="upt_god_database_disconnect"))
 }finally{globalThis.fetch=old}
})
test("SQL connection probe never saves a key after provider refusal or an outage",async t=>{
 const credential="synthetic-probe-credential-only"
 let providerStatus,calls=0
 t.mock.method(globalThis,"fetch",async(url,init)=>{
  calls++
  assert.equal(new URL(url).origin,"https://api.supabase.com")
  assert.equal(init.redirect,"manual")
  assert.deepEqual(JSON.parse(init.body),{query:"select current_database() as database",read_only:true})
  return Response.json({message:"private fixture provider explanation",credential},{status:providerStatus})
 })
 for(const [status,expected] of [[401,400],[403,400],[503,503]]){
  providerStatus=status
  const f=fixture()
  const response=await sql(f,{action:"connect",credential})
  assert.equal(response.status,expected)
  const result=await response.json()
  assert.match(result.error,status===503?/beheer-API/:/geen databasebevoegdheid/)
  assert.doesNotMatch(JSON.stringify(result),/synthetic-probe-credential|private fixture/)
  assert.deepEqual(f.calls.map(x=>x.name),["upt_god_session_valid"])
 }
 assert.equal(calls,3)
})

test("SQL token writes require a confirmed read-only probe and actual storage receipt",async()=>{
 const original=globalThis.fetch,credential="fixture-sql-credential-not-real"
 let next
 globalThis.fetch=async(url,init)=>{
  assert.equal(url,"https://api.supabase.com/v1/projects/"+qa.split("//")[1].split(".")[0]+"/database/query")
  assert.deepEqual(JSON.parse(init.body),{query:"select current_database() as database",read_only:true})
  return Response.json(next)
 }
 try{
  for(const invalid of [{},[],[{database:""}],[{database:1}],[{database:"a"},{database:"b"}],[{database:"fixture_db",oversized:"a".repeat(4096)}]]){
   next=invalid
   const f=fixture()
   const r=await sql(f,{action:"connect",credential})
   assert.ok(r.status>=500)
   assert.equal(f.calls.filter(x=>x.name.includes("database_connect")).length,0)
  }
  next=[{database:"fixture_db"}]
  for(const action of ["connect","disconnect"]){
   for(const sqlReceipt of [{},{error:null},{data:false,error:null},{data:null,error:{message:credential}},new Error(credential)]){
    const f=fixture({sqlReceipt})
    const r=await sql(f,action==="connect"?{action,credential}:{action})
    assert.equal(r.status,503)
    const body=await r.json()
    assert.equal(body.code,"sql_credential_unconfirmed")
    assert.equal(body.ok,undefined)
    assert.ok(!JSON.stringify(body).includes(credential))
    assert.equal(f.calls.filter(x=>x.name==="upt_god_database_"+action).length,1)
   }
  }
 }finally{globalThis.fetch=original}
})
test("GitHub source input validation rejects unsafe paths, duplicate changes and oversized batches without GitHub writes",async()=>{
 const f=fixture()
 const old=globalThis.fetch;let external=0
 globalThis.fetch=async()=>{external++;throw Error("Unexpected GitHub call")}
 try{
  for(const body of [
   {action:"save",base:a,title:"Valid title",changes:[
    {path:"../.env.production",content:"private"}]},
   {action:"save",base:a,title:"Valid title",changes:[
    {path:"app/page.tsx",content:"test"},{path:"app/page.tsx",content:"test2"}]},
   {action:"save",base:a,title:"Valid title",changes:[
    {path:"app/page.tsx",content:"x".repeat(500_001)}]},
   {action:"publish",number:0,sha:a}
  ]){
   const r=await source(f,body)
   assert.equal(r.status,400)
  }
  assert.equal(external,0)
 }finally{globalThis.fetch=old}
})
test("source save uses exact main base, preserves executable file mode and creates review-only God Mode PR",async()=>{
 const f=fixture();const old=globalThis.fetch;const seen=[]
 globalThis.fetch=async(url,opts)=>{
  const name=String(url),payload=opts.body?JSON.parse(opts.body):null
  seen.push({name,method:opts.method||"GET",payload})
  if(name.endsWith("/git/ref/heads/main"))return Response.json({object:{sha:a}})
  if(name.endsWith("/git/commits/"+a))return Response.json({sha:a,tree:{sha:b}})
  if(name.includes("/git/trees/"+a))return Response.json({truncated:false,tree:[
   {path:"scripts/run.mjs",type:"blob",mode:"100755",sha:c}
  ]})
  if(name.endsWith("/git/trees")&&opts.method==="POST")return Response.json({sha:b})
  if(name.endsWith("/git/commits")&&opts.method==="POST")return Response.json({sha:c})
  if(name.endsWith("/git/refs")&&opts.method==="POST")return Response.json({ref:payload.ref,object:{sha:c}})
  if(name.endsWith("/pulls")&&opts.method==="POST")return Response.json({
   number:449,html_url:"https://github.com/denkyaan/UpTillDawn-Crew/pull/449",state:"open",
   head:{ref:payload.head,sha:c,repo:{full_name:"denkyaan/UpTillDawn-Crew"}},
   base:{ref:payload.base,repo:{full_name:"denkyaan/UpTillDawn-Crew"}},
  })
  throw Error("Unexpected Github call "+name)
 }
 try{
  const r=await source(f,{action:"save",base:a,title:"Test source modification",changes:[
   {path:"scripts/run.mjs",content:"#!/bin/sh\necho success\n"}
  ]})
  assert.equal(r.status,200)
  const result=await r.json()
  assert.equal(result.ok,true)
  assert.match(result.proposal.branch,/^god-mode\/[0-9]+-[a-f0-9-]+$/)
  assert.equal(result.proposal.number,449)
  const tree=seen.find(x=>x.name.endsWith("/git/trees")&&x.method==="POST")
  assert.deepEqual(tree.payload.tree,[{
   path:"scripts/run.mjs",mode:"100755",type:"blob",content:"#!/bin/sh\necho success\n"
  }])
  assert.ok(seen.every(x=>x.name.startsWith("https://api.github.com/repos/denkyaan/UpTillDawn-Crew/")))
  assert.ok(seen.every(x=>x.name.includes("production")===false))
 }finally{globalThis.fetch=old}
})
test("native restore cannot report a PR from a different branch or use an unconfirmed ref",async()=>{
 const repository="denkyaan/UpTillDawn-Crew"
 const f=fixture(),old=globalThis.fetch
 let mode="wrong-ref"
 let writes=[]
 globalThis.fetch=async(url,opts)=>{
  const path=new URL(url).pathname.replace("/repos/"+repository,"")
  const payload=opts.body?JSON.parse(opts.body):null
  if(opts.method==="POST")writes.push(path)
  if(path==="/git/ref/heads/main")return Response.json({object:{sha:a}})
  if(path==="/git/commits/"+b)return Response.json({sha:b,tree:{sha:a}})
  if(path==="/git/commits")return Response.json({sha:c})
  if(path==="/git/refs")return Response.json({ref:payload.ref,object:{sha:mode==="wrong-ref"?b:c}})
  if(path==="/pulls")return Response.json({
   number:449,html_url:"https://github.com/"+repository+"/pull/449",state:"open",
   head:{ref:mode==="wrong-pull"?"god-mode/other":payload.head,sha:c,repo:{full_name:repository}},
   base:{ref:"main",repo:{full_name:repository}},
  })
  throw Error("Unexpected synthetic request "+path)
 }
 try{
  for(const [stage,status,count] of [["wrong-ref",503,2],["wrong-pull",503,3],["valid",200,3]]){
   mode=stage;writes=[]
   const r=await source(f,{action:"restore",base:a,target:b})
   assert.equal(r.status,status)
   assert.deepEqual(writes,["/git/commits","/git/refs","/pulls"].slice(0,count))
   const body=await r.json()
   if(status!==200){assert.equal(body.ok,undefined);assert.equal(body.proposal,undefined)}
   else {assert.equal(body.proposal.number,449);assert.equal(body.proposal.sha,c)}
  }
 }finally{globalThis.fetch=old}
})
test("source proposal refuses a stale Main SHA before it can create a commit",async()=>{
 const f=fixture();const old=globalThis.fetch;const seen=[]
 globalThis.fetch=async url=>{
  seen.push(String(url))
  return Response.json({object:{sha:b}})
 }
 try{
  const r=await source(f,{action:"save",base:a,title:"Valid title",
   changes:[{path:"app/page.tsx",content:"fresh"}]})
  assert.equal(r.status,409)
  assert.equal(seen.length,1)
 }finally{globalThis.fetch=old}
})
test("source publishing refuses unapproved or mismatched PR and can never merge into Production",async()=>{
 const f=fixture();const old=globalThis.fetch;const seen=[]
 globalThis.fetch=async(url,opts)=>{
  const name=String(url);seen.push({name,method:opts.method||"GET"})
  if(name.endsWith("/pulls/449"))return Response.json({
   number:449,state:"open",head:{ref:"god-mode/preview",sha:a,repo:{full_name:"denkyaan/UpTillDawn-Crew"}},
   base:{ref:"main",repo:{full_name:"denkyaan/UpTillDawn-Crew"}}
  })
  if(name.includes("/fast-change-validation.yml/runs"))
   return Response.json({workflow_runs:[]})
  throw Error("Unexpected request "+name)
 }
 try{
  const r=await source(f,{action:"publish",number:449,sha:a})
  assert.equal(r.status,409)
  assert.ok(!seen.some(x=>x.method==="PUT"))
  assert.ok(!seen.some(x=>x.name.includes("production")))
 }finally{globalThis.fetch=old}
})
test("every source & SQL POST is denied before authentication or legacy Next worker on deployed QA",async()=>{
 let proxy=0
 const env={SUPABASE_URL:qa,SUPABASE_ANON_KEY:"sb_publishable_test",
  UPT_MIGRATION_ALLOW_WRITES:"false",UPT_MIGRATION_SQL_WRITES_ENABLED:"false",
  MAIN_AUTH:{fetch:async()=>{proxy++;throw Error("legacy Next unexpectedly used")}}
 }
 for(const path of ["/api/god/source","/api/god/sql"]){
  const r=await app.request(origin+path,{
   method:"POST",headers:{"Content-Type":"application/json",Origin:origin},body:"{}"
  },env)
  assert.equal(r.status,503)
  assert.deepEqual(await r.json(),{error:"migration_writes_disabled"})
 }
 assert.equal(proxy,0)
})

test("publish requires exact comparison evidence, and write-side token failure never retries anonymously",async()=>{
 const fake=fixture({secret:"fixture-comparison-failure-key"});const original=globalThis.fetch;const seen=[]
 try{
  for(const behind_by of [undefined,-1,1,"0"]){
   seen.length=0
   globalThis.fetch=async (url,options)=>{
    const path=new URL(String(url)).pathname
    seen.push(options)
    if(path.endsWith("/pulls/449"))return Response.json({
     number:449,state:"open",head:{ref:"god-mode/preview",sha:a,repo:{full_name:"denkyaan/UpTillDawn-Crew"}},
     base:{ref:"main",repo:{full_name:"denkyaan/UpTillDawn-Crew"}}
    })
    if(path.endsWith("/fast-change-validation.yml/runs"))return Response.json({
     workflow_runs:[{id:1,head_branch:"god-mode/preview",head_sha:a,event:"pull_request",status:"completed",conclusion:"success"}]
    })
    if(path.includes("/compare/"))return Response.json({behind_by})
    throw Error("Unexpected request")
   }
   assert.equal((await source(fake,{action:"publish",number:449,sha:a})).status,behind_by===1?409:503)
   assert.equal(seen.length,3)
   assert.ok(seen.every(call=>!call.method||call.method==="GET"))
  }
  for(const status of [401,403,429]){
   seen.length=0
   globalThis.fetch=async (url,options)=>{
    seen.push(options)
    return Response.json({message:"private provider response"},{status})
   }
   const result=await source(fake,{action:"publish",number:449,sha:a})
   assert.equal(result.status,status===401?403:status)
   assert.equal(seen.length,1)
   assert.match(seen[0].headers.Authorization,/^Bearer /)
   assert.doesNotMatch(await result.text(),/private provider response/)
  }
 }finally{globalThis.fetch=original}
})

test("validated Maker Main publish reaches the exact synthetic merge only for the compared SHA",async()=>{
 const f=fixture();const original=globalThis.fetch;const seen=[]
 globalThis.fetch=async (url,options)=>{
  const path=new URL(String(url)).pathname
  seen.push([path,options])
  if(path.endsWith("/pulls/449"))return Response.json({
   number:449,state:"open",head:{ref:"god-mode/preview",sha:a,repo:{full_name:"denkyaan/UpTillDawn-Crew"}},
   base:{ref:"main",repo:{full_name:"denkyaan/UpTillDawn-Crew"}}
  })
  if(path.endsWith("/fast-change-validation.yml/runs"))return Response.json({
   workflow_runs:[{id:1,head_branch:"god-mode/preview",head_sha:a,event:"pull_request",status:"completed",conclusion:"success"}]
  })
  if(path.endsWith("/compare/main..."+a))return Response.json({behind_by:0})
  if(path.endsWith("/pulls/449/merge"))return Response.json({merged:true,sha:b})
  throw Error("Unexpected request")
 }
 try{
  const result=await source(f,{action:"publish",number:449,sha:a})
  assert.equal(result.status,200)
  assert.equal((await result.json()).sha,b)
  assert.equal(seen.length,4)
  assert.ok(seen.every(([,options])=>options.headers.Authorization.startsWith("Bearer ")))
  assert.equal(seen[3][1].method,"PUT")
  assert.deepEqual(JSON.parse(seen[3][1].body),{sha:a,merge_method:"squash"})
 }finally{globalThis.fetch=original}
})


test("Maker publication stops on wrong target and tells the user to verify an incomplete merge receipt",async t=>{
 let state="different-repo"
 const seen=[]
 t.mock.method(globalThis,"fetch",async (url,options)=>{
  const path=new URL(String(url)).pathname
  seen.push(options.method)
  if(path.endsWith("/pulls/449"))return Response.json({
   number:449,state:"open",head:{ref:"god-mode/preview",sha:a,repo:{full_name:"denkyaan/UpTillDawn-Crew"}},
   base:{ref:"main",repo:{full_name:state==="different-repo"?"rehearsal/other":"denkyaan/UpTillDawn-Crew"}}
  })
  if(path.endsWith("/fast-change-validation.yml/runs"))return Response.json({
   workflow_runs:[{id:1,head_branch:"god-mode/preview",head_sha:a,event:"pull_request",status:"completed",conclusion:"success"}]
  })
  if(path.endsWith("/compare/main..."+a))return Response.json({behind_by:0})
  if(path.endsWith("/pulls/449/merge"))return Response.json(state==="refused"?{merged:false}:{merged:true})
  throw Error("Unexpected fixture request")
 })
 for(const [fixtureState,status,puts] of [["different-repo",409,0],["unconfirmed",503,1],["refused",409,1]]){
  seen.length=0
  state=fixtureState
  const result=await source(fixture(),{action:"publish",number:449,sha:a})
  assert.equal(result.status,status)
  const data=await result.json()
  assert.equal(data.ok,undefined)
  if(state==="unconfirmed")assert.match(data.error,/Controleer de pull request/)
  assert.equal(seen.filter(method=>method==="PUT").length,puts)
 }
})

test('source changes distinguish unavailable GitHub credentials from absent credentials before fetching', async()=>{
 const original=globalThis.fetch
 let fetched=0
 globalThis.fetch=async()=>{fetched++;throw Error('No external fixture request expected')}
 try {
  for(const [options,expected] of [
   [{secret:null},428],[{secret:{}},503],
   [{secret:'fixture-private-repository-key\r\n'},503],
   [{credentialError:{message:'do-not-expose-this-fixture'}},503],
  ]){
   const f=fixture(options)
   const result=await source(f,{action:'restore',base:a,target:b})
   assert.equal(result.status,expected)
   assert.doesNotMatch(await result.text(),/do-not-expose-this-fixture|fixture-private-repository-key/)
   assert.deepEqual(f.calls.map(x=>x.name),['upt_god_session_valid','upt_god_repository_secret'])
  }
  assert.equal(fetched,0)
 }finally {globalThis.fetch=original}
})
