import test from "node:test"
import assert from "node:assert/strict"
import app from "../src/api/worker.ts"
import {nativeOriginalBriefingAnalyze} from "../src/api/native-original-briefing-analysis.ts"
import {nativeOriginalAdministrationOcr} from "../src/api/native-original-administration-ocr.ts"
import {nativeMainOcrDiagnostic} from "../src/api/native-original-ocr-diagnostic.ts"
import {report} from "../scripts/legacy-route-audit.mjs"

const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const qa="https://npbjrtiolqperdgljnhi.supabase.co"
const uid="11111111-1111-4111-8111-111111111111"
const req=(path,body,headers={})=>new Request(origin+path,{method:"POST",
 headers:{Origin:origin,"Sec-Fetch-Site":"same-origin",...headers},...(body===undefined?{}:{body})})
const fileForm=(name,content,type)=>{const form=new FormData()
 form.set("file",new File([content],name,{type}))
 return form}

test("all three original document routes are registered without Next proxy",()=>{
 for(const path of ["/api/briefing-analyze","/api/administration/ocr",
  "/api/diagnostics/cloudmersive-ocr"]){
  assert.ok(!report.pending.some(x=>x.includes(path+" [")),path)
 }
 assert.equal(report.allOriginalPairsAccountedFor,true)
 assert.equal(report.fullCutoverAllowed,false)
})
test("public QA blocks briefing and OCR before SQL, authentication or provider network",async()=>{
 let requests=0
 const env={SUPABASE_URL:qa,SUPABASE_ANON_KEY:"sb_publishable_fixture",
  UPT_MIGRATION_ALLOW_WRITES:"false",MAIN_AUTH:{fetch:async()=>{requests++;throw Error("no legacy")}}}
 for(const path of ["/api/briefing-analyze","/api/administration/ocr"]){
  const result=await app.request(req(path,fileForm("document.txt","Hello","text/plain")),{},env)
  assert.equal(result.status,503,path)
  assert.deepEqual(await result.json(),{error:"migration_writes_disabled"})
 }
 assert.equal(requests,0)
})
test("briefing document fallback requires original approved Admin/Responsible and defaults to local only",async()=>{
 const calls=[]
 const db={rpc:async(name)=>{calls.push(name);return {data:[{id:uid,effective_role:"admin",approved:true,account_blocked:false}],error:null}}}
 const file=fileForm("briefing.txt","Sound check at 16h","text/plain")
 const disabled=await nativeOriginalBriefingAnalyze(req("/api/briefing-analyze",file),db,uid,{})
 assert.equal(disabled.status,503)
 assert.deepEqual(await disabled.json(),{error:"Externe AI-analyse staat uit. Gebruik de lokale briefingimport."})
 assert.deepEqual(calls,["upt_current_session_context"])
 const noRole={rpc:async()=>({data:[{id:uid,effective_role:"staff",approved:true,account_blocked:false}],error:null})}
 const denied=await nativeOriginalBriefingAnalyze(req("/api/briefing-analyze",fileForm("briefing.txt","Sound check","text/plain")),noRole,uid,
  {UPT_ENABLE_EXTERNAL_BRIEFING_AI:"true",OPENAI_API_KEY:"test"})
 assert.equal(denied.status,403)
 const forbidden=await nativeOriginalBriefingAnalyze(req("/api/briefing-analyze",fileForm("briefing.txt","ok","text/plain"),
  {Origin:"https://hostile.example"}),db,uid,{})
 assert.equal(forbidden.status,403)
 const unsafe=await nativeOriginalBriefingAnalyze(req("/api/briefing-analyze",fileForm("briefing.exe","hi","text/plain")),db,uid,{})
 assert.equal(unsafe.status,400)
})
test("OCR requires same-origin and private configured key, and rejects unsupported file bytes",async()=>{
 const missing=await nativeOriginalAdministrationOcr(req("/api/administration/ocr"),uid)
 assert.equal(missing.status,503)
 assert.deepEqual(await missing.json(),{error:"ocr_not_configured"})
 const hostile=await nativeOriginalAdministrationOcr(req("/api/administration/ocr",undefined,
  {Origin:"https://hostile.example"}),uid,"secret")
 assert.equal(hostile.status,403)
 const malformed=await nativeOriginalAdministrationOcr(req("/api/administration/ocr",
  fileForm("x.pdf","not a PDF","application/pdf")),uid,"secret")
 assert.equal(malformed.status,422)
 assert.deepEqual(await malformed.json(),{error:"invalid_language"})
})
test("deployment diagnostic rejects anonymous browser requests before provider secret and network",async()=>{
 const result=await nativeMainOcrDiagnostic(req("/api/diagnostics/cloudmersive-ocr"))
 assert.equal(result.status,401)
 assert.deepEqual(await result.json(),{status:"unauthorized"})
 const routed=await app.request(req("/api/diagnostics/cloudmersive-ocr"),{},{SUPABASE_URL:qa,SUPABASE_ANON_KEY:"sb_publishable_fixture"})
 assert.equal(routed.status,401)
})
const briefingPath='/api/briefing-analyze'
const approvedBriefing={
 rpc:async(name)=>{
  assert.equal(name,'upt_current_session_context')
  return {data:[{id:uid,effective_role:'responsible_lead',approved:true,account_blocked:false}],error:null}
 },
}
const enabledBriefing={UPT_ENABLE_EXTERNAL_BRIEFING_AI:'true',OPENAI_API_KEY:'synthetic-local-fixture'}
const localBriefing=()=>fileForm('notes.txt','Aankomst 16:00; briefing bij ingang A.','text/plain')

