import test from "node:test"
import assert from "node:assert/strict"
import {generateKeyPairSync} from "node:crypto"
import app from "../src/api/worker.ts"
import {nativeMakerTextExecution} from "../src/api/native-maker-text-execution.ts"

const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const qa="https://npbjrtiolqperdgljnhi.supabase.co"
const SHA="a".repeat(40)
const token="uptilldawn-god-session=short-lived-private-token"
const file="app/(app)/admin/page.tsx"
const OTHER="app/layout.tsx"
const MIGRATION="supabase/migrations/20261101120000_initial.sql"
const requests=(body,headers={})=>new Request(origin+"/api/god/text-execution",{
 method:"POST",headers:{"Content-Type":"application/json",Origin:origin,...headers},
 body:JSON.stringify(body)
})
const makeDb=({valid=true,credential="secure-github-test-token",credentialError=null,markError=null}={})=>{
 const calls=[]
 const db={rpc:(name,args)=>{
  calls.push({name,args})
  if(name==="upt_god_session_valid")return {data:valid,error:null}
  if(name==="upt_god_repository_secret"){
   const q={retry(value){assert.equal(value,false);return q},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return Promise.resolve({data:credential,error:credentialError})}}
   return q
  }
  if(name==="upt_god_error_report_mark_working")return {data:null,error:markError}
  if(name==="upt_god_open_error_report")return {data:{id:args.p_report,status:"maker_working",route:"/admin",
   error_message:"Fixture",created_at:"2026-01-01T00:00:00Z",last_reported_at:"2026-01-01T00:00:00Z",reported_count:1},error:null}
  throw Error("Unexpected RPC "+name)
 }}
 return {db,calls}
}
const index=[{file,line:8,kind:"functie",label:"Admin",handler:"Page"}]
const toBase64=text=>Buffer.from(text,"utf8").toString("base64")
const githubFile=text=>({content:toBase64(text),encoding:"base64",
 size:Buffer.byteLength(text)})
function network({tree=[file,OTHER,MIGRATION],indexValue=index,fileReply=githubFile("export default function Page(){return null}")}={}){
 const seen=[]
 const original=globalThis.fetch
 globalThis.fetch=async(url,init)=>{
  const u=String(url);seen.push({url:u,authorization:init?.headers?.Authorization})
  assert.ok(u.startsWith("https://api.github.com/repos/denkyaan/UpTillDawn-Crew/"))
  if(u.endsWith("/git/ref/heads/main"))return Response.json({object:{sha:SHA}})
  if(u.includes("/git/trees/"+SHA+"?recursive=1"))
   return Response.json({truncated:false,tree:tree.map(path=>({path,type:"blob"}))})
  if(u.includes("/contents/lib/god-source-index.json?ref="+SHA))
   return Response.json(githubFile(JSON.stringify(indexValue)))
  if(u.includes("/contents/"+file.split("/").map(encodeURIComponent).join("/")+"?ref="+SHA))
   return Response.json(fileReply)
  if(u.includes("/contents/"+MIGRATION+"?ref="+SHA))
   return Response.json(githubFile("-- approved original sql"))
  if(u.includes("/contents/"+OTHER+"?ref="+SHA))
   return Response.json(githubFile("export const metadata={}"))
  throw Error("Unexpected source GET "+u)
 }
 return {seen,restore:()=>{globalThis.fetch=original}}
}
function aiEngine({changes=[{path:file,content:"export default function Page(){return 'new'}"}],
 selected=[file],seen=[]}={}){
 return {run:async(_,input)=>{
  seen.push(input)
  if(seen.length%2===1)return {response:JSON.stringify({
   answer:"Select relevant Admin source",paths:selected
  })}
  return {response:JSON.stringify({title:"Reviewable admin source update",
   answer:"Concept, nog niet gepubliceerd.",changes})}
 }}
}
const call=(fixture,body,ai,cookie=token,env={SUPABASE_URL:qa},headers={})=>
 nativeMakerTextExecution(fixture.db,requests(body,headers),cookie,env,ai)
