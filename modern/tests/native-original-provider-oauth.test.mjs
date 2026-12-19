import test from "node:test"
import assert from "node:assert/strict"
import {nativeOriginalProviderOAuth,nativeOriginalWeeztixOAuth}
 from "../src/api/native-original-provider-oauth.ts"
import {report} from "../scripts/legacy-route-audit.mjs"
import app from "../src/api/worker.ts"
import {sealOAuthToken,openOAuthToken} from "../src/api/provider-oauth.ts"

const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const user="11111111-1111-4111-8111-111111111111"
const event="22222222-2222-4222-8222-222222222222"
const key=btoa("a".repeat(32))
const env={
 UPT_INTEGRATION_ENCRYPTION_KEY:key,
 UPT_MIGRATION_OAUTH_ENABLED:"true",
 UPT_PROVIDER_OAUTH_ORIGIN:origin,
 UPT_WEEZTIX_OAUTH_ORIGIN:origin,
 UPT_SUMUP_OAUTH_CLIENT_ID:"sumup-app",
 UPT_SUMUP_OAUTH_CLIENT_SECRET:"sumup-secret-123456789",
 UPT_BILLIT_OAUTH_CLIENT_ID:"billit-app",
 UPT_BILLIT_OAUTH_CLIENT_SECRET:"billit-secret-123456789"
}
const req=(path,cookie)=>new Request(origin+path,{headers:cookie?{Cookie:cookie}:{}})
function fixture({permission=true,vault=null,session=null,saveReply={data:{configured:true},error:null},selection={data:{id:event},error:null}}={}){
 const calls=[]
 const db={
  rpc:async(name,args)=>{
   calls.push({name,args})
   if(name==="upt_current_session_context")return {data:session?[session]:[],error:null}
   if(name==="upt_can_manage_integrations")return {data:permission,error:null}
   if(name==="upt_integration_credentials"&&args.p_action==="read")
    return {data:vault||{configured:false},error:null}
   if(name==="upt_integration_credentials"&&args.p_action==="save")
    return saveReply
   throw Error("unexpected "+name)
  },
  from:()=>({select:()=>({eq:()=>({abortSignal:signal=>({maybeSingle:async()=>{
   assert.ok(signal instanceof AbortSignal)
   if(selection instanceof Error)throw selection
   return selection
  }})})})})
 }
 return {db,calls}
}
test("all four original OAuth GET routes are explicitly native rather than proxied",()=>{
 for(const path of ["integrations/oauth/[^/]+/start",
  "integrations/oauth/[^/]+/callback","integrations/weeztix/start",
  "integrations/weeztix/callback"]){
  assert.ok(report.pending.every(p=>!p.includes(path)),path)
 }
 assert.equal(report.allOriginalPairsAccountedFor,true)
 assert.equal(report.fullCutoverAllowed,false)
})
test("source OAuth consent requires Administration business integration permission",async()=>{
 for(const kind of ["sumup","peppol"]){
  const f=fixture({permission:false})
  const res=await nativeOriginalProviderOAuth(f.db,user,req(
   "/api/administration/integrations/oauth/"+kind+"/start"
  ),env,kind,"start")
  assert.equal(res.status,403)
  assert.deepEqual(f.calls.map(x=>x.name),["upt_can_manage_integrations"])
 }
 const f=fixture()
 const unsupported=await nativeOriginalProviderOAuth(f.db,user,req(
  "/api/administration/integrations/oauth/wrong/start"),env,"wrong","start")
 assert.equal(unsupported.status,404)
 assert.equal(f.calls.length,0)
})
test("two external provider OAuth starts bind signed user, exact callback and secure state",async()=>{
 for(const kind of ["sumup","peppol"]){
  const f=fixture()
  const res=await nativeOriginalProviderOAuth(f.db,user,req(
   "/api/administration/integrations/oauth/"+kind+"/start"),env,kind,"start")
  assert.equal(res.status,303)
  const url=new URL(res.headers.get("location"))
  assert.equal(url.searchParams.get("redirect_uri"),origin+
   "/api/administration/integrations/oauth/"+kind+"/callback")
  const state=url.searchParams.get("state")
  assert.match(state,/^[0-9a-f]{64}$/)
  const cookie=res.headers.get("set-cookie")
  assert.ok(cookie.includes("upt_provider_oauth_"+kind+"_state="+state+":"+user))
  assert.match(cookie,/HttpOnly; Secure; SameSite=Lax; Max-Age=600/)
  assert.equal(f.calls.length,1)
  const expired=await nativeOriginalProviderOAuth(f.db,user,req(
   "/api/administration/integrations/oauth/"+kind+"/callback?state="+state+"&code=valid-code",
   "upt_provider_oauth_"+kind+"_state="+"f".repeat(64)+":"+user
  ),env,kind,"callback")
  assert.equal(expired.status,303)
  assert.match(expired.headers.get("location"),new RegExp(kind+"_oauth=expired"))
  assert.match(expired.headers.get("set-cookie"),/Max-Age=0/)
  assert.ok(!f.calls.some(x=>x.args?.p_action==="save"))
 }
})
test("callback rejects mismatched authenticated user without fetching OAuth token",async()=>{
 const f=fixture()
 const provider="sumup",s="a".repeat(64)
 const response=await nativeOriginalProviderOAuth(f.db,user,req(
  "/api/administration/integrations/oauth/sumup/callback?state="+s+"&code=valid-code",
  "upt_provider_oauth_sumup_state="+s+":"+"3".repeat(36)
 ),env,provider,"callback")
 assert.equal(response.status,303)
 assert.match(response.headers.get("location"),/sumup_oauth=expired/)
 assert.equal(f.calls.length,1)
})
test("Weeztix start denies unknown event, unconfigured app and forged callback context",async()=>{
 const base={...env,UPT_WEEZTIX_OAUTH_CLIENT_ID:"weeztix-app",
  UPT_WEEZTIX_OAUTH_CLIENT_SECRET:"weeztix-secret-long"}
 const f=fixture()
 const invalid=await nativeOriginalWeeztixOAuth(f.db,user,req(
  "/api/administration/integrations/weeztix/start?eventId=bad"),base,"start")
 assert.equal(invalid.status,422)
 const callback=await nativeOriginalWeeztixOAuth(f.db,user,req(
  "/api/administration/integrations/weeztix/callback?state="+("a".repeat(64)),
  "upt_weeztix_oauth_state="+("a".repeat(64))+":"+user+":fake-event"
 ),base,"callback")
 assert.equal(callback.status,303)
 assert.match(callback.headers.get("location"),/weeztix_oauth=expired/)
 assert.ok(!f.calls.some(x=>x.args?.p_action==="save"))
 const start=await nativeOriginalWeeztixOAuth(f.db,user,req(
  "/api/administration/integrations/weeztix/start?eventId="+event),base,"start")
 assert.equal(start.status,303)
 assert.equal(new URL(start.headers.get("location")).searchParams.get("redirect_uri"),
  origin+"/api/administration/integrations/weeztix/callback")
 assert.match(start.headers.get("set-cookie"),/HttpOnly; Secure; SameSite=Lax/)
})
test("integration ciphertext uses original provider-bound AES-GCM storage format",async()=>{
 const cipher=await sealOAuthToken("weeztix",{
  WEEZTIX_ACCESS_TOKEN:"example-valid-token-123",WEEZTIX_SCANNING_ENABLED:"true",
  WEEZTIX_ACTIVE_EVENT_ID:event,WEEZTIX_CLIENT_ID:"client-id-123",
  WEEZTIX_CLIENT_SECRET:"client-secret-123"
 },key)
 const unpacked=await openOAuthToken("weeztix",cipher,key)
 assert.equal(unpacked.WEEZTIX_ACTIVE_EVENT_ID,event)
 await assert.rejects(openOAuthToken("sumup",cipher,key))
})
test("QA gates block all original provider OAuth starts and callbacks before legacy, SQL or provider I/O",async()=>{
 let legacyCalls=0
 const qa={
  SUPABASE_URL:"https://npbjrtiolqperdgljnhi.supabase.co",
  SUPABASE_ANON_KEY:"sb_publishable_fixture",
  UPT_MIGRATION_ALLOW_WRITES:"false",UPT_MIGRATION_OAUTH_ENABLED:"false",
  MAIN_AUTH:{fetch:async()=>{legacyCalls++;throw Error("no legacy call")}}
 }
 for(const path of [
  "/api/administration/integrations/oauth/sumup/start",
  "/api/administration/integrations/oauth/sumup/callback",
  "/api/administration/integrations/oauth/peppol/start",
  "/api/administration/integrations/oauth/peppol/callback",
  "/api/administration/integrations/weeztix/start",
  "/api/administration/integrations/weeztix/callback"
 ]){
  const result=await app.request(origin+path,{},qa)
  assert.equal(result.status,503,path)
  assert.deepEqual(await result.json(),{error:"migration_writes_disabled"})
 }
 assert.equal(legacyCalls,0)
})

