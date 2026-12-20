import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import app from "../src/api/worker.ts"
import {scannerReady,scannerOrigin,validScanRequest,tokenResponse,scanWeeztix} from "../src/api/weeztix-scan.ts"
import {sealOAuthToken} from "../src/api/provider-oauth.ts"
import {isEntranceWorkplace,validWeeztixBarcode,scanCopy,scanNotice} from "../src/shared/weeztix-scan.ts"
import {MAIN_ORIGIN,MAIN_QA_DATABASE,PRODUCTION_ORIGIN,PRODUCTION_DATABASE} from "../src/api/runtime-scope.ts"
import {languages} from "../src/shared/i18n.ts"
const origin="https://modern-candidate.invalid"
const uid="11111111-1111-4111-8111-111111111111"
const post="22222222-2222-4222-8222-222222222222"
const barcode="WEEZTIX_123456"
const key=Buffer.alloc(32,42).toString("base64")
const env={UPT_MIGRATION_ALLOW_WRITES:"true",UPT_MIGRATION_SCANNING_ENABLED:"true",UPT_SCANNER_ORIGIN:origin,
 UPT_INTEGRATION_ENCRYPTION_KEY:key}
const input={eventId:uid,workplaceId:post,barcode}
const src=path=>readFileSync(new URL("../src/"+path,import.meta.url),"utf8")
test("scanner authorization and URL scope default to off, exact HTTPS only",()=>{
 assert.equal(scannerReady({},origin+"/api/v1/tickets/weeztix/scan"),false)
 assert.equal(scannerReady({...env,UPT_MIGRATION_SCANNING_ENABLED:"false"},origin+"/x"),false)
 assert.equal(scannerReady(env,origin+"/x"),true)
 assert.equal(scannerOrigin(env,"https://attacker.invalid/x"),null)
 assert.equal(scannerOrigin({...env,UPT_SCANNER_ORIGIN:"http://modern-candidate.invalid"},origin+"/x"),null)
 assert.equal(scannerOrigin({...env,UPT_SCANNER_ORIGIN:origin+"/redirect"},origin+"/x"),null)
})
test("writable standalone Main may omit the scanner-specific origin",()=>{
 const main={UPT_MIGRATION_RUNTIME_TARGET:"main-standalone",SUPABASE_URL:MAIN_QA_DATABASE,
  UPT_MIGRATION_NATIVE_AUTH_ENABLED:"true",UPT_MIGRATION_SCANNING_ENABLED:"true",
  UPT_INTEGRATION_ENCRYPTION_KEY:key}
 const url=MAIN_ORIGIN+"/api/weeztix/scan"
 assert.equal(scannerOrigin(main,url),MAIN_ORIGIN)
 assert.equal(scannerReady(main,url),true)
 assert.equal(scannerReady({...main,UPT_MIGRATION_SCANNING_ENABLED:"false"},url),false)
 assert.equal(scannerReady({...main,UPT_INTEGRATION_ENCRYPTION_KEY:undefined},url),false)
 assert.equal(scannerOrigin(main,PRODUCTION_ORIGIN+"/api/weeztix/scan"),null)
 for(const overrides of [
  {SUPABASE_URL:PRODUCTION_DATABASE},{UPT_MIGRATION_NATIVE_AUTH_ENABLED:"false"},
  {MAIN_AUTH_RUNTIME:{}},{UPT_SCANNER_ORIGIN:""},{UPT_SCANNER_ORIGIN:MAIN_ORIGIN+"/path"},
  {UPT_SCANNER_ORIGIN:PRODUCTION_ORIGIN}
 ])assert.equal(scannerOrigin({...main,...overrides},url),null)
 const production={...main,UPT_MIGRATION_RUNTIME_TARGET:"production-standalone",SUPABASE_URL:PRODUCTION_DATABASE}
 assert.equal(scannerOrigin(production,PRODUCTION_ORIGIN+"/api/weeztix/scan"),null)
})
test("strict QR/entrance scope does not mistake arbitrary QR or payment posts for tickets",()=>{
 for(const name of ["Inkom","Ticket scan","Entrance / Guestlist","Ticketcontrole","contrôle des billets"]){
  assert.equal(isEntranceWorkplace(name),true,name)
 }
 for(const name of ["Bar","Merch","Tokens","Backstage","Guestlist","Ticket scan / Bar","Inkom + Merch"]){
  assert.equal(isEntranceWorkplace(name),false,name)
 }
 assert.equal(validWeeztixBarcode(barcode),true)
 for(const bad of ["https://x.example/path","ABC 123","wrong/qr","not","x".repeat(161),"\u0000xx",""]){
  assert.equal(validWeeztixBarcode(bad),false,JSON.stringify(bad))
 }
 assert.equal(validScanRequest(input),true)
 for(const bad of [{...input,eventId:"wrong"},{...input,workplaceId:"wrong"},
  {...input,barcode:"https://phish.invalid"},{...input,extra:"unsafe"}]){
  assert.equal(validScanRequest(bad),false)
 }
})
test("all four locale translations admit ONLY confirmed provider response",()=>{
 for(const language of languages){
  const copy=scanCopy[language]
  for(const label of ["accepted","rejected","denied","unknown","note","inactive","manual","cameraError"]){
   assert.ok(copy[label].length>5,language+":"+label)
  }
  assert.equal(scanNotice({ok:true,code:"admitted"},language),copy.accepted)
  assert.notEqual(scanNotice({ok:false,code:"provider_unavailable"},language),copy.accepted)
 }
})
test("invalid bearer, disabled scanner and unauthorized origin cannot contact database",async()=>{
 const path="/api/v1/tickets/weeztix/scan"
 const noAuth=await app.request(origin+path,{method:"POST",body:JSON.stringify(input)},env)
 assert.equal(noAuth.status,401)
 assert.equal((await noAuth.json()).ok,false)
 const off=await app.request(origin+path,{method:"POST",headers:{
  Authorization:"Bearer "+"x".repeat(36),"Content-Type":"application/json",Origin:origin
 },body:JSON.stringify(input)}, {...env,UPT_MIGRATION_SCANNING_ENABLED:"false"})
 assert.equal(off.status,503)
 assert.equal((await off.json()).code,"scanner_disabled")
 const wrongOrigin=await app.request(origin+path,{method:"POST",headers:{
  Authorization:"Bearer "+"x".repeat(36),"Content-Type":"application/json",Origin:"https://attacker.invalid"
 },body:JSON.stringify(input)},env)
 assert.equal(wrongOrigin.status,403)
 assert.equal((await wrongOrigin.json()).code,"forbidden")
})
test("Weeztix token parser checks raw provider tokens and expiry bounds",()=>{
 const item={token_type:"Bearer",access_token:"a".repeat(24),refresh_token:"r".repeat(25),expires_in:3600}
 const valid=tokenResponse(item,1700000000000)
 assert.equal(valid?.WEEZTIX_TOKEN_EXPIRES_AT,String(1700000000+3600-30))
 assert.equal(tokenResponse({...item,token_type:"Basic"}),null)
 assert.equal(tokenResponse({...item,expires_in:0}),null)
 assert.equal(tokenResponse({...item,refresh_token:"invalid\n"}),null)
})
test("scoped AES credentials + vendor 204 admit; provider reject/404/429 fail closed",async()=>{
 const ciphertext=await sealOAuthToken("weeztix",{
  WEEZTIX_ACTIVE_EVENT_ID:uid,WEEZTIX_SCANNING_ENABLED:"true",
  WEEZTIX_ACCESS_TOKEN:"t".repeat(35)
 },key)
 let reads=0
 const db={rpc:async(name)=>{
  assert.equal(name,"upt_weeztix_scan_secrets")
  reads++
  return {data:{configured:true,ciphertext},error:null}
 }}
 const original=globalThis.fetch
 const statuses=[[204,200,"admitted",true],[400,409,"provider_rejected",false],
  [403,403,"provider_denied",false],[404,404,"ticket_not_found",false],
  [401,503,"provider_auth_expired",false],[429,503,"provider_busy",false],
  [502,503,"provider_unavailable",false]]
 try{
  for(const [vendorStatus,status,code,ok] of statuses){
   globalThis.fetch=async(url,init)=>{
    assert.equal(url,"https://api.weeztix.com/order/scanbarcode/"+barcode)
    assert.equal(init.method,"POST")
    assert.equal(init.headers.Authorization,"Bearer "+"t".repeat(35))
    return new Response(vendorStatus===204?null:"blocked",{status:vendorStatus})
   }
   const outcome=await scanWeeztix(db,env,input)
   assert.deepEqual(outcome,{status,body:{ok,code}})
  }
  assert.equal(reads,statuses.length)
 }finally{globalThis.fetch=original}
})
test("missing, wrong event and denied scoped secret cannot reach vendor",async()=>{
 const orig=globalThis.fetch
 let fetched=0;globalThis.fetch=async()=>{fetched++;throw Error("must-not-call")}
 try{
  const denied=await scanWeeztix({rpc:async()=>({data:null,error:{code:"42501"}})},env,input)
  assert.equal(denied.status,403)
  const missing=await scanWeeztix({rpc:async()=>({data:{configured:false},error:null})},env,input)
  assert.equal(missing.body.code,"not_configured")
  const wrong=await sealOAuthToken("weeztix",{
   WEEZTIX_ACTIVE_EVENT_ID:post,WEEZTIX_SCANNING_ENABLED:"true",
   WEEZTIX_ACCESS_TOKEN:"t".repeat(35)
  },key)
  const event=await scanWeeztix({rpc:async()=>({data:{configured:true,ciphertext:wrong},error:null})},env,input)
  assert.equal(event.body.code,"not_configured")
  assert.equal(fetched,0)
 }finally{globalThis.fetch=orig}
})
test("refresh lease deduplicates rotation and never exposes provider token, even with a stalled release",async t=>{
 const soon=String(Math.floor(Date.now()/1000)+500)
 const ciphertext=await sealOAuthToken("weeztix",{
  WEEZTIX_ACTIVE_EVENT_ID:uid,WEEZTIX_SCANNING_ENABLED:"true",
  WEEZTIX_ACCESS_TOKEN:"expired_old_token_1234",WEEZTIX_REFRESH_TOKEN:"refresh_token_123456",
  WEEZTIX_CLIENT_ID:"client",WEEZTIX_CLIENT_SECRET:"secret_1234567890",
  WEEZTIX_TOKEN_EXPIRES_AT:soon
 },key)
 let claims=0,commits=0,releases=0,providerRequests=0
 const releaseStarted=Promise.withResolvers(),pendingRelease=Promise.withResolvers()
 const db={rpc:async(name,params)=>{
  if(name==="upt_weeztix_scan_secrets")return {data:{configured:true,ciphertext},error:null}
  if(name==="upt_weeztix_claim_refresh"){claims++;return {data:"33333333-3333-4333-8333-333333333333",error:null}}
  if(name==="upt_weeztix_commit_refresh"){commits++;assert.equal(params.p_previous_ciphertext,ciphertext);return {data:true,error:null}}
  if(name==="upt_weeztix_release_refresh"){releases++;releaseStarted.resolve();return pendingRelease.promise}
  throw Error("unexpected_rpc "+name)
 }}
 const original=globalThis.fetch
 try{
  globalThis.fetch=async(url,init)=>{
   if(url==="https://auth.weeztix.com/tokens"){
    providerRequests++
    assert.equal(init.method,"POST")
    return Response.json({token_type:"Bearer",access_token:"new_token_abcdefghijkl",
      refresh_token:"new_refresh_abcdefgh",expires_in:3600})
   }
   assert.equal(url,"https://api.weeztix.com/order/scanbarcode/"+barcode)
   assert.equal(init.headers.Authorization,"Bearer new_token_abcdefghijkl")
   return new Response(null,{status:204})
  }
  t.mock.timers.enable({apis:["setTimeout"]})
  const answer=scanWeeztix(db,env,input)
  await releaseStarted.promise
  t.mock.timers.tick(1250)
  assert.deepEqual(await answer,{status:200,body:{ok:true,code:"admitted"}})
  assert.deepEqual([claims,commits,releases,providerRequests],[1,1,1,1])
 }finally{pendingRelease.resolve({data:true,error:null});t.mock.timers.reset();globalThis.fetch=original}
})
test("candidate scanner is scoped to one operational tab and local-only QR decoding",()=>{
 const scanner=src("components/weeztix-scanner.tsx"),ops=src("screens/operations.tsx")
 assert.ok(ops.includes("isEntranceWorkplace(p.name)"))
 assert.ok(ops.includes("<WeeztixScanner key={p.id} eventId={p.event_id} workplaceId={p.id}/>"))
 assert.ok(scanner.includes('script.src="/vendor/jsqr-1.4.0.js"'))
 assert.ok(scanner.includes("navigator.mediaDevices.getUserMedia"))
 assert.ok(scanner.includes("getTracks().forEach(track=>track.stop())"))
 assert.ok(scanner.includes("CANDIDATE_TICKET_SCANNING_ENABLED"))
 assert.ok(scanner.includes("previous.current.time<10000"))
 assert.ok(!scanner.includes("localStorage"))
 assert.ok(!scanner.includes("setInterval"))
 const route=src("api/worker.ts")
 assert.ok(route.includes('app.post("/api/v1/tickets/weeztix/scan"'))
 assert.ok(route.includes("Origin"))
 assert.match(route,/withRequestDeadline\(3500,signal=>scopedActor\(c,signal\),c\.req\.raw\.signal\)/)
 const server=src("api/weeztix-scan.ts")
 assert.ok(server.includes('rpc("upt_weeztix_scan_secrets"'))
 assert.ok(server.includes('rpc("upt_weeztix_claim_refresh"'))
 assert.ok(server.includes('rpc("upt_weeztix_commit_refresh"'))
 assert.ok(server.includes('rpc("upt_weeztix_release_refresh"'))
 assert.ok(server.includes('response.status===204'))
 assert.ok(!server.includes("service_role"))
})