test("natural-language Maker proposal requires signed QA private session and rejects cross-site",async()=>{
 const none=makeDb(),noSession=await call(none,{message:"Admin layout"},aiEngine(),"")
 assert.equal(noSession.status,401)
 assert.equal(none.calls.length,0)
 const expired=makeDb({valid:false})
 assert.equal((await call(expired,{message:"Admin layout"},aiEngine())).status,401)
 assert.deepEqual(expired.calls.map(x=>x.name),["upt_god_session_valid"])
 const off=makeDb()
 assert.equal((await call(off,{message:"Admin layout"},aiEngine(),token,
  {SUPABASE_URL:"https://eakoavcieossazqzplke.supabase.co"})).status,503)
 assert.equal(off.calls.length,0)
 const cross=makeDb()
 assert.equal((await call(cross,{message:"Admin layout"},aiEngine(),token,{SUPABASE_URL:qa},
  {Origin:"https://outside.invalid"})).status,403)
 assert.equal(cross.calls.length,0)
})
test("Maker natural text generates only a reviewable source proposal for exactly pinned Main SHA",async()=>{
 const f=makeDb(),n=network(),calls=[]
 const changes=[{path:file,content:"export default function Page(){return 'new'}"},
  {path:"docs/ai-review.md",content:"Changes to consider"}]
 try{
  const response=await call(f,{message:"Wijzig Admin layout"},aiEngine({changes,seen:calls}))
  assert.equal(response.status,200)
  const result=await response.json()
  assert.deepEqual(result,{base:SHA,title:"Reviewable admin source update",
   answer:"Concept, nog niet gepubliceerd.",changes,selectedFiles:[file],
   sourceSelection:"Select relevant Admin source"})
  assert.equal(calls.length,2)
  assert.ok(n.seen.every(item=>item.authorization==="Bearer secure-github-test-token"))
  assert.ok(n.seen.every(item=>!item.url.includes("production")))
  assert.ok(!f.calls.some(x=>x.name.includes("publish")))
  assert.deepEqual(f.calls.map(x=>x.name),[
   "upt_god_session_valid","upt_god_repository_secret"
  ])
 }finally{n.restore()}
})
test("managed Maker text draft never checks the saved personal key or falls back anonymously",async()=>{
 const f=makeDb({credential:"stale-fixture-personal-key"})
 const n=network()
 const fixtureFetch=globalThis.fetch
 let mint=0,deny=false
 const env={SUPABASE_URL:qa,MAKER_GITHUB_ENVIRONMENT:'main',MAKER_GITHUB_APP_ID:'20',
  MAKER_GITHUB_INSTALLATION_ID:'1841',MAKER_GITHUB_PRIVATE_KEY:generateKeyPairSync('rsa',{modulusLength:2048}).privateKey.export({format:'pem',type:'pkcs8'})}
 globalThis.fetch=async(url,init)=>{
  if(String(url).endsWith('/1841/access_tokens')){
   mint++
   return Response.json({token:'synthetic-managed-draft-token',expires_at:new Date(Date.now()+3600000).toISOString(),
    permissions:{contents:'read',pull_requests:'read',actions:'read'},repositories:[{id:1380916685,full_name:'denkyaan/UpTillDawn-Crew'}]})
  }
  assert.equal(init.headers.Authorization,'Bearer synthetic-managed-draft-token')
  if(deny){n.seen.push({url,authorization:init.headers.Authorization});return Response.json({}, {status:401})}
  return fixtureFetch(url,init)
 }
 try{
  const result=await call(f,{message:'Pas Admin layout aan'},aiEngine(),token,env)
  assert.equal(result.status,200)
  assert.deepEqual((await result.json()).selectedFiles,[file])
  assert.equal(mint,1)
  assert.equal(n.seen.length,4)
  assert.deepEqual(f.calls.map(x=>x.name),['upt_god_session_valid'])
  deny=true;n.seen.length=0
  assert.equal((await call(f,{message:'Pas Admin layout aan'},aiEngine(),token,env)).status,403)
  assert.equal(n.seen.length,1)
  n.seen.length=0
  assert.equal((await call(f,{message:'Pas Admin layout aan'},aiEngine(),token,{...env,MAKER_GITHUB_ENVIRONMENT:'production'})).status,503)
  assert.deepEqual(n.seen,[])
  assert.ok(!f.calls.some(row=>row.name==='upt_god_repository_secret'))
 }finally{n.restore()}
})
test("unreviewed existing file and historical SQL migration proposals are rejected before touching error reports",async()=>{
 const payload={message:"Wijzig Admin UI",errorReportId:"33333333-3333-4333-8333-333333333333"}
 for(const changes of [
  [{path:OTHER,content:"export const metadata={title:'changed'}"}],
  [{path:MIGRATION,content:"-- altered historical SQL"}],
  [{path:"docs/not-seen.md",content:null}],
  [{path:"docs/duplicate.md",content:"first"},{path:"docs/duplicate.md",content:"second"}],
  [{path:"supabase/migrations/20000101000000_bad.sql",content:"select 1"}]
 ]){
  const f=makeDb(),n=network()
  try{
   const response=await call(f,payload,aiEngine({changes}))
   assert.equal(response.status,409,JSON.stringify(changes))
   assert.ok(!f.calls.some(x=>x.name==="upt_god_error_report_mark_working"))
  }finally{n.restore()}
 }
})
test("valid error report marking occurs only AFTER source and model have been safely validated",async()=>{
 const f=makeDb(),n=network(),id="33333333-3333-4333-8333-333333333333"
 try{
  const r=await call(f,{message:"Fix Admin crash",errorReportId:id},aiEngine())
  assert.equal(r.status,200)
  const scope={p_token:"short-lived-private-token",p_report:id}
  assert.deepEqual(f.calls.slice(-2),[
   {name:"upt_god_error_report_mark_working",args:scope},
   {name:"upt_god_open_error_report",args:scope},
  ])
 }finally{n.restore()}
})
test("AI source cannot use missing repository credentials and will never call GitHub anonymously",async()=>{
 const f=makeDb({credential:null}),old=globalThis.fetch;let count=0
 globalThis.fetch=async()=>{count++;throw Error("Should not request anonymous Github")}
 try{
  const r=await call(f,{message:"Fix Admin crash"},aiEngine())
  assert.equal(r.status,428)
  assert.equal(count,0)
 }finally{globalThis.fetch=old}
})
test("invalid selection is rejected before loading any arbitrary new source",async()=>{
 const f=makeDb(),n=network(),ai=aiEngine({selected:["../../../private.env"]})
 try{
  const response=await call(f,{message:"Fix Admin crash"},ai)
  assert.equal(response.status,502)
  assert.equal(n.seen.filter(x=>x.url.includes("/contents/")).length,1)
 }finally{n.restore()}
})
test("deploy candidate denies Maker text-execution before any GitHub/AI or Main source bridge",async()=>{
 let original=0
 const env={SUPABASE_URL:qa,SUPABASE_ANON_KEY:"sb_publishable_test",
  UPT_MIGRATION_ALLOW_WRITES:"false",
  MAIN_AUTH:{fetch:async()=>{original++;throw Error("Legacy proxy must remain unused")}}
 }
 const response=await app.request(origin+"/api/god/text-execution",{
  method:"POST",headers:{Origin:origin,"Content-Type":"application/json"},
  body:JSON.stringify({message:"Fix Admin crash"})
 },env)
 assert.equal(response.status,503)
 assert.deepEqual(await response.json(),{error:"migration_writes_disabled"})
 assert.equal(original,0)
})