for(const provider of ["weeztix","sumup","peppol"])test("OAuth cancellation preserves the verified originating workspace: "+provider, async()=>{
 const isTicket=provider==="weeztix"
 const base="/api/administration/integrations/"+(isTicket?"weeztix":"oauth/"+provider)
 const envForTest={...env,UPT_WEEZTIX_OAUTH_CLIENT_ID:"weeztix-app",UPT_WEEZTIX_OAUTH_CLIENT_SECRET:"weeztix-secret-long"}
 const execute=(f,request,phase)=>isTicket?nativeOriginalWeeztixOAuth(f.db,user,request,envForTest,phase):
  nativeOriginalProviderOAuth(f.db,user,request,envForTest,provider,phase)
 const session={id:user,role:"admin",effective_role:"admin",approved:true,account_blocked:false,is_owner:false}
 const destinations={weeztix:"ticketing",sumup:"banking",peppol:"invoices"}
 for(const mode of ["admin","office","staff-marker","foreign-suffix","callback-only"]){
  const f=fixture({session:mode==="staff-marker"?{...session,role:"staff",effective_role:"staff"}:session})
  const query=new URLSearchParams(isTicket?{eventId:event}:{})
  if(["admin","staff-marker","foreign-suffix"].includes(mode))query.set("workspace","admin")
  const start=await execute(f,req(base+"/start?"+query),"start")
  assert.equal(start.status,303)
  const consent=new URL(start.headers.get("location"))
  assert.equal(consent.searchParams.has("workspace"),false)
  const state=consent.searchParams.get("state")
  let cookie=start.headers.get("set-cookie").split(";")[0]
  assert.equal(cookie.endsWith(":admin"),["admin","foreign-suffix"].includes(mode))
  if(mode==="foreign-suffix")cookie=cookie.replace(user,event)
  const returned=await execute(f,req(base+"/callback?state="+state+"&error=access_denied&workspace=admin&returnTo=https://example.invalid",cookie),"callback")
  const target=new URL(returned.headers.get("location"))
  assert.equal(target.origin,origin)
  assert.equal(target.pathname,(mode==="admin"?"/admin/management/":"/portals/administration/modules/")+destinations[provider])
  assert.equal(target.searchParams.get(provider+"_oauth"),mode==="foreign-suffix"?"expired":"denied")
  assert.match(returned.headers.get("set-cookie"),/Max-Age=0/)
  assert.ok(!f.calls.some(row=>row.args?.p_action==="save"))
 }
})