test('native managed scanner refuses an unreadable declared expiry, not a legacy manual connection',async t=>{
 const config={WEEZTIX_ACTIVE_EVENT_ID:uid,WEEZTIX_SCANNING_ENABLED:"true",WEEZTIX_ACCESS_TOKEN:"fixture-access-token",
  WEEZTIX_TOKEN_EXPIRES_AT:"unknown"}
 const ciphertext=await sealOAuthToken("weeztix",config,key)
 const calls=[]
 const db={rpc:async name=>{calls.push(name);return {data:{configured:true,ciphertext},error:null}}}
 t.mock.method(globalThis,"fetch",async()=>new Response(null,{status:204}))
 assert.deepEqual(await scanWeeztix(db,env,input),{status:503,body:{ok:false,code:"provider_auth_expired"}})
 assert.deepEqual(calls,["upt_weeztix_scan_secrets"])
 assert.equal(fetch.mock.callCount(),0)
})

test('native managed scanner never submits a scan using a replacement with an unreadable expiry',async t=>{
 const now=Math.floor(Date.now()/1000)
 const base={WEEZTIX_ACTIVE_EVENT_ID:uid,WEEZTIX_SCANNING_ENABLED:"true",WEEZTIX_ACCESS_TOKEN:"fixture-access-token",
  WEEZTIX_REFRESH_TOKEN:"fixture-refresh-token",WEEZTIX_CLIENT_ID:"fixture-client",WEEZTIX_CLIENT_SECRET:"fixture-client-secret"}
 const initial=await sealOAuthToken("weeztix",{...base,WEEZTIX_TOKEN_EXPIRES_AT:String(now+500)},key)
 const expired=await sealOAuthToken("weeztix",{...base,WEEZTIX_TOKEN_EXPIRES_AT:"invalid-expiry"},key)
 let reads=0
 const calls=[]
 const db={rpc:async name=>{
  calls.push(name)
  if(name==="upt_weeztix_scan_secrets")return {data:{configured:true,ciphertext:++reads===1?initial:expired},error:null}
  if(name==="upt_weeztix_claim_refresh")return {data:"33333333-3333-4333-8333-333333333333",error:null}
  if(name==="upt_weeztix_commit_refresh")return {data:false,error:null}
  if(name==="upt_weeztix_release_refresh")return {data:true,error:null}
  assert.fail("unexpected fixture RPC")
 }}
 const provider=[]
 t.mock.method(globalThis,"fetch",async url=>{
  provider.push(url)
  if(provider.length>1)return new Response(null,{status:204})
  return Response.json({token_type:"Bearer",access_token:"fixture-next-access",refresh_token:"fixture-next-renewal",expires_in:3600})
 })
 assert.deepEqual(await scanWeeztix(db,env,input),{status:503,body:{ok:false,code:"provider_auth_refreshing"}})
 assert.deepEqual(calls,["upt_weeztix_scan_secrets","upt_weeztix_claim_refresh","upt_weeztix_commit_refresh","upt_weeztix_scan_secrets","upt_weeztix_release_refresh"])
 assert.deepEqual(provider,["https://auth.weeztix.com/tokens"])
})

