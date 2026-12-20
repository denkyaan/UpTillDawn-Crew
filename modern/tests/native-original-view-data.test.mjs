import test from "node:test"
import assert from "node:assert/strict"
import {nativeOriginalViewData,signingConnectionView} from "../src/api/native-original-view-data.ts"
import {report} from "../scripts/legacy-route-audit.mjs"
const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const uuid="11111111-1111-4111-8111-111111111111"
const other="22222222-2222-4222-8222-222222222222"
const identity={id:uuid,role:"staff",approved:true,account_blocked:false,
 is_owner:false,effective_role:null,full_name:null}
const request=(id,args=[],headers={},signal)=>new Request(origin+"/api/migration/view-data",{
 method:"POST",headers:{Origin:origin,"Content-Type":"application/json",...headers},
 body:JSON.stringify({id,args}),signal
})
function fixture({portal=true,granted=true,eventOptions=[{id:other,name:"Rave"}],eventFailure=false,signingRow=null,approvedAt=null,versionOverride={},signingRead,list=async()=>({data:[{provider:"sumup",updated_at:"2026-01-01"}],error:null})}={}){
 const calls=[]
 const db={rpc:async(name,args)=>{
  calls.push([name,args])
  if(name==="upt_my_portal_assignments")return {data:portal?[{
   portal:"administration",role:"administrative_staff",approved:true,revoked_at:null
  }]:[],error:null}
  if(name==="upt_can_manage_integrations")return {data:granted,error:null}
  if(name==="upt_integration_credentials")return list()
  if(name==="upt_god_session_valid")return {data:true,error:null}
  if(name==="upt_current_is_owner")return {data:true,error:null}
  throw Error("Unexpected RPC "+name)
 },from:(table)=>{
  calls.push(["from",table])
  if(table==="events")return {select:(fields,options)=>{
   assert.equal(fields,"id,name");assert.deepEqual(options,{count:"exact"})
   return {order:(first,direction)=>{
    assert.equal(first,"start_at");assert.deepEqual(direction,{ascending:false,nullsFirst:false})
    return {order:second=>{
     assert.equal(second,"id")
     return {range:(from,to)=>({retry(enabled){assert.equal(enabled,false);return this},abortSignal:async signal=>{
      assert.ok(signal instanceof AbortSignal)
      calls.push(["eventRange",from,to])
      if(eventFailure&&from>=500)return {data:null,count:null,error:{message:"Private dummy detail"}}
      return {data:eventOptions.slice(from,to+1),count:eventOptions.length,error:null}
     }})}
    }}
   }}
  }}
  if(table==="admin_artist_agreement_versions"||table==="administration_contract_signing_requests"){
   let active
   const q={select:()=>q,eq:()=>q,retry(value){assert.equal(value,false);return q},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);active=signal;return q},
    async maybeSingle(){
     const confirmed={data:table==="admin_artist_agreement_versions"?
      {id:other,booking_id:uuid,version_number:2,approved_at:approvedAt,...versionOverride}:signingRow,error:null}
     return signingRead?signingRead(table,active,confirmed):confirmed
    }}
   return q
  }
  throw Error("Unexpected table "+table)
 }}
 return {db,calls}
}
test("source endpoint fully native; cutover remains explicitly blocked",()=>{
 assert.ok(!report.pending.some(x=>x.includes("/api/migration/view-data")))
 assert.equal(report.allOriginalPairsAccountedFor,true)
 assert.equal(report.fullCutoverAllowed,false)
})
test("portal preference retains exact original cookies and does not query SQL",async()=>{
 const f=fixture()
 const response=await nativeOriginalViewData(f.db,identity,request("portal-preference"),
  "uptilldawn-last-portal=promotion",{})
 assert.deepEqual(await response.json(),{value:{lastPortal:"promotion"}})
 assert.deepEqual(f.calls,[])
 for(const fake of ["admin","god","//bad"]){
  const r=await nativeOriginalViewData(f.db,identity,request("portal-preference"),
   "uptilldawn-last-portal="+fake,{})
  assert.deepEqual(await r.json(),{value:{lastPortal:null}})
 }
})
test("non-Administration staff can view only sales integration status and no secrets",async()=>{
 const f=fixture({portal:false})
 const env={SUMUP_API_KEY:"private",SUMUP_MERCHANT_CODE:"merchant",PONTO_CLIENT_ID:"p"}
 const sales=await nativeOriginalViewData(f.db,identity,request("external-services",["sales"]),"",env)
 const payload=await sales.json()
 assert.deepEqual(payload.value.map(v=>v.id),["sumup","eventpay"])
 assert.equal(payload.value[0].state,"credentials_present")
 assert.ok(!JSON.stringify(payload).includes("private"))
 const denied=await nativeOriginalViewData(f.db,identity,request("external-services",["banking"]),"",env)
 assert.equal(denied.status,403)
 const view=await nativeOriginalViewData(f.db,identity,
  request("external-services-view",[[{id:"sumup"},{id:"eventpay"}]]),"",env)
 assert.deepEqual(await view.json(),{value:{
  access:{ok:false},lookup:{available:false,rows:[]},events:null,
  oauthStorageReady:false,weeztixReady:false,oauthReady:{sumup:false,peppol:false}
 }})
 assert.ok(!f.calls.some(([name])=>name==="upt_integration_credentials"))
 const deniedView=await nativeOriginalViewData(f.db,identity,
  request("external-services-view",[[{id:"banking"}]]),"",env)
 assert.equal(deniedView.status,403)
})
test("Administration integration view returns only scoped public metadata",async()=>{
 const f=fixture()
 const env={
  UPT_INTEGRATION_ENCRYPTION_KEY:btoa("a".repeat(32)),
  UPT_WEEZTIX_OAUTH_CLIENT_ID:"client",UPT_WEEZTIX_OAUTH_CLIENT_SECRET:"secret",
  UPT_SUMUP_OAUTH_CLIENT_ID:"client",UPT_SUMUP_OAUTH_CLIENT_SECRET:"secret",
  UPT_BILLIT_OAUTH_CLIENT_ID:"billit",UPT_BILLIT_OAUTH_CLIENT_SECRET:"billit"
 }
 const r=await nativeOriginalViewData(f.db,identity,
  request("external-services-view",[[{id:"weeztix"},{id:"sumup"},{id:"peppol"}]]),"",env)
 assert.equal(r.status,200)
 const data=(await r.json()).value
 assert.deepEqual(data.lookup,{available:true,rows:[{provider:"sumup"}]})
 assert.deepEqual(data.events,{data:[{id:other,name:"Rave"}],error:null})
 assert.equal(data.oauthStorageReady,true)
 assert.equal(data.weeztixReady,true)
 assert.deepEqual(data.oauthReady,{sumup:true,peppol:true})
 assert.ok(!JSON.stringify(data).includes(env.UPT_INTEGRATION_ENCRYPTION_KEY))
 assert.ok(f.calls.some(([name])=>name==="upt_can_manage_integrations"))
})
test("Weeztix options include older events without confusing a partial read with an empty catalogue",async()=>{
 const entries=Array.from({length:501},(_,n)=>({id:'c42d7bb5-b058-41fd-97c3-777fea459'+String(n).padStart(3,'0'),name:'Fictional event '+(n+1)}))
 const load=async f=>(await (await nativeOriginalViewData(f.db,identity,request("external-services-view",[[{id:"weeztix"}]]),"",{})).json()).value
 const complete=fixture({eventOptions:entries})
 assert.deepEqual((await load(complete)).events,{data:entries,error:null})
 assert.deepEqual(complete.calls.filter(([name])=>name==="eventRange"),[["eventRange",0,499],["eventRange",500,999]])
 assert.deepEqual((await load(fixture({eventOptions:entries,eventFailure:true}))).events,{data:null,error:true})
 assert.deepEqual((await load(fixture({eventOptions:[]}))).events,{data:[],error:null})
 const denied=fixture({granted:false,eventOptions:entries})
 assert.equal((await load(denied)).events,null)
 assert.ok(!denied.calls.some(([name])=>name==="from"))
})
test("signing connection remains not configured without private server values",async()=>{
 const f=fixture()
 const r=await nativeOriginalViewData(f.db,identity,request("signing-connection"),"",{})
 assert.deepEqual(await r.json(),{value:{
  configured:false,healthy:false,certificateReady:false,reason:"not_configured"
 }})
 const direct=await signingConnectionView({
  DOCUMENSO_BASE_URL:"http://localhost:8080/",DOCUMENSO_API_KEY:"secret"
 })
 assert.equal(direct.configured,false)
})
test("signing settings reject internal deployment addresses without a connection attempt",async t=>{
 const connect=t.mock.method(globalThis,"fetch",async()=>{assert.fail("no connection may be attempted")})
 for(const host of ["10.25.0.2","172.16.0.8","192.168.10.3","169.254.0.2","127.0.0.1"]){
  const value=await signingConnectionView({
   DOCUMENSO_BASE_URL:"https://"+host+"/",
   DOCUMENSO_API_KEY:"synthetic settings fixture"
  })
  assert.deepEqual(value,{configured:false,healthy:false,certificateReady:false,reason:"not_configured"})
 }
 assert.equal(connect.mock.callCount(),0)
})
test("signing preflight validates IDs, RLS and reports read-only blocked dispatch",async()=>{
 const f=fixture()
 const invalid=await nativeOriginalViewData(f.db,identity,request("artist-signing-preflight",[
  {bookingId:"../not-a-uuid",agreementVersionId:other}
 ]),"",{})
 assert.equal(invalid.status,400)
 const r=await nativeOriginalViewData(f.db,identity,request("artist-signing-preflight",[
  {bookingId:uuid,agreementVersionId:other}
 ]),"",{})
 assert.deepEqual(await r.json(),{value:{
  ready:false,reasons:["approval_missing","signing_request_missing",
   "dispatch_disabled","archive_verification_required"],status:null
 }})
 assert.ok(f.calls.some(([name,table])=>name==="from"&&table===
  "administration_contract_signing_requests"))
 const no=fixture({portal:false})
 const denied=await nativeOriginalViewData(no.db,identity,request("artist-signing-preflight",[
  {bookingId:uuid,agreementVersionId:other}
 ]),"",{})
 assert.equal(denied.status,403)
 assert.ok(!no.calls.some(([name])=>name==="from"))
})
test("unknown IDs, oversized, invalid and cross-site requests never reach SQL",async()=>{
 const f=fixture()
 for(const req of [new Request(origin+"/api/migration/view-data",{
  method:"POST",headers:{Origin:origin,"Content-Type":"text/plain"},body:"no"
 }),request("portal-preference",[],{Origin:"https://evil.invalid"}),
 request("portal-preference",[],{"Sec-Fetch-Site":"cross-site"})]){
  const r=await nativeOriginalViewData(f.db,identity,req,"",{})
  assert.ok([400,403].includes(r.status))
 }
 assert.deepEqual(f.calls,[])
 const unknown=await nativeOriginalViewData(f.db,{...identity,role:"admin"},
  request("no-such-id"),"",{})
 assert.equal(unknown.status,404)
})