test("Worker-compatible token exchange rejects redirects instead of forwarding authorization codes",async t=>{
 let requests=0
 t.mock.method(globalThis,"fetch",async(url,options)=>{
  requests++
  assert.match(new URL(url).pathname,/token/i)
  assert.equal(options.redirect,"manual")
  return new Response(null,{status:307,headers:{Location:"https://example.invalid"}})
 })
 const s="a".repeat(64)
 const admin={id:user,role:"admin",effective_role:"admin",approved:true,account_blocked:false,is_owner:false}
 for(const provider of ["weeztix","sumup","peppol"]){
  const f=fixture({session:admin})
  const isTicket=provider==="weeztix",base="/api/administration/integrations/"+(isTicket?"weeztix":"oauth/"+provider)
  const cookie=(isTicket?"upt_weeztix_oauth_state":"upt_provider_oauth_"+provider+"_state")+"="+s+":"+user+(isTicket?":"+event:"")+":admin"
  const callback=req(base+"/callback?state="+s+"&code=only-test-code",cookie)
  const envForTest={...env,UPT_WEEZTIX_OAUTH_CLIENT_ID:"weeztix-app",UPT_WEEZTIX_OAUTH_CLIENT_SECRET:"weeztix-secret-long"}
  const r=await (isTicket?nativeOriginalWeeztixOAuth(f.db,user,callback,envForTest,"callback"):
   nativeOriginalProviderOAuth(f.db,user,callback,envForTest,provider,"callback"))
  assert.equal(r.status,303)
  assert.equal(new URL(r.headers.get("location")).searchParams.get(provider+"_oauth"),"failed")
  assert.ok(!f.calls.some(row=>row.args?.p_action==="save"))
 }
 assert.equal(requests,3)
})