test("native managed scanner checks replacement expiry at the time it is read back",async t=>{
 let clock=1780000000000
 t.mock.method(Date,"now",()=>clock)
 const base={WEEZTIX_ACTIVE_EVENT_ID:uid,WEEZTIX_SCANNING_ENABLED:"true",WEEZTIX_ACCESS_TOKEN:"fixture-access-token",
  WEEZTIX_REFRESH_TOKEN:"fixture-refresh-token",WEEZTIX_CLIENT_ID:"fixture-client",WEEZTIX_CLIENT_SECRET:"fixture-client-secret"}
 const initial=await sealOAuthToken("weeztix",{...base,WEEZTIX_TOKEN_EXPIRES_AT:"1780000300"},key)
 const replacement=await sealOAuthToken("weeztix",{...base,WEEZTIX_TOKEN_EXPIRES_AT:"1780000062"},key)
 let reads=0,releases=0
 const db={rpc:async name=>{
  if(name==="upt_weeztix_scan_secrets")return {data:{configured:true,ciphertext:++reads===1?initial:replacement},error:null}
  if(name==="upt_weeztix_claim_refresh")return {data:"33333333-3333-4333-8333-333333333333",error:null}
  if(name==="upt_weeztix_commit_refresh")return {data:false,error:null}
  if(name==="upt_weeztix_release_refresh"){releases++;return {data:true,error:null}}
  assert.fail("unexpected fixture RPC")
 }}
 const provider=[]
 t.mock.method(globalThis,"fetch",async url=>{
  provider.push(url)
  if(provider.length>1)return new Response(null,{status:204})
  clock+=4000
  return Response.json({token_type:"Bearer",access_token:"fixture-next-access",refresh_token:"fixture-next-renewal",expires_in:3600})
 })
 assert.deepEqual(await scanWeeztix(db,env,input),{status:503,body:{ok:false,code:"provider_auth_refreshing"}})
 assert.deepEqual(provider,["https://auth.weeztix.com/tokens"])
 assert.deepEqual([reads,releases],[2,1])
})