test('Documenso readiness reports health without leaking, sending credentials or making writes',async t=>{
 const endpoints=[]
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  const url=new URL(input)
  assert.equal(url.origin,'https://signing.example.invalid')
  assert.equal(init?.method??'GET','GET')
  assert.equal(init?.headers,undefined)
  assert.equal(init.redirect,'error')
  endpoints.push(url.pathname)
  return Response.json({status:'ok',extra:'synthetic private diagnostic'})
 })
 const answer=await signingConnectionView({DOCUMENSO_BASE_URL:'https://signing.example.invalid/',DOCUMENSO_API_KEY:'synthetic secret'})
 assert.deepEqual(endpoints.sort(),['/api/certificate-status','/api/health'])
 assert.deepEqual(answer,{configured:true,healthy:true,certificateReady:true,reason:'ready'})
})
test('Documenso readiness never treats unavailable or oversized certificate data as verified',async t=>{
 const env={DOCUMENSO_BASE_URL:'https://signing.example.invalid',DOCUMENSO_API_KEY:'synthetic secret'}
 for(const [caseName,make,expected] of [
  ['negative status',()=>Response.json({status:'not_ready'}),{healthy:true,reason:'certificate_missing'}],
  ['non-string status',()=>Response.json({status:['ok']}),{healthy:true,reason:'certificate_unverified'}],
  ['invalid UTF-8',()=>new Response(Uint8Array.from([0xc3,0x28])),{healthy:true,reason:'certificate_unverified'}],
  ['missing body',()=>new Response(null),{healthy:true,reason:'certificate_unverified'}],
  ['invalid JSON',()=>new Response('{'),{healthy:true,reason:'certificate_unverified'}],
  ['oversized body',()=>new Response('x'.repeat(8193)),{healthy:true,reason:'certificate_unverified'}],
  ['oversized content length',()=>new Response('ignored',{headers:{'content-length':'8193'}}),{healthy:true,reason:'certificate_unverified'}],
  ['HTTP outage',()=>new Response(null,{status:503}),{healthy:true,reason:'certificate_unverified'}],
  ['network outage',()=>{throw Error('fixture outage')},{healthy:true,reason:'certificate_unverified'}],
 ]){
  await t.test(caseName,async t=>{
   t.mock.method(globalThis,'fetch',async input=>{
    const url=new URL(input)
    assert.equal(url.origin,'https://signing.example.invalid')
    return url.pathname==='/api/health'?Response.json({status:'ok'}):make()
   })
   assert.deepEqual(await signingConnectionView(env),{configured:true,certificateReady:false,...expected})
  })
 }
})