test("unavailable Weeztix event data interrupts start and does not report a finished connection",async()=>{
 const base={...env,UPT_WEEZTIX_OAUTH_CLIENT_ID:"weeztix-app",UPT_WEEZTIX_OAUTH_CLIENT_SECRET:"weeztix-secret-long"}
 for(const selection of [{data:{},error:null},{data:{id:user},error:null},Error('synthetic read interruption')]){
  const f=fixture({selection}),state="b".repeat(64)
  const start=await nativeOriginalWeeztixOAuth(f.db,user,req(
   "/api/administration/integrations/weeztix/start?eventId="+event),base,"start")
  assert.equal(start.status,503)
  assert.deepEqual(await start.json(),{error:"events_unavailable"})
  assert.equal(start.headers.get("location"),null)
  const end=await nativeOriginalWeeztixOAuth(f.db,user,req(
   "/api/administration/integrations/weeztix/callback?state="+state+"&code=fixture-code",
   "upt_weeztix_oauth_state="+state+":"+user+":"+event
  ),base,"callback")
  assert.equal(end.status,303)
  assert.match(end.headers.get("location"),/weeztix_oauth=failed$/)
  assert.equal(f.calls.some(x=>x.args?.p_action==="save"),false)
 }
})

test("a signed provider return keeps its workspace if configuration disappears and does not exchange a code",async(t)=>{
 const providerFetch=t.mock.method(globalThis,"fetch",async()=>assert.fail("no provider request with unavailable configuration"))
 const actor={id:user,approved:true,account_blocked:false,role:"admin",effective_role:"admin"}
 const s="b".repeat(64)
 for(const provider of ["sumup","peppol"])for(const admin of [false,true])for(const missing of ["UPT_PROVIDER_OAUTH_ORIGIN","UPT_INTEGRATION_ENCRYPTION_KEY"]){
  const f=fixture({session:actor})
  const scope="/api/administration/integrations/oauth/"+provider
  const result=await nativeOriginalProviderOAuth(f.db,user,req(
   scope+"/callback?state="+s+"&code=fixture-code",
   "upt_provider_oauth_"+provider+"_state="+s+":"+user+(admin?":admin":"")
  ),{...env,[missing]:undefined},provider,"callback")
  assert.equal(result.status,303)
  const target=new URL(result.headers.get("location"))
  assert.ok(target.pathname.startsWith(admin?"/admin/":"/portals/administration/"),target.pathname)
  assert.deepEqual([...target.searchParams],[[provider+"_oauth","failed"]],
   "redirect only includes the outcome, never the authorization code or state")
  assert.equal(target.origin,origin)
  assert.match(result.headers.get("set-cookie"),/Max-Age=0/)
  assert.equal(f.calls.filter(call=>call.args?.p_action==="save").length,0)
 }
 assert.equal(providerFetch.mock.callCount(),0)
})

test("confirmed original OAuth replies save one encrypted connection in the originating portal",async t=>{
 const actor={id:user,approved:true,account_blocked:false,role:"admin",effective_role:"admin"}
 const tokens={access_token:"fixture-access-value",refresh_token:"fixture-refresh-value",expires_in:3600,token_type:"Bearer"}
 const client=t.mock.method(globalThis,"fetch",async()=>Response.json(tokens))
 for(const [provider,portal,endpoint,field] of [
  ["sumup","/admin/management/banking","https://api.sumup.com/token","SUMUP_OAUTH_ACCESS_TOKEN"],
  ["peppol","/portals/administration/modules/invoices","https://api.sandbox.billit.be/OAuth2/token","BILLIT_OAUTH_ACCESS_TOKEN"],
 ]){
  const f=fixture({session:actor}),s="b".repeat(64),isAdmin=provider==="sumup"
  const scope="/api/administration/integrations/oauth/"+provider
  const result=await nativeOriginalProviderOAuth(f.db,user,req(
   scope+"/callback?state="+s+"&code=fixture-code",
   "upt_provider_oauth_"+provider+"_state="+s+":"+user+(isAdmin?":admin":"")
  ),env,provider,"callback")
  assert.equal(result.status,303)
  const target=new URL(result.headers.get("location"))
  assert.equal(target.pathname,portal)
  assert.deepEqual([...target.searchParams],[[provider+"_oauth","authorized"]],
   "redirect only includes the outcome, never the authorization code or state")
  assert.equal(target.origin,origin)
  assert.match(result.headers.get("set-cookie"),/Max-Age=0/)
  const writes=f.calls.filter(call=>call.args?.p_action==="save")
  assert.equal(writes.length,1)
  assert.equal(writes[0].args.p_provider,provider)
  const ciphertext=writes[0].args.p_ciphertext
  assert.ok(!ciphertext.includes(tokens.access_token))
  assert.equal((await openOAuthToken(provider,ciphertext,key))[field],tokens.access_token)
  assert.equal(client.mock.calls.at(-1).arguments[0],endpoint)
 }
 assert.equal(client.mock.callCount(),2)
})