test("Worker entrance uses the confirmed absence status even when cancelling the unused provider body stalls",async t=>{
 const ciphertext=await sealOAuthToken("weeztix",{
  WEEZTIX_ACTIVE_EVENT_ID:uid,WEEZTIX_SCANNING_ENABLED:"true",WEEZTIX_ACCESS_TOKEN:"t".repeat(35)
 },key)
 const db={rpc:async()=>({data:{configured:true,ciphertext},error:null})}
 const settled=Promise.withResolvers()
 let cancelled=0
 const mock=t.mock.method(globalThis,"fetch",async()=>new Response(new ReadableStream({
  cancel(){cancelled++;return settled.promise},
 }),{status:404}))
 try{
  const outcome=await scanWeeztix(db,env,input)
  assert.deepEqual(outcome,{status:404,body:{ok:false,code:"ticket_not_found"}})
  assert.equal(cancelled,1)
  assert.equal(mock.mock.callCount(),1)
 }finally{settled.resolve()}
})

test("Worker entrance abandons a stalled provider response on operator cancellation without resubmitting",async t=>{
 const ciphertext=await sealOAuthToken("weeztix",{
  WEEZTIX_ACTIVE_EVENT_ID:uid,WEEZTIX_SCANNING_ENABLED:"true",WEEZTIX_ACCESS_TOKEN:"t".repeat(35)
 },key)
 const db={rpc:async()=>({data:{configured:true,ciphertext},error:null})}
 const controller=new AbortController(),started=Promise.withResolvers(),late=Promise.withResolvers()
 const mock=t.mock.method(globalThis,"fetch",async(_url,{signal})=>{started.resolve(signal);return late.promise})
 try{
  const answer=scanWeeztix(db,env,input,controller.signal)
  const transport=await started.promise
  controller.abort()
  assert.deepEqual(await answer,{status:503,body:{ok:false,code:"provider_unavailable"}})
  assert.equal(transport.aborted,true)
  late.resolve(new Response(null,{status:204}))
  assert.equal(mock.mock.callCount(),1)
 }finally{late.resolve(new Response(null,{status:204}))}
})

