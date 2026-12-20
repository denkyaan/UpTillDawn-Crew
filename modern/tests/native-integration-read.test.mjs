import test from "node:test"
import assert from "node:assert/strict"
import app from "../src/api/worker.ts"
import {nativeIntegrationsSummary} from "../src/api/native-integration-read.ts"
import {sealIntegrationSecrets} from "../../lib/administration/integration-crypto.ts"
const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const qa="https://npbjrtiolqperdgljnhi.supabase.co"
const master=btoa("z".repeat(32))
const weeztix={
 WEEZTIX_CLIENT_ID:"client-12345",WEEZTIX_CLIENT_SECRET:"secret-12345",
 WEEZTIX_ACCESS_TOKEN:"",
 WEEZTIX_ACTIVE_EVENT_ID:"11111111-1111-4111-8111-111111111111",
 WEEZTIX_SCANNING_ENABLED:"false"
}
const summary=[{provider:"weeztix",updated_at:"2026-11-22T14:00:00Z",
 updated_by:"11111111-1111-4111-8111-111111111111"}]
const audit=[{provider:"weeztix",action:"connected",actor_name:"Admin",
 occurred_at:"2026-11-22T14:00:00Z"}]
function fixture({allowed=true,permissionError=null,listed=summary,audited=audit,
 weeztixRow={configured:false},resultError=null}={}){
 const calls=[]
 const db={rpc:async (name,args)=>{
  calls.push([name,args])
  if(name==="upt_can_manage_integrations")return {data:allowed,error:permissionError}
  if(name==="upt_integration_audit_recent")return {data:audited,error:resultError}
  if(name==="upt_integration_credentials"){
   if(args.p_action==="list")return {data:listed,error:resultError}
   if(args.p_action==="read"&&args.p_provider==="weeztix")return {data:weeztixRow,error:resultError}
  }
  throw Error("Unexpected integrations RPC: "+name)
 }}
 return {db,calls}
}
const read=(db,env={},route="/api/administration/integrations")=>
 nativeIntegrationsSummary(db,new Request(origin+route),env)
test("native integration settings GET returns exactly the original redacted summaries and audit",async()=>{
 const f=fixture()
 const r=await read(f.db)
 assert.equal(r.status,200)
 assert.deepEqual(await r.json(),{
  integrations:summary,audit,weeztixOauthReady:false,
  weeztixOauthCallbackUrl:null,secureStoreAvailable:false
 })
 assert.equal(r.headers.get("cache-control"),"no-store")
 assert.deepEqual(f.calls.map(x=>x[0]),[
  "upt_can_manage_integrations",
  "upt_integration_credentials","upt_integration_audit_recent","upt_integration_credentials"
 ])
})
test("unapproved integration managers cannot list encrypted config or historical audit",async()=>{
 const f=fixture({allowed:false})
 const r=await read(f.db)
 assert.equal(r.status,403)
 assert.deepEqual(await r.json(),{error:"forbidden"})
 assert.deepEqual(f.calls.map(x=>x[0]),["upt_can_manage_integrations"])
 const broken=fixture({permissionError:{code:"offline"}})
 assert.equal((await read(broken.db)).status,503)
 assert.equal(broken.calls.length,1)
})
test("stored Weeztix OAuth readiness is decrypted inside Worker, not leaked to browser",async()=>{
 const encrypted=await sealIntegrationSecrets("weeztix",weeztix,master)
 const f=fixture({weeztixRow:{configured:true,ciphertext:encrypted}})
 const env={UPT_INTEGRATION_ENCRYPTION_KEY:master}
 const r=await read(f.db,env)
 assert.equal(r.status,200)
 const out=await r.json()
 assert.equal(out.weeztixOauthReady,true)
 assert.equal(out.secureStoreAvailable,true)
 assert.ok(!JSON.stringify(out).includes(encrypted))
 assert.ok(!JSON.stringify(out).includes("secret-12345"))
 assert.ok(!JSON.stringify(out).includes(master))
})
test("missing master key or malformed encrypted Weeztix settings are never reported as ready",async()=>{
 const encrypted=await sealIntegrationSecrets("weeztix",weeztix,master)
 const f=fixture({weeztixRow:{configured:true,ciphertext:encrypted}})
 const r=await read(f.db)
 assert.equal(r.status,503)
 assert.deepEqual(await r.json(),{error:"integration_storage_unavailable"})
 const malformed=fixture({weeztixRow:{configured:true,ciphertext:"v1:invalid"}})
 assert.equal((await read(malformed.db,{UPT_INTEGRATION_ENCRYPTION_KEY:master})).status,503)
})
test("invalid or oversized integration metadata returns failure, never partial credentials",async()=>{
 for(const args of [
  {listed:[{provider:"unknown",updated_at:"now"}]},
  {audited:[{provider:"weeztix",action:"credential_read",actor_name:"Admin",occurred_at:"now"}]},
  {resultError:{code:"offline"}},
  {weeztixRow:{configured:"private"}}
 ]){
  const f=fixture(args)
  const r=await read(f.db)
  assert.equal(r.status,503)
  assert.deepEqual(await r.json(),{error:"integration_storage_unavailable"})
 }
})
test("Weeztix OAuth link is hidden on read-only QA until explicit matching HTTPS configuration",async()=>{
 const f=fixture()
 const bad=await read(f.db,{
  UPT_MIGRATION_OAUTH_ENABLED:"true",UPT_WEEZTIX_OAUTH_ORIGIN:"https://attacker.invalid/"
 })
 assert.equal((await bad.json()).weeztixOauthCallbackUrl,null)
 const off=await read(f.db,{
  UPT_MIGRATION_OAUTH_ENABLED:"false",UPT_WEEZTIX_OAUTH_ORIGIN:origin+"/"
 })
 assert.equal((await off.json()).weeztixOauthCallbackUrl,null)
 const configured=await read(f.db,{
  UPT_MIGRATION_OAUTH_ENABLED:"true",UPT_WEEZTIX_OAUTH_ORIGIN:origin+"/"
 })
 assert.equal((await configured.json()).weeztixOauthCallbackUrl,
  origin+"/api/administration/integrations/weeztix/callback")
})
test("original GET runs natively but POST/DELETE remain blocked on QA before any Next proxy",async()=>{
 let fallback=0
 const env={SUPABASE_URL:qa,SUPABASE_ANON_KEY:"sb_publishable_fixture",
  UPT_MIGRATION_ALLOW_WRITES:"false",
  MAIN_AUTH:{fetch:async()=>{fallback++;return Response.json({unexpected:true})}}}
 const get=await app.request(origin+"/api/administration/integrations",{},env)
 assert.equal(get.status,401)
 assert.deepEqual(await get.json(),{error:"forbidden"})
 for(const method of ["POST","DELETE"]){
  const r=await app.request(origin+"/api/administration/integrations",{
   method,headers:{"Content-Type":"application/json",Origin:origin},
   body:JSON.stringify({provider:"weeztix"})
  },env)
  assert.equal(r.status,503)
  assert.deepEqual(await r.json(),{error:"migration_writes_disabled"})
 }
 assert.equal(fallback,0)
})