test('Maker model selection cannot read an existing but unoffered file',async()=>{
 const outside='docs/unrelated-samples.md'
 const f=makeDb(),n=network({tree:[file,outside]})
 const seen=[]
 try{
  const result=await call(f,{message:"Fix Admin crash"},aiEngine({selected:[file,outside],seen}))
  assert.equal(result.status,409)
  assert.equal(seen.length,1)
  assert.ok(!n.seen.some(x=>x.url.endsWith(outside+'?ref='+SHA)))
  assert.deepEqual(f.calls.map(x=>x.name),['upt_god_session_valid','upt_god_repository_secret'])
 }finally{n.restore()}
})
test('disconnecting during AI selection ignores the late reply and does not mark a Maker incident',async()=>{
 const f=makeDb(),n=network(),controller=new AbortController()
 const report="33333333-3333-4333-8333-333333333333"
 const req=new Request(requests({message:'Fix Admin crash',errorReportId:report}),{signal:controller.signal})
 const calls=[]
 try{
  const result=await nativeMakerTextExecution(f.db,req,token,{SUPABASE_URL:qa},{run:async(_,args)=>{
   calls.push(args)
   controller.abort()
   return {response:{answer:'Late reply',paths:[file]}}
  }})
  assert.equal(result.status,408)
  assert.equal(calls.length,1)
  assert.deepEqual(f.calls.map(x=>x.name),['upt_god_session_valid','upt_god_repository_secret'])
  assert.equal(n.seen.filter(entry=>entry.url.includes('/contents/')).length,1)
 }finally{n.restore()}
})