test("leaving the entrance screen before refresh is secured cannot start provider work",async t=>{
 const config={WEEZTIX_ACTIVE_EVENT_ID:uid,WEEZTIX_SCANNING_ENABLED:"true",
  WEEZTIX_ACCESS_TOKEN:"fixture-access-token",WEEZTIX_REFRESH_TOKEN:"fixture-refresh-token",
  WEEZTIX_CLIENT_ID:"fixture-client",WEEZTIX_CLIENT_SECRET:"fixture-client-secret",
  WEEZTIX_TOKEN_EXPIRES_AT:String(Math.floor(Date.now()/1000)+500)}
 const ciphertext=await sealOAuthToken("weeztix",config,key)
 const waiting=Promise.withResolvers(),reply=Promise.withResolvers(),parent=new AbortController(),calls=[]
 const lease="33333333-3333-4333-8333-333333333333"
 const db={rpc(name){
  calls.push(name)
  if(name==="upt_weeztix_scan_secrets")return Promise.resolve({data:{configured:true,ciphertext},error:null})
  if(name==="upt_weeztix_release_refresh")return Promise.resolve({data:true,error:null})
  assert.equal(name,"upt_weeztix_claim_refresh")
  return {
   then(ok,fail){waiting.resolve(undefined);return reply.promise.then(ok,fail)},
   retry(enabled){assert.equal(enabled,false);return this},
   abortSignal(signal){waiting.resolve(signal);return reply.promise},
  }
 }}
 const vendor=t.mock.method(globalThis,"fetch",async()=>new Response(null,{status:503}))
 let returned=false
 const answer=scanWeeztix(db,env,input,parent.signal).then(result=>{returned=true;return result})
 const signal=await waiting.promise
 parent.abort()
 await new Promise(setImmediate)
 const returnedBeforeLateReply=returned
 reply.resolve({data:lease,error:null})
 assert.deepEqual(await answer,{status:503,body:{ok:false,code:"provider_unavailable"}})
 assert.equal(returnedBeforeLateReply,true)
 assert.equal(signal?.aborted,true)
 assert.equal(vendor.mock.callCount(),0)
 assert.deepEqual(calls,["upt_weeztix_scan_secrets","upt_weeztix_claim_refresh"])
})