test('leaving the signing view cancels both probes and never reads a late provider body',async t=>{
 const requestAbort=new AbortController()
 const urls=[],signals=[],settle=[]
 let bodiesCancelled=0
 t.mock.method(globalThis,'fetch',(input,init)=>{
  const url=new URL(input)
  assert.equal(url.origin,'https://signing.example.invalid')
  urls.push(url.pathname);signals.push(init.signal)
  return new Promise(resolve=>{settle.push(resolve)})
 })
 const pending=signingConnectionView({DOCUMENSO_BASE_URL:'https://signing.example.invalid',DOCUMENSO_API_KEY:'synthetic secret'},requestAbort.signal)
 await new Promise(setImmediate)
 requestAbort.abort()
 assert.deepEqual(await pending,{configured:true,healthy:false,certificateReady:false,reason:'unreachable'})
 assert.deepEqual(urls,['/api/health','/api/certificate-status'])
 assert.ok(signals.every(signal=>signal.aborted))
 for(const release of settle)release(new Response(new ReadableStream({cancel(){bodiesCancelled++}})))
 await new Promise(setImmediate)
 assert.equal(bodiesCancelled,2)
})

test('a stalled signing status body is cancelled by the shared deadline',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let bodyCancelled=false
 t.mock.method(globalThis,'fetch',async input=>new URL(input).pathname==='/api/health'?
  Response.json({status:'ok'}):new Response(new ReadableStream({cancel(){bodyCancelled=true}})))
 const pending=signingConnectionView({DOCUMENSO_BASE_URL:'https://signing.example.invalid',DOCUMENSO_API_KEY:'synthetic secret'})
 await new Promise(setImmediate)
 t.mock.timers.tick(5001)
 assert.deepEqual(await pending,{configured:true,healthy:true,certificateReady:false,reason:'certificate_unverified'})
 await new Promise(setImmediate)
 assert.equal(bodyCancelled,true)
})