test("temporary provider authorization and workspace failures stop without leaving Admin or consuming the OAuth callback",async t=>{
 let upstream=0
 t.mock.method(globalThis,"fetch",async()=>{upstream++;throw new Error("No live provider in this fixture")})
 const timer=globalThis.setTimeout
 t.mock.method(globalThis,"setTimeout",(fn,ms,...args)=>timer(fn,[4_500,5_000].includes(ms)?25:ms,...args))
 const s="8".repeat(64)
 const admin={id:user,role:"admin",effective_role:"admin",approved:true,account_blocked:false,is_owner:false}
 for(const provider of ["weeztix","sumup","peppol"]){
  const ticket=provider==="weeztix"
  const scope="/api/administration/integrations/"+(ticket?"weeztix":"oauth/"+provider)
  const configuration={...env,UPT_WEEZTIX_OAUTH_CLIENT_ID:"weeztix-app",UPT_WEEZTIX_OAUTH_CLIENT_SECRET:"weeztix-secret-long"}
  const execute=(db,request,phase)=>ticket?nativeOriginalWeeztixOAuth(db,user,request,configuration,phase):
   nativeOriginalProviderOAuth(db,user,request,configuration,provider,phase)
  for(const [operation,phase,error] of [
   ["upt_can_manage_integrations","start","forbidden"],
   ["upt_current_session_context","start","workspace_unavailable"],
   ["upt_current_session_context","callback","workspace_unavailable"],
   ...(ticket?[["upt_integration_credentials","start","connection_unavailable"]]:[]),
  ]){
   let signal,calls=0
   const f=fixture({session:admin})
   const rpc=f.db.rpc
   f.db.rpc=(name,args)=>{
    if(name!==operation)return rpc(name,args)
    calls++
    const query={
     retry(value){assert.equal(value,false);return query},
     abortSignal(selected){signal=selected;return new Promise(()=>{})},
    }
    return query
   }
   const cookie="upt_"+(ticket?"weeztix_oauth_state":"provider_oauth_"+provider+"_state")+"="+s+":"+user+(ticket?":"+event:"")+":admin"
   const request=phase==="callback"?req(scope+"/callback?state="+s+"&code=fixture-code",cookie):
    req(scope+"/start?workspace=admin&eventId="+event)
   const response=await execute(f.db,request,phase)
   assert.equal(response.status,503)
   assert.equal(response.headers.get("location"),null)
   assert.equal(response.headers.get("set-cookie"),null)
   assert.equal(response.headers.get("cache-control"),"no-store")
   assert.deepEqual(await response.json(),{error})
   assert.equal(calls,1)
   assert.ok(signal?.aborted)
   assert.ok(!f.calls.some(row=>row.args?.p_action==="save"))
  }
 }
 assert.equal(upstream,0)
})

test("leaving a provider callback aborts its pending exchange and does not save credentials",async t=>{
 for(const provider of ["weeztix","sumup","peppol"]){
  const ticket=provider==="weeztix"
  const scope="/api/administration/integrations/"+(ticket?"weeztix":"oauth/"+provider)
  const configuration={...env,UPT_WEEZTIX_OAUTH_CLIENT_ID:"weeztix-app",UPT_WEEZTIX_OAUTH_CLIENT_SECRET:"weeztix-secret-long"}
  const s="9".repeat(64),controller=new AbortController()
  const cookie="upt_"+(ticket?"weeztix_oauth_state":"provider_oauth_"+provider+"_state")+"="+s+":"+user+(ticket?":"+event:"")
  const request=new Request(origin+scope+"/callback?state="+s+"&code=fixture-code",{headers:{Cookie:cookie},signal:controller.signal})
  const f=fixture()
  let calls=0,transportSignal
  const mock=t.mock.method(globalThis,"fetch",async(_url,options)=>{
   calls++
   transportSignal=options.signal
   controller.abort()
   return new Promise(()=>{})
  })
  try{
   const response=await (ticket?nativeOriginalWeeztixOAuth(f.db,user,request,configuration,"callback"):
    nativeOriginalProviderOAuth(f.db,user,request,configuration,provider,"callback"))
   assert.equal(response.status,303)
   assert.match(response.headers.get("location"),new RegExp(provider+"_oauth=failed"))
   assert.ok(transportSignal?.aborted)
   assert.equal(calls,1)
   assert.ok(!f.calls.some(row=>row.args?.p_action==="save"))
  }finally{mock.mock.restore()}
 }
})