test("an already-started token rotation finishes once after closing scan without using the ticket",async t=>{
 const cwd=Math.floor(Date.now()/1000)
 const base={WEEZTIX_ACTIVE_EVENT_ID:uid,WEEZTIX_SCANNING_ENABLED:"true",
  WEEZTIX_ACCESS_TOKEN:"fixture-access-token",WEEZTIX_REFRESH_TOKEN:"fixture-refresh-token",
  WEEZTIX_CLIENT_ID:"fixture-client",WEEZTIX_CLIENT_SECRET:"fixture-client-secret",
  WEEZTIX_TOKEN_EXPIRES_AT:String(cwd+500)}
 const ciphertext=await sealOAuthToken("weeztix",base,key),lease="33333333-3333-4333-8333-333333333333"
 const parent=new AbortController(),started=Promise.withResolvers(),reply=Promise.withResolvers(),calls=[]
 const db={async rpc(name,args){
  calls.push(name)
  if(name==="upt_weeztix_scan_secrets")return {data:{configured:true,ciphertext},error:null}
  if(name==="upt_weeztix_claim_refresh")return {data:lease,error:null}
  assert.equal(args.p_claim_id,lease)
  assert.equal(args.p_event_id,uid)
  assert.equal(args.p_workplace_id,post)
  if(name==="upt_weeztix_commit_refresh"){
   assert.equal(args.p_previous_ciphertext,ciphertext)
   assert.notEqual(args.p_new_ciphertext,ciphertext)
  }else assert.equal(name,"upt_weeztix_release_refresh")
  return {data:true,error:null}
 }}
 const vendor=t.mock.method(globalThis,"fetch",async url=>{
  assert.equal(url,"https://auth.weeztix.com/tokens")
  started.resolve()
  return reply.promise
 })
 const result=scanWeeztix(db,env,input,parent.signal)
 try{
  await started.promise
  parent.abort()
  reply.resolve(Response.json({token_type:"Bearer",access_token:"fixture-next-access",refresh_token:"fixture-next-refresh",expires_in:3600}))
  assert.deepEqual(await result,{status:503,body:{ok:false,code:"provider_unavailable"}})
  assert.equal(vendor.mock.callCount(),1)
  assert.deepEqual(calls,["upt_weeztix_scan_secrets","upt_weeztix_claim_refresh","upt_weeztix_commit_refresh","upt_weeztix_release_refresh"])
 }finally{reply.resolve(new Response(null,{status:503}));await result}
})