test("approved signing ledger reports the saved phase without dispatching or claiming downloadable proof",async()=>{
 const record={document_type:"artist",document_id:other,document_version:2,document_sha256:"a".repeat(64),signed_pdf_path:null}
 for(const [status,envelope_id,extra] of [
  ["draft",null,["envelope_missing"]],
  ["draft","fixture-envelope",[]],
  ["sent","fixture-envelope",["not_draft"]],
  ["completed","fixture-envelope",["not_draft"]],
 ]){
  const f=fixture({signingRow:{...record,status,envelope_id},approvedAt:"2034-01-02T13:00:00Z"})
  const res=await nativeOriginalViewData(f.db,identity,request("artist-signing-preflight",[
   {bookingId:uuid,agreementVersionId:other}]),"",{})
  assert.equal(res.status,200)
  assert.deepEqual(await res.json(),{value:{ready:false,reasons:[...extra,"dispatch_disabled","archive_verification_required"],status}})
  assert.deepEqual(f.calls,[["upt_my_portal_assignments",undefined],
   ["from","admin_artist_agreement_versions"],["from","administration_contract_signing_requests"]])
 }
})

test("preflight cannot read the signing ledger for an unconfirmed booking or version",async()=>{
 for(const versionOverride of [{booking_id:other},{id:uuid},{version_number:0},{version_number:1.5}]){
  const f=fixture({versionOverride})
  const res=await nativeOriginalViewData(f.db,identity,request("artist-signing-preflight",[
   {bookingId:uuid,agreementVersionId:other}]),"",{})
  assert.equal(res.status,503)
  assert.deepEqual(f.calls.slice(1),[["from","admin_artist_agreement_versions"]])
 }
})