test("signed Main integration settings use the Worker's own read configuration",async t=>{
 const runtime="https://uptilldawn-main.uptilldawn.workers.dev"
 const id="11111111-1111-4111-8111-111111111111"
 const expires_at=Math.floor(Date.now()/1000)+3600
 const encode=value=>Buffer.from(JSON.stringify(value)).toString("base64url")
 const token=encode({alg:"HS256",typ:"JWT"})+"."+encode({sub:id,exp:expires_at})+".fixture"
 const session={access_token:token,refresh_token:"fixture-refresh",expires_at,user:{id,app_metadata:{},user_metadata:{}}}
 const cookie="sb-npbjrtiolqperdgljnhi-auth-token=base64-"+encode(session)
 const encrypted=await sealIntegrationSecrets("weeztix",weeztix,master)
 const currentFetch=globalThis.fetch
 t.after(()=>{globalThis.fetch=currentFetch})
 const calls=[]
 globalThis.fetch=async (input,init)=>{
  const request=new Request(input,init)
  const url=new URL(request.url)
  assert.equal(url.origin,qa,"No real provider, fallback or database calls")
  assert.equal(request.headers.get("authorization"),"Bearer "+token)
  assert.equal(request.method,"POST")
  const operation=url.pathname.split("/").at(-1)
  calls.push(operation)
  if(operation==="upt_current_session_context")return Response.json([{id,role:"admin",approved:true,account_blocked:false,is_owner:false}])
  if(operation==="upt_can_manage_integrations")return Response.json(true)
  if(operation==="upt_integration_audit_recent")return Response.json(audit)
  if(operation==="upt_integration_credentials"){
   const input=await request.json()
   if(input.p_action==="list")return Response.json(summary)
   assert.equal(input.p_action,"read")
   assert.equal(input.p_provider,"weeztix")
   return Response.json({configured:true,ciphertext:encrypted})
  }
  throw Error("Unexpected request "+operation)
 }
 const env={SUPABASE_URL:qa,SUPABASE_ANON_KEY:"sb_publishable_route_fixture",
  UPT_MIGRATION_NATIVE_AUTH_ENABLED:"true",UPT_MIGRATION_RUNTIME_TARGET:"main-standalone",
  UPT_MIGRATION_ALLOW_WRITES:"false",UPT_MIGRATION_OAUTH_ENABLED:"false",
  UPT_WEEZTIX_OAUTH_ORIGIN:runtime,UPT_INTEGRATION_ENCRYPTION_KEY:master}
 const response=await app.request(runtime+"/api/administration/integrations",{headers:{Cookie:cookie}},env)
 assert.equal(response.status,200)
 assert.equal(response.headers.get("cache-control"),"private, no-store")
 assert.deepEqual(await response.json(),{integrations:summary,audit,weeztixOauthReady:true,
  weeztixOauthCallbackUrl:null,secureStoreAvailable:true})
 assert.deepEqual(calls.slice(0,2),["upt_current_session_context","upt_can_manage_integrations"])
 assert.deepEqual(calls.slice(2).sort(),["upt_integration_audit_recent",
  "upt_integration_credentials","upt_integration_credentials"])
})