test('signed Worker text draft verifies the exact incident after a void status write', async t=>{
 const routeOrigin='https://uptilldawn-main.uptilldawn.workers.dev'
 const id='11111111-1111-4111-8111-111111111111'
 const report='33333333-3333-4333-8333-333333333333'
 const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
 const expires_at=Math.floor(Date.now()/1000)+3600
 const access=encode({alg:'HS256',typ:'JWT'})+'.'+encode({sub:id,exp:expires_at})+'.fixture'
 const ssr='sb-npbjrtiolqperdgljnhi-auth-token=base64-'+encode({
  access_token:access,refresh_token:'fixture-refresh',expires_at,user:{id,app_metadata:{},user_metadata:{}},
 })
 const row={id:report,status:'maker_working',route:'/admin',error_message:'Fixture error',
  created_at:'2026-01-01T00:00:00Z',last_reported_at:'2026-01-01T00:01:00Z',reported_count:1}
 const n=network()
 const fixtureGitHub=globalThis.fetch
 t.after(n.restore)
 const mark='upt_god_error_report_mark_working', detail='upt_god_open_error_report'
 const phases=[
  {name:'unchanged status',status:409,data:{...row,status:'needs_maker'}},
  {name:'missing incident',status:409,data:null},
  {name:'unexpected incident',status:503,data:{...row,id}},
  {name:'failed lookup',status:503,outage:true},
  {name:'confirmed status',status:200,data:row},
  {name:'lost write receipt',status:503,lost:true},
  {name:'cancelled status lookup',status:503,disconnect:true},
 ]
 for(const phase of phases){
  const calls=[],modelCalls=[]
  const controller=new AbortController()
  let stopped
  const started=new Promise(resolve=>{stopped=resolve})
  globalThis.fetch=async (input,init)=>{
   const req=new Request(input,init)
   const url=new URL(req.url)
   if(url.origin!==qa){
    assert.equal(url.origin,'https://api.github.com')
    assert.equal(req.method,'GET')
    return fixtureGitHub(req.url,init)
   }
   assert.equal(req.headers.get('authorization'),'Bearer '+access)
   const op=url.pathname.split('/').at(-1)
   calls.push(op)
   if(op==='upt_current_session_context')return Response.json([{id,role:'staff',approved:true,account_blocked:false,is_owner:true}])
   if(op==='upt_god_session_valid')return Response.json(true)
   if(op==='upt_god_repository_secret')return Response.json('secure-github-test-token')
   assert.ok(op===mark||op===detail,'Unexpected database call: '+op)
   assert.deepEqual(await req.json(),{p_token:'short-lived-private-token',p_report:report})
   assert.equal(modelCalls.length,2,'Incident is touched only after the proposal is validated')
   if(op===mark)return phase.lost?Response.json({message:'Synthetic diagnostic'},{status:503}):Response.json(null)
   if(phase.disconnect){
    stopped(req.signal)
    return new Promise((_,reject)=>req.signal.addEventListener('abort',()=>reject(req.signal.reason),{once:true}))
   }
   if(phase.outage)return Response.json({message:'Synthetic diagnostic'},{status:503})
   return Response.json(phase.data)
  }
  const pending=app.request(routeOrigin+'/api/god/text-execution',{
   method:'POST',headers:{Origin:routeOrigin,Cookie:ssr+'; '+token,'Content-Type':'application/json'},
   body:JSON.stringify({message:'Wijzig Admin layout',errorReportId:report}),signal:controller.signal,
  },{
   SUPABASE_URL:qa,SUPABASE_ANON_KEY:'sb_publishable_route_fixture',AI:aiEngine({seen:modelCalls}),
   UPT_MIGRATION_NATIVE_AUTH_ENABLED:'true',UPT_MIGRATION_RUNTIME_TARGET:'main-standalone',
   UPT_MIGRATION_ALLOW_WRITES:'true',
  })
  if(phase.disconnect){
   const signal=await Promise.race([started,pending.then(()=>assert.fail('Expected status lookup'))])
   controller.abort()
   assert.equal(signal.aborted,true)
  }
  const response=await pending
  assert.equal(response.status,phase.status,phase.name)
  const body=await response.json()
  assert.match(response.headers.get('cache-control'),/no-store/)
  if(phase.status===200)assert.equal(body.base,SHA)
  else {
   assert.equal(body.changes,undefined)
   assert.equal(body.code,'incident_status_unconfirmed')
   assert.doesNotMatch(JSON.stringify(body),/Synthetic diagnostic/)
  }
  assert.deepEqual(calls,['upt_current_session_context','upt_god_session_valid','upt_god_repository_secret',mark,
   ...(phase.lost?[]:[detail])],phase.name+': '+JSON.stringify(body))
 }
})

test("Maker does not draft from a selected source when GitHub returns undecodable UTF-8",async()=>{
 const f=makeDb(),n=network({fileReply:{content:Buffer.from([0xc3,0x28]).toString("base64"),encoding:"base64",size:2}}),seen=[]
 try{
  const result=await call(f,{message:"Wijzig Admin layout"},aiEngine({seen}))
  assert.equal(result.status,422)
  assert.match((await result.json()).error,/kon niet veilig worden gedecodeerd/)
  assert.equal(seen.length,1,"do not invoke the drafting step when the selected source is unreadable")
  assert.equal(n.seen.filter(entry=>entry.url.includes("/contents/app/")).length,1)
  assert.deepEqual(f.calls.map(row=>row.name),["upt_god_session_valid","upt_god_repository_secret"])
 }finally{n.restore()}
})