test("an unconfirmed integration record does not hold up the separate ticketing event read",async()=>{
 const list=Promise.withResolvers()
 const f=fixture({list:()=>list.promise})
 const pending=nativeOriginalViewData(f.db,identity,request("external-services-view",[[{id:"weeztix"}]]),"",{})
 try{
  await new Promise(resolve=>setImmediate(resolve))
  assert.ok(f.calls.some(([key])=>key==="eventRange"))
 }finally{list.reject(Error("storage temporarily unavailable"))}
 const {value}=await (await pending).json()
 assert.deepEqual(value.lookup,{available:false,rows:[]})
 assert.deepEqual(value.events,{data:[{id:other,name:"Rave"}],error:null})
})

test("temporary malformed Administration assignments get a retryable result, not a crash or a grant",async()=>{
 const assignment={portal:"administration",role:"administrative_staff",approved:true,revoked_at:null}
 for(const [data,status] of [
  [null,503],[[null],503],[[{...assignment,approved:"yes"}],503],
  [[assignment,null],503],[[{...assignment,revoked_at:"2026-01-01"}],403],[[],403]
 ]){
  const calls=[]
  const db={
   rpc:async name=>{calls.push(name);return {data,error:null}},
   from:()=>assert.fail("no information read without a confirmed assignment"),
  }
  const res=await nativeOriginalViewData(db,identity,request("artist-signing-preflight",[
   {bookingId:uuid,agreementVersionId:other}]),"",{})
  assert.equal(res.status,status)
  assert.deepEqual(await res.json(),{error:"view_data_unavailable"})
  assert.deepEqual(calls,["upt_my_portal_assignments"])
 }
})