test("expired entrance credentials, busy rotation and unconfirmed provider renewal are distinct",async t=>{
 const now=Math.floor(Date.now()/1000),lease="33333333-3333-4333-8333-333333333333"
 const base={WEEZTIX_ACTIVE_EVENT_ID:uid,WEEZTIX_SCANNING_ENABLED:"true",
  WEEZTIX_ACCESS_TOKEN:"fixture-access-token",WEEZTIX_CLIENT_ID:"fixture-client",
  WEEZTIX_CLIENT_SECRET:"fixture-client-secret",WEEZTIX_TOKEN_EXPIRES_AT:String(now-5)}
 for(const [mode,code,expected] of [
  ["missing","provider_auth_expired",[]],["busy","provider_auth_refreshing",["upt_weeztix_claim_refresh"]],
  ["renewal-failed","provider_auth_expired",["upt_weeztix_claim_refresh","upt_weeztix_release_refresh"]],
 ]){
  const ciphertext=await sealOAuthToken("weeztix",mode==="missing"?base:{...base,WEEZTIX_REFRESH_TOKEN:"fixture-refresh-token"},key),calls=[]
  const db={async rpc(name){
   calls.push(name)
   if(name==="upt_weeztix_scan_secrets")return {data:{configured:true,ciphertext},error:null}
   if(name==="upt_weeztix_claim_refresh")return {data:mode==="busy"?null:lease,error:null}
   assert.equal(name,"upt_weeztix_release_refresh")
   return {data:true,error:null}
  }}
  const vendor=t.mock.method(globalThis,"fetch",async url=>{
   assert.equal(url,"https://auth.weeztix.com/tokens")
   return new Response(null,{status:503})
  })
  try{
   assert.deepEqual(await scanWeeztix(db,env,input),{status:503,body:{ok:false,code}})
   assert.deepEqual(calls,["upt_weeztix_scan_secrets",...expected])
   assert.equal(vendor.mock.callCount(),+(mode==="renewal-failed"))
  }finally{vendor.mock.restore()}
 }
})