test('optional briefing analysis leaves incomplete, empty, unsupported and overrunning local uploads untouched',async t=>{
 const network=t.mock.method(globalThis,'fetch',async()=>assert.fail('preflight does not contact the provider'))
 const textOnly=new FormData()
 textOnly.set('file','Selecteer een bestand')
 for(const [form,status,error] of [
  [textOnly,400,'Geen bestand ontvangen.'],
  [fileForm('empty.txt','','text/plain'),400,'Bestand is leeg of groter dan 20 MB.'],
  [fileForm('agenda.rtf','Meeting 16h','application/rtf'),415,'Dit bestandstype wordt niet ondersteund.'],
  [fileForm('large.txt',new Uint8Array(20*1024*1024+1),'text/plain'),400,'Bestand is leeg of groter dan 20 MB.'],
 ]){
  const response=await nativeOriginalBriefingAnalyze(req(briefingPath,form),approvedBriefing,uid,enabledBriefing)
  assert.equal(response.status,status)
  assert.deepEqual(await response.json(),{error})
 }
 const missingKey=await nativeOriginalBriefingAnalyze(req(briefingPath,localBriefing()),approvedBriefing,uid,
  {UPT_ENABLE_EXTERNAL_BRIEFING_AI:'true'})
 assert.equal(missingKey.status,503)
 assert.deepEqual(await missingKey.json(),{error:'Documentanalyse is niet geconfigureerd.'})
 assert.equal(network.mock.callCount(),0)
})

test('verified optional analysis keeps usable text, skips empty response items and always cleans up its own temporary file',async t=>{
 const calls=[]
 let reply
 t.mock.method(globalThis,'fetch',async(url,settings)=>{
  const endpoint=new URL(String(url))
  assert.equal(endpoint.origin,'https://api.openai.com')
  assert.equal(settings.headers.Authorization,'Bearer synthetic-local-fixture')
  calls.push([settings.method,endpoint.pathname])
  if(endpoint.pathname==='/v1/files'){
   assert.equal(settings.body.get('purpose'),'user_data')
   assert.equal(settings.body.get('file').name,'notes.txt')
   return Response.json({id:'file-briefing-fixture'})
  }
  if(endpoint.pathname==='/v1/responses'){
   const submitted=JSON.parse(settings.body)
   assert.deepEqual(submitted.input[0].content[0],{type:'input_file',file_id:'file-briefing-fixture'})
   if(reply instanceof Error)throw reply
   return Response.json(reply)
  }
  assert.equal(endpoint.pathname,'/v1/files/file-briefing-fixture')
  return new Response(null,{status:204})
 })
 for(const [payload,status,expected] of [
  [{output:[{}, {content:[]},{content:[{type:'briefing_metadata',text:'not briefing text'},
   {type:'output_text',text:'{"title":null,"instructions":" Aankomst om 16:00. "}' }]}]},200,
   {title:'',instructions:'Aankomst om 16:00.'}],
  [{output_text:'{"title":"  Ploegenbriefing  ","instructions":null}'},200,
   {title:'Ploegenbriefing',instructions:''}],
  [{},502,{error:'Geen analyse ontvangen.'}],
  [new Error('fixture connection lost'),502,{error:'Documentanalyse kon niet worden verwerkt.'}],
 ]){
  reply=payload
  calls.length=0
  const result=await nativeOriginalBriefingAnalyze(req(briefingPath,localBriefing()),approvedBriefing,uid,enabledBriefing)
  assert.equal(result.status,status)
  assert.deepEqual(await result.json(),expected)
  assert.deepEqual(calls,[
   ['POST','/v1/files'],['POST','/v1/responses'],['DELETE','/v1/files/file-briefing-fixture'],
  ])
 }
})

for(const stop of ['disconnect','timeout']){
 test('an interrupted OCR upload never reaches the provider on '+stop,async t=>{
  const started=Promise.withResolvers(), controller=new AbortController()
  let cancelled=0, calls=0
  t.mock.method(globalThis,'fetch',async()=>{calls++;throw Error('provider is not permitted in this fixture')})
  t.mock.timers.enable({apis:['setTimeout']})
  const request=new Request('https://fixture.invalid/api/administration/ocr',{
   method:'POST',headers:{'content-type':'multipart/form-data; boundary=fixture',origin:'https://fixture.invalid','sec-fetch-site':'same-origin'},
   body:new ReadableStream({pull(){started.resolve();return new Promise(()=>{})},cancel(){cancelled++}}),
   duplex:'half',signal:controller.signal,
  })
  const pending=nativeOriginalAdministrationOcr(request,uid,'fixture-only')
  await started.promise
  if(stop==='disconnect')controller.abort()
  else t.mock.timers.tick(20_000)
  const result=await pending
  assert.equal(result.status,413)
  assert.deepEqual(await result.json(),{error:'upload_too_large_or_invalid'})
  assert.equal(cancelled,1)
  assert.equal(calls,0)
 })
}