test("temporary integration permissions failure stays retryable without reading any connection settings",async()=>{
 for(const [which,record] of [
  ["upt_my_portal_assignments",{data:null,error:{message:"Private fixture detail"}}],
  ["upt_can_manage_integrations",{data:null,error:{message:"Private fixture detail"}}],
  ["upt_can_manage_integrations",{data:null,error:null}],
  ["upt_can_manage_integrations",{data:true}],
  ["upt_my_portal_assignments",{data:[{portal:"administration",role:"administrative_staff",approved:true,revoked_at:null}]}],
 ]){
  const calls=[]
  const f=fixture()
  const original=f.db.rpc
  f.db.rpc=(name,args)=>{
   calls.push(name)
   if(name===which){
    const q={retry(enabled){assert.equal(enabled,false);return q},
     abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
     then(resolve,reject){return Promise.resolve(record).then(resolve,reject)}}
    return q
   }
   return original(name,args)
  }
  const response=await nativeOriginalViewData(f.db,identity,request("external-services-view",[[{id:"weeztix"}]]),"",{})
  assert.equal(response.status,503)
  assert.equal(response.headers.get("cache-control"),"private, no-store")
  assert.deepEqual(await response.json(),{error:"view_data_unavailable"})
  assert.equal(calls.filter(name=>name===which).length,1)
  assert.ok(!calls.includes("upt_integration_credentials"))
  assert.ok(!f.calls.some(([name])=>name==="from"))
 }
})

test("leaving the integration view cancels both signed reads without inventing a completed result",async()=>{
 const ctrl=new AbortController(),signals=[],calls=[]
 const f=fixture()
 const rpc=f.db.rpc,from=f.db.from
 const suspend=signal=>{signals.push(signal);return new Promise(()=>{})}
 f.db.rpc=(name,args)=>{
  if(name!=="upt_integration_credentials")return rpc(name,args)
  calls.push("lookup")
  return {retry(enabled){assert.equal(enabled,false);return this},abortSignal:suspend}
 }
 f.db.from=table=>{
  if(table!=="events")return from(table)
  calls.push("events")
  const q={select:()=>q,order:()=>q,range:()=>q,
   retry(enabled){assert.equal(enabled,false);return q},abortSignal:suspend}
  return q
 }
 const req=new Request(request("external-services-view",[[{id:"weeztix"}]]),{signal:ctrl.signal})
 const pending=nativeOriginalViewData(f.db,identity,req,"",{})
 for(let n=0;n<40&&signals.length<2;n++)await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(calls,["lookup","events"])
 assert.equal(signals.length,2)
 ctrl.abort()
 const response=await pending
 assert.equal(response.status,503)
 assert.deepEqual(await response.json(),{error:"view_data_unavailable"})
 assert.ok(signals.every(signal=>signal.aborted))
 assert.deepEqual(calls,["lookup","events"])
})

for(const table of ['admin_artist_agreement_versions','administration_contract_signing_requests'])
 for(const stop of ['timeout','navigation'])test('signing preflight stops '+table+' on '+stop+' without publishing a late receipt',async t=>{
  const entered=Promise.withResolvers(),reply=Promise.withResolvers(),parent=new AbortController()
  let result
  const f=fixture({signingRead(name,signal,confirmed){
   if(name!==table)return confirmed
   entered.resolve(signal)
   return reply.promise.then(()=>confirmed)
  }})
  if(stop==='timeout')t.mock.timers.enable({apis:['setTimeout']})
  const pending=nativeOriginalViewData(f.db,identity,request('artist-signing-preflight',
   [{bookingId:uuid,agreementVersionId:other}],{},parent.signal),'',{})
  const observed=pending.then(value=>{result=value})
  try{
   const signal=await entered.promise
   if(stop==='timeout')t.mock.timers.tick(6_500)
   else parent.abort()
   await new Promise(resolve=>setImmediate(resolve))
   assert.equal(result?.status,503)
   assert.equal(result.headers.get('Cache-Control'),'private, no-store')
   assert.equal(signal.aborted,true)
  }finally{reply.resolve();await observed;t.mock.timers.reset()}
  assert.deepEqual(f.calls.filter(([verb])=>verb==='from').map(([,name])=>name),
   table==='admin_artist_agreement_versions'?[table]:['admin_artist_agreement_versions',table])
 })