const verifiedAdminWorkspace={id:user,role:"admin",effective_role:"admin",
 approved:true,account_blocked:false,is_owner:false}
for(const provider of ["weeztix","sumup","peppol"])for(const phase of ["start","callback"])
 for(const [label,receipt] of [
  ["missing",[]],["ambiguous",[verifiedAdminWorkspace,verifiedAdminWorkspace]],
  ["different identity",[{...verifiedAdminWorkspace,id:event}]],
  ["incomplete approval",[{...verifiedAdminWorkspace,approved:null}]],
  ["invalid effective role",[{...verifiedAdminWorkspace,effective_role:17}]],
 ])test(provider+" "+phase+" preserves Admin workspace when the signed context is "+label,async t=>{
  let outbound=0
  t.mock.method(globalThis,"fetch",async()=>{outbound++;throw Error("Live providers not used")})
  const ticket=provider==="weeztix"
  const scope="/api/administration/integrations/"+(ticket?"weeztix":"oauth/"+provider)
  const configuration={...env,UPT_WEEZTIX_OAUTH_CLIENT_ID:"weeztix-app",UPT_WEEZTIX_OAUTH_CLIENT_SECRET:"weeztix-secret-long"}
  const s="8".repeat(64)
  const cookie="upt_"+(ticket?"weeztix_oauth_state":"provider_oauth_"+provider+"_state")+"="+s+":"+user+(ticket?":"+event:"")+":admin"
  const request=phase==="callback"?req(scope+"/callback?state="+s+"&error=access_denied",cookie):
   req(scope+"/start?workspace=admin&eventId="+event)
  const f=fixture()
  const upstream=f.db.rpc
  let contextReads=0
  f.db.rpc=(name,args)=>{
   if(name!=="upt_current_session_context")return upstream(name,args)
   contextReads++
   return Promise.resolve({data:receipt,error:null})
  }
  const response=ticket?await nativeOriginalWeeztixOAuth(f.db,user,request,configuration,phase):
   await nativeOriginalProviderOAuth(f.db,user,request,configuration,provider,phase)
  assert.equal(response.status,503)
  assert.equal(response.headers.get("location"),null)
  assert.equal(response.headers.get("set-cookie"),null)
  assert.equal(response.headers.get("cache-control"),"no-store")
  assert.equal(response.headers.get("referrer-policy"),"no-referrer")
  assert.deepEqual(await response.json(),{error:"workspace_unavailable"})
  assert.equal(contextReads,1)
  assert.equal(outbound,0)
  assert.ok(!f.calls.some(row=>row.args?.p_action==="save"))
 })