test('entrance does not admit after the provider returns a generic success page or an accepted-but-pending scan',async t=>{
 const ciphertext=await sealOAuthToken('weeztix',{
  WEEZTIX_ACTIVE_EVENT_ID:uid,WEEZTIX_SCANNING_ENABLED:'true',WEEZTIX_ACCESS_TOKEN:'fixture-access-token',
  WEEZTIX_TOKEN_EXPIRES_AT:String(Math.floor(Date.now()/1000)+7200),
 },key)
 const scopes=[]
 const db={rpc:async(name,scope)=>{
  assert.equal(name,'upt_weeztix_scan_secrets')
  scopes.push(scope)
  return {data:{configured:true,ciphertext},error:null}
 }}
 const transport=t.mock.method(globalThis,'fetch',async(url,settings)=>{
  assert.equal(url,'https://api.weeztix.com/order/scanbarcode/'+barcode)
  assert.equal(settings.method,'POST')
  assert.equal(settings.cache,'no-store')
  return new Response('fixture provider page',{status})
 })
 let status=200
 for(const result of [200,201,202]){
  status=result
  assert.deepEqual(await scanWeeztix(db,env,input),{status:503,body:{ok:false,code:'provider_unavailable'}})
 }
 assert.equal(transport.mock.callCount(),3)
 assert.deepEqual(scopes,Array.from({length:3},()=>({p_event_id:uid,p_workplace_id:post})))
})

test('normal ticket flow continues on the still-current credential when account renewal gives an unreadable reply',async t=>{
 const lease='33333333-3333-4333-8333-333333333333'
 const now=Math.floor(Date.now()/1000)
 const base={
  WEEZTIX_ACTIVE_EVENT_ID:uid,WEEZTIX_SCANNING_ENABLED:'true',WEEZTIX_ACCESS_TOKEN:'fixture-current-access',
  WEEZTIX_REFRESH_TOKEN:'fixture-refresh-token',WEEZTIX_CLIENT_ID:'fixture-client',
  WEEZTIX_CLIENT_SECRET:'fixture-client-secret',
 }
 const properGrant={token_type:'Bearer',access_token:'fixture-replacement-access',refresh_token:'fixture-next-refresh',expires_in:3600}
 const cases=[
  ['empty renewal response',()=>new Response(null,{status:204})],
  ['truncated JSON reply',()=>new Response('{"token_type":"Bearer"',{headers:{'Content-Type':'application/json'}})],
  ['body exceeding the upstream byte limit',()=>Response.json({...properGrant,irrelevant:' '.repeat(16_001)})],
  ['provider HTTP failure',()=>new Response(null,{status:502})],
 ]
 let renewal
 const requests=[]
 t.mock.method(globalThis,'fetch',async(url,settings)=>{
  requests.push(url)
  if(url==='https://auth.weeztix.com/tokens')return renewal()
  assert.equal(url,'https://api.weeztix.com/order/scanbarcode/'+barcode)
  assert.equal(settings.headers.Authorization,'Bearer fixture-current-access')
  return new Response(null,{status:404})
 })
 for(const [caption,createResponse] of cases){
  renewal=createResponse
  for(const [offset,expected] of [[600,{status:404,body:{ok:false,code:'ticket_not_found'}}],[-1,{status:503,body:{ok:false,code:'provider_auth_expired'}}]]){
   const ciphertext=await sealOAuthToken('weeztix',{...base,WEEZTIX_TOKEN_EXPIRES_AT:String(now+offset)},key)
   const calls=[]
   const db={rpc:async(name,args)=>{
    calls.push(name)
    assert.equal(args.p_event_id,uid)
    assert.equal(args.p_workplace_id,post)
    if(name==='upt_weeztix_scan_secrets')return {data:{configured:true,ciphertext},error:null}
    if(name==='upt_weeztix_claim_refresh')return {data:lease,error:null}
    assert.equal(name,'upt_weeztix_release_refresh')
    assert.equal(args.p_claim_id,lease)
    return {data:true,error:null}
   }}
   requests.length=0
   assert.deepEqual(await scanWeeztix(db,env,input),expected,caption)
   assert.deepEqual(calls,['upt_weeztix_scan_secrets','upt_weeztix_claim_refresh','upt_weeztix_release_refresh'])
   assert.deepEqual(requests,['https://auth.weeztix.com/tokens',
    ...(offset>0?['https://api.weeztix.com/order/scanbarcode/'+barcode]:[])],caption)
  }
 }
})