test("preflight never claims missing approval or a missing signing request on an incomplete read",async()=>{
 const input=[{bookingId:uuid,agreementVersionId:other}]
 for(const options of [
  ...[undefined,false,42,"","2026-02-31T13:00:00Z"].map(approved_at=>({versionOverride:{approved_at}})),
  {signingRead:(table,signal,result)=>table==="admin_artist_agreement_versions"?{data:result.data}:result},
 ]){
  const f=fixture(options)
  const result=await nativeOriginalViewData(f.db,identity,request("artist-signing-preflight",input),"",{})
  assert.equal(result.status,503)
  assert.ok(!f.calls.some(row=>row[1]==="administration_contract_signing_requests"))
 }
 for(const receipt of [{error:null},{data:null},{data:false,error:null},{data:[],error:null}]){
  const f=fixture({signingRead:(table,signal,result)=>table==="administration_contract_signing_requests"?receipt:result})
  const result=await nativeOriginalViewData(f.db,identity,request("artist-signing-preflight",input),"",{})
  assert.equal(result.status,503)
  assert.deepEqual(await result.json(),{error:"view_data_unavailable"})
 }
})

test("partial or ambiguous integration summaries never claim a configured provider",async()=>{
 const row={provider:"sumup",updated_at:"2026-01-01"}
 for(const receipt of [
  {data:[row]},{error:null},{data:[row,row],error:null},
  {data:[{...row,updated_at:" "}],error:null},{data:Array(101).fill(row),error:null},
 ]){
  const f=fixture({list:async()=>receipt})
  const response=await nativeOriginalViewData(f.db,identity,request("external-services-view",[[{id:"weeztix"}]]),"",{})
  assert.equal(response.status,200)
  const {value}=await response.json()
  assert.deepEqual(value.lookup,{available:false,rows:[]})
  assert.deepEqual(value.events,{data:[{id:other,name:"Rave"}],error:null})
 }
})

test('artist preflight distinguishes draft, confirmed saved archive phase and incomplete local ledger without dispatch',async t=>{
 const network=t.mock.method(globalThis,'fetch',()=>assert.fail('preflight only uses the signed, local data adapters'))
 const input=[{bookingId:uuid,agreementVersionId:other}]
 const record={document_type:'artist',document_id:other,document_version:2,document_sha256:'a'.repeat(64),
  status:'draft',signed_pdf_path:null,envelope_id:null}
 const path='artist/'+other+'/v2/fixture-signed.pdf'
 for(const [patch,reasons] of [
  [{},['approval_missing','envelope_missing']],
  [{status:'sent',envelope_id:'confirmation-2'},['approval_missing','not_draft']],
  [{status:'completed',envelope_id:'confirmation-2',signed_pdf_path:path},['approval_missing','not_draft']],
  [{status:'cancelled',envelope_id:'confirmation-2'},['approval_missing','not_draft']],
  [{status:'rejected',envelope_id:'confirmation-2'},['approval_missing','not_draft']],
  [{status:'completed',signed_pdf_path:path},null],
  [{status:'sent',envelope_id:'confirmation-2',signed_pdf_path:path},null],
  [{status:'draft',signed_pdf_path:path},null],
  [{document_type:'event'},null],[{document_id:uuid},null],[{document_version:3},null],
  [{document_sha256:'missing'},null],[{status:'processing'},null],
  [{envelope_id:'draft 2'},null],
 ]){
  const entry={...record,...patch}
  const f=fixture({signingRow:entry})
  const response=await nativeOriginalViewData(f.db,identity,request('artist-signing-preflight',input),'',{})
  assert.equal(response.status,reasons?200:503,JSON.stringify(patch))
  const result=await response.json()
  assert.deepEqual(result,reasons?{value:{ready:false,reasons:[...reasons,'dispatch_disabled','archive_verification_required'],
   status:entry.status}}:{error:'view_data_unavailable'})
  assert.deepEqual(f.calls,[['upt_my_portal_assignments',undefined],
   ['from','admin_artist_agreement_versions'],['from','administration_contract_signing_requests']])
 }
 assert.equal(network.mock.callCount(),0)
})