test('Weeztix consent uses its saved registration and only reports a connection after confirmed storage',async t=>{
 const eventPath="/api/administration/integrations/weeztix"
 const registration={WEEZTIX_CLIENT_ID:"weeztix-fixture-registration",WEEZTIX_CLIENT_SECRET:"fixture-not-a-provider-credential"}
 const ciphertext=await sealOAuthToken("weeztix",{
  ...registration,WEEZTIX_ACTIVE_EVENT_ID:event,WEEZTIX_SCANNING_ENABLED:"false",WEEZTIX_ACCESS_TOKEN:"",
 },key)
 const vault={configured:true,ciphertext}
 const grants={id:user,role:"admin",effective_role:"admin",approved:true,account_blocked:false,is_owner:false}
 let eventReads=0
 const providerReply={
  token_type:"Bearer",access_token:"fixture-only-access",refresh_token:"fixture-only-refresh",expires_in:3600,
 }
 let exchanges=0
 t.mock.method(globalThis,"fetch",async(url,settings)=>{
  exchanges++
  assert.equal(url,"https://auth.weeztix.com/tokens")
  assert.equal(settings.method,"POST")
  assert.equal(settings.redirect,"manual")
  assert.equal(settings.cache,"no-store")
  assert.ok(settings.signal instanceof AbortSignal)
  assert.deepEqual(JSON.parse(settings.body),{
   grant_type:"authorization_code",code:"fixture-only-code",
   client_id:registration.WEEZTIX_CLIENT_ID,client_secret:registration.WEEZTIX_CLIENT_SECRET,
   redirect_uri:origin+eventPath+"/callback",
  })
  return Response.json(providerReply)
 })
 for(const [workspace,confirmed] of [["admin",true],["office",true],["office",false]]){
  const f=fixture({vault,session:grants,saveReply:{data:{configured:confirmed},error:null}})
  const read=f.db.from
  f.db.from=table=>{
   assert.equal(table,"events")
   const select=read().select
   return {select:column=>{
    assert.equal(column,"id")
    const eq=select().eq
    return {eq:(key,id)=>{
     assert.equal(key,"id")
     assert.equal(id,event)
     eventReads++
     return eq()
    }}
   }}
  }
  const start=await nativeOriginalWeeztixOAuth(f.db,user,req(eventPath+"/start?eventId="+event+
   (workspace==="admin"?"&workspace=admin":"")),env,"start")
  assert.equal(start.status,303)
  const consent=new URL(start.headers.get("location"))
  assert.equal(consent.searchParams.get("client_id"),registration.WEEZTIX_CLIENT_ID)
  assert.equal(consent.searchParams.get("redirect_uri"),origin+eventPath+"/callback")
  const cookie=start.headers.get("set-cookie").split(";")[0]
  const state=consent.searchParams.get("state")
  const returned=await nativeOriginalWeeztixOAuth(f.db,user,req(
   eventPath+"/callback?state="+state+"&code=fixture-only-code",cookie),env,"callback")
  assert.equal(returned.status,303)
  const target=new URL(returned.headers.get("location"))
  assert.equal(target.origin,origin)
  assert.equal(target.pathname,workspace==="admin"?"/admin/management/ticketing":"/portals/administration/modules/ticketing")
  assert.equal(target.searchParams.get("weeztix_oauth"),confirmed?"connected":"failed")
  assert.match(returned.headers.get("set-cookie"),/Max-Age=0/)
  const writes=f.calls.filter(row=>row.args?.p_action==="save")
  assert.equal(writes.length,1)
  assert.equal(writes[0].args.p_provider,"weeztix")
  const stored=await openOAuthToken("weeztix",writes[0].args.p_ciphertext,key)
  assert.deepEqual({...stored,WEEZTIX_TOKEN_EXPIRES_AT:"<timestamp>"},{
   ...registration,WEEZTIX_ACTIVE_EVENT_ID:event,WEEZTIX_SCANNING_ENABLED:"true",
   WEEZTIX_ACCESS_TOKEN:providerReply.access_token,WEEZTIX_REFRESH_TOKEN:providerReply.refresh_token,
   WEEZTIX_TOKEN_EXPIRES_AT:"<timestamp>",
  })
  assert.ok(Number(stored.WEEZTIX_TOKEN_EXPIRES_AT)>Math.floor(Date.now()/1000))
 }
 assert.equal(exchanges,3)
 assert.equal(eventReads,6)
 const bad={configured:true,ciphertext:await sealOAuthToken("weeztix",{unrelated:"irrelevant"},key)}
 const invalid=fixture({vault:bad})
 const rejected=await nativeOriginalWeeztixOAuth(invalid.db,user,req(eventPath+"/start?eventId="+event),env,"start")
 assert.equal(rejected.status,503)
 assert.equal(rejected.headers.get("location"),null)
 assert.equal(exchanges,3)
})

test("Weeztix callback with unsupported origin stops before reading configuration or exchanging a code",async()=>{
 const f=fixture()
 const result=await nativeOriginalWeeztixOAuth(f.db,user,req(
  "/api/administration/integrations/weeztix/callback?code=fixture-only-code",
 ),{...env,UPT_WEEZTIX_OAUTH_ORIGIN:"https://fixture.invalid"},"callback")
 assert.equal(result.status,303)
 assert.equal(new URL(result.headers.get("location")).searchParams.get("weeztix_oauth"),"failed")
 assert.deepEqual(f.calls.map(row=>row.name),["upt_can_manage_integrations"])
})