test('incomplete optional view filters never select unseen ticketing rows or show stale provider detail',async t=>{
 const network=t.mock.method(globalThis,'fetch',()=>assert.fail('workspace filters must remain local'))
 const viewRequest=value=>request('external-services-view',[value])
 for(const query of [undefined,null,{},'weeztix',[null,'weeztix',{}, {id:'unknown'}, {id:'sumup'}]]){
  const f=fixture()
  const response=await nativeOriginalViewData(f.db,identity,viewRequest(query),'',{})
  assert.equal(response.status,200)
  const {value}=await response.json()
  assert.deepEqual(value.events,null)
  assert.deepEqual(value.lookup,{available:true,rows:[{provider:'sumup'}]})
  assert.ok(!f.calls.some(([kind])=>kind==='eventRange'))
 }
 for(const input of [null,[],{bookingId:uuid},{agreementVersionId:other},{bookingId:uuid,agreementVersionId:[]}]){
  const f=fixture()
  const response=await nativeOriginalViewData(f.db,identity,request('artist-signing-preflight',[input]),'',{})
  assert.equal(response.status,400)
  assert.deepEqual(await response.json(),{error:'view_data_unavailable'})
  assert.deepEqual(f.calls,[['upt_my_portal_assignments',undefined]])
 }
 const f=fixture()
 const empty=await nativeOriginalViewData(f.db,identity,request('external-services',[null]),'',{})
 const implicit=await nativeOriginalViewData(f.db,identity,request('external-services',[]),'',{})
 assert.equal(empty.status,200)
 assert.deepEqual(await empty.json(),await implicit.json())
 for(const body of [null,[],{id:'portal-preference'},{id:'portal-preference',args:{}}]){
  const req=new Request(origin+'/api/migration/view-data',{method:'POST',
   headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)})
  const f=fixture()
  const response=await nativeOriginalViewData(f.db,identity,req,'',{})
  assert.equal(response.status,400)
  assert.deepEqual(await response.json(),{error:'view_data_unavailable'})
  assert.deepEqual(f.calls,[])
 }
 assert.equal(network.mock.callCount(),0)
})

test('Worker readiness stays in the corresponding administration workspace when only non-secret setup details are present',async t=>{
 const network=t.mock.method(globalThis,'fetch',async()=>assert.fail('Readiness display must not contact a provider'))
 const env={
  DOCUMENSO_BASE_URL:'https://contracts.example.invalid',
  WEEZTIX_SCANNING_ENABLED:'true',WEEZTIX_ACTIVE_EVENT_ID:other,
  BILLIT_SANDBOX_PARTY_ID:'fictional billing workspace',
  SUMUP_MERCHANT_CODE:'fictional merchant',PONTO_CLIENT_ID:'fictional application',
 }
 for(const [workspace,expected] of [
  ['contracts',[['documenso','needs_configuration']]],
  ['invoices',[['peppol','provider_required']]],
  ['ticketing',[['weeztix','manual_available'],['eventix','manual_available']]],
  ['banking',[['banking','manual_available'],['sumup','manual_available'],['eventpay','provider_required']]],
  ['sales',[['sumup','manual_available'],['eventpay','provider_required']]],
  ['documents',[['cloudmersive','needs_configuration']]],
 ]){
  const f=fixture()
  const res=await nativeOriginalViewData(f.db,identity,request('external-services',[workspace]),'',env)
  assert.equal(res.status,200)
  const {value}=await res.json()
  assert.deepEqual(value.map(({id,state})=>[id,state]),expected)
  const serialized=JSON.stringify(value)
  for(const maybePrivate of Object.values(env).filter(value=>value!=='true'))assert.ok(!serialized.includes(maybePrivate))
  assert.deepEqual(f.calls.map(([name])=>name),['upt_my_portal_assignments'])
 }
 assert.equal(network.mock.callCount(),0)
})
