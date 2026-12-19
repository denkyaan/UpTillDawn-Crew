import {readBoundedUpstreamJson} from "./native-bounded-upstream.ts"
import {confirmedWeeztixEvent,weeztixClientPair} from "../../../lib/administration/weeztix-oauth-selection.ts"
import {withRequestDeadline} from "../../../lib/request-deadline.ts"
import {readSignedReport,requestSignedReport} from "../../../lib/administration/signed-report-read.ts"
import {providerReturnPath,providerWorkspacePayload,readProviderWorkspacePayload,wantsAdminProviderWorkspace} from "../../../lib/administration/provider-return-workspace.ts"
// Source-compatible original Administration OAuth GET routes for SumUp, Billit
// (Peppol) and Weeztix. Never rely on browser provider claims or on a legacy
// Next.js service binding. The Worker guards every route before calling this
// module; this module additionally verifies the SQL business privilege.
import type {SupabaseClient} from "@supabase/supabase-js"
import {parseIntegrationConfiguration} from "../../../lib/administration/integration-credentials.ts"
import {WEEZTIX_AUTH_BASE,requestWeeztixOAuthTokens}
 from "../../../lib/administration/weeztix-oauth.ts"
import {validMasterKey,sealOAuthToken,openOAuthToken,
 tokenConfiguration,parseToken,type OAuthBindings,type OAuthProvider} from "./provider-oauth.ts"

type Env=OAuthBindings&{
 UPT_WEEZTIX_OAUTH_ORIGIN?:string
 UPT_WEEZTIX_OAUTH_CLIENT_ID?:string
 UPT_WEEZTIX_OAUTH_CLIENT_SECRET?:string
}
type Db=Pick<SupabaseClient,"rpc"|"from">
const noStore={"Cache-Control":"no-store","Referrer-Policy":"no-referrer",
 "X-Content-Type-Options":"nosniff"} as const
const json=(error:string,status:number)=>Response.json({error},{status,headers:noStore})
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
function same(a:string,b:string){
 if(a.length!==b.length||a.length!==64)return false
 let diff=0
 for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i)
 return diff===0
}
function state(){return Array.from(crypto.getRandomValues(new Uint8Array(32)),
 byte=>byte.toString(16).padStart(2,"0")).join("")}
function cookie(request:Request,name:string){
 const found=(request.headers.get("cookie")||"").split(";").map(v=>v.trim())
  .filter(v=>v.startsWith(name+"="))
 return found.length===1?found[0].slice(name.length+1):""
}
function callback(request:Request,env:Env,kind:"weeztix"|OAuthProvider){
 const configured=kind==="weeztix"?env.UPT_WEEZTIX_OAUTH_ORIGIN:env.UPT_PROVIDER_OAUTH_ORIGIN
 if(!configured)return null
 try{
  const original=new URL(request.url),target=new URL(configured)
  if(target.protocol!=="https:"||target.origin!==configured||
    original.origin!==target.origin||target.username||target.password||
    target.pathname!=="/"||target.search||target.hash)return null
  const path=kind==="weeztix"?"/api/administration/integrations/weeztix/callback":
   "/api/administration/integrations/oauth/"+kind+"/callback"
  return target.origin+path
 }catch{return null}
}
async function privileged(db:Db,signal:AbortSignal){
 const {data,error}=await readSignedReport(()=>db.rpc("upt_can_manage_integrations"),4_500,signal)
 return error||typeof data!=="boolean"?503:data?200:403
}
function vaultRecord(data:unknown):Record<string,unknown>|null{
 return data&&typeof data==="object"&&!Array.isArray(data)?data as Record<string,unknown>:null
}
async function vaultRead(db:Db,env:Env,signal:AbortSignal){
 if(!validMasterKey(env.UPT_INTEGRATION_ENCRYPTION_KEY))throw Error("master")
 const {data,error}=await requestSignedReport(()=>db.rpc("upt_integration_credentials",{
  p_action:"read",p_provider:"weeztix",p_ciphertext:null
 }),5_000,signal)
 const record=vaultRecord(data)
 if(error||!record)throw Error("vault")
 if(record.configured===false)return null
 if(record.configured!==true||typeof record.ciphertext!=="string")throw Error("vault")
 const decoded=await openOAuthToken("weeztix",record.ciphertext,env.UPT_INTEGRATION_ENCRYPTION_KEY!)
 const checked=parseIntegrationConfiguration("weeztix",decoded)
 if(!checked)throw Error("vault")
 return checked
}
async function save(db:Db,env:Env,provider:"weeztix"|OAuthProvider,fields:Record<string,string>,signal:AbortSignal){
 if(!validMasterKey(env.UPT_INTEGRATION_ENCRYPTION_KEY)||
  !parseIntegrationConfiguration(provider,fields))return false
 try{
  const encrypted=await sealOAuthToken(provider,fields,env.UPT_INTEGRATION_ENCRYPTION_KEY!)
  const {data,error}=await requestSignedReport(()=>db.rpc("upt_integration_credentials",{
   p_action:"save",p_provider:provider,p_ciphertext:encrypted
  }),6_500,signal)
  return !error&&vaultRecord(data)?.configured===true
 }catch{return false}
}
function redirect(target:string,scope:string,name:string,value:string,clear=false){
 const headers=new Headers(noStore)
 headers.set("Location",target)
 headers.append("Set-Cookie",name+"="+value+"; Path="+scope+
  "; HttpOnly; Secure; SameSite=Lax; Max-Age="+(clear?"0":"600"))
 return new Response(null,{status:303,headers})
}
async function adminWorkspace(db:Db,userId:string,wanted:boolean,signal:AbortSignal):Promise<"admin"|"office"|"unavailable">{
 if(!wanted)return "office"
 const {data,error}=await readSignedReport(()=>db.rpc("upt_current_session_context"),4_500,signal)
 if(error||!Array.isArray(data))return "unavailable"
 const actor=data.length===1?vaultRecord(data[0]):null
 // Unconfirmed context must not choose a different portal or consume the
 // originating workspace's callback. A confirmed non-Admin still uses Office.
 if(!actor||actor.id!==userId||typeof actor.role!=="string"||!actor.role||
  typeof actor.approved!=="boolean"||typeof actor.account_blocked!=="boolean"||
  (actor.effective_role!=null&&(typeof actor.effective_role!=="string"||!actor.effective_role))||
  (actor.is_owner!=null&&typeof actor.is_owner!=="boolean"))return "unavailable"
 return actor.approved===true&&actor.account_blocked===false&&
  (actor.role==="admin"||actor.is_owner===true)&&(actor.effective_role??actor.role)==="admin"?"admin":"office"
}
function finish(request:Request,kind:"weeztix"|OAuthProvider,outcome:string,adminTool=false){
 const path=providerReturnPath(kind,adminTool)
 const dest=new URL(path,request.url)
 dest.searchParams.set((kind==="weeztix"?"weeztix":kind)+"_oauth",outcome)
 const scope=kind==="weeztix"?"/api/administration/integrations/weeztix":
  "/api/administration/integrations/oauth/"+kind
 const name=kind==="weeztix"?"upt_weeztix_oauth_state":
  "upt_provider_oauth_"+kind+"_state"
 return redirect(dest.toString(),scope,name,"",true)
}
function providerReady(env:Env,kind:OAuthProvider){
 const id=kind==="sumup"?env.UPT_SUMUP_OAUTH_CLIENT_ID:env.UPT_BILLIT_OAUTH_CLIENT_ID
 const secret=kind==="sumup"?env.UPT_SUMUP_OAUTH_CLIENT_SECRET:env.UPT_BILLIT_OAUTH_CLIENT_SECRET
 return typeof id==="string"&&id.trim().length>=3&&id.length<=256&&
  typeof secret==="string"&&secret.trim().length>=10&&secret.length<=2048&&
  (kind!=="peppol"||!env.UPT_BILLIT_OAUTH_ENV||
   ["sandbox","production"].includes(env.UPT_BILLIT_OAUTH_ENV))
}
function providerConsent(env:Env,kind:OAuthProvider,uri:string,s:string){
 const endpoint=kind==="sumup"?"https://api.sumup.com/authorize":
  env.UPT_BILLIT_OAUTH_ENV==="production"?"https://my.billit.be/Account/Logon":
   "https://my.sandbox.billit.be/Account/Logon"
 const target=new URL(endpoint)
 target.searchParams.set("client_id",kind==="sumup"?env.UPT_SUMUP_OAUTH_CLIENT_ID!:
  env.UPT_BILLIT_OAUTH_CLIENT_ID!)
 target.searchParams.set("redirect_uri",uri)
 target.searchParams.set("state",s)
 if(kind==="sumup"){
  target.searchParams.set("response_type","code")
  target.searchParams.set("scope","transactions.history user.profile_readonly")
 }
 return target.toString()
}
async function exchange(env:Env,kind:OAuthProvider,code:string,uri:string,parent:AbortSignal){
 if(code.length<6||code.length>2048||/[\u0000-\u001f\u007f]/.test(code))return null
 const endpoint=kind==="sumup"?"https://api.sumup.com/token":
  env.UPT_BILLIT_OAUTH_ENV==="production"?"https://api.billit.be/OAuth2/token":
   "https://api.sandbox.billit.be/OAuth2/token"
 const body={grant_type:"authorization_code",code,redirect_uri:uri,
  client_id:kind==="sumup"?env.UPT_SUMUP_OAUTH_CLIENT_ID!:env.UPT_BILLIT_OAUTH_CLIENT_ID!,
  client_secret:kind==="sumup"?env.UPT_SUMUP_OAUTH_CLIENT_SECRET!:env.UPT_BILLIT_OAUTH_CLIENT_SECRET!}
 try{return await withRequestDeadline(8_000,async signal=>{
  const result=await fetch(endpoint,{method:"POST",cache:"no-store",redirect:"manual",
   signal,headers:{"Accept":"application/json",
    "Content-Type":kind==="sumup"?"application/x-www-form-urlencoded":"application/json"},
   body:kind==="sumup"?new URLSearchParams(body).toString():JSON.stringify(body)})
  return parseToken(await readBoundedUpstreamJson(result,16_000))
 },parent)}catch{return null}
}

export async function nativeOriginalProviderOAuth(
 db:Db,userId:string,request:Request,env:Env,
 provider:string,phase:"start"|"callback"
):Promise<Response>{
 if(provider!=="sumup"&&provider!=="peppol")return json("unsupported_provider",404)
 const allowed=await privileged(db,request.signal)
 if(allowed!==200)return json("forbidden",allowed)
 if(phase==="start"){
  if(!validMasterKey(env.UPT_INTEGRATION_ENCRYPTION_KEY))
   return json("integration_storage_not_configured",503)
  const uri=callback(request,env,provider)
  if(!uri)return json("provider_callback_not_configured",503)
  if(!providerReady(env,provider))return json("provider_app_registration_required",409)
  const workspace=await adminWorkspace(db,userId,wantsAdminProviderWorkspace(new URL(request.url).searchParams),request.signal)
  if(workspace==="unavailable")return json("workspace_unavailable",503)
  const s=state()
  return redirect(providerConsent(env,provider,uri,s),
   "/api/administration/integrations/oauth/"+provider,
   "upt_provider_oauth_"+provider+"_state",providerWorkspacePayload([s,userId],workspace==="admin"))
 }
 const saved=cookie(request,"upt_provider_oauth_"+provider+"_state")
 const {parts:[expected="",account=""],adminTool:originatedInAdmin}=readProviderWorkspacePayload(saved,2)
 const stateParam=new URL(request.url).searchParams.get("state")||""
 if(account!==userId||!same(expected,stateParam))return finish(request,provider,"expired")
 const workspace=await adminWorkspace(db,userId,originatedInAdmin,request.signal)
 if(workspace==="unavailable")return json("workspace_unavailable",503)
 const adminTool=workspace==="admin"
 const query=new URL(request.url).searchParams
 if(query.has("error"))return finish(request,provider,"denied",adminTool)
 const uri=callback(request,env,provider)
 if(!uri||!validMasterKey(env.UPT_INTEGRATION_ENCRYPTION_KEY)||!providerReady(env,provider))
  return finish(request,provider,"failed",adminTool)
 const tokens=await exchange(env,provider,query.get("code")||"",uri,request.signal)
 if(!tokens)return finish(request,provider,"failed",adminTool)
 return finish(request,provider,await save(db,env,provider,
  tokenConfiguration(provider,tokens,env),request.signal)?"authorized":"failed",adminTool)
}

export async function nativeOriginalWeeztixOAuth(
 db:Db,userId:string,request:Request,env:Env,phase:"start"|"callback"
):Promise<Response>{
 const allowed=await privileged(db,request.signal)
 if(allowed!==200)return json("forbidden",allowed)
 if(!validMasterKey(env.UPT_INTEGRATION_ENCRYPTION_KEY))
  return json("connection_unavailable",503)
 const uri=callback(request,env,"weeztix")
 if(!uri)return phase==="start"?json("oauth_not_configured",503):
  finish(request,"weeztix","failed")
 if(phase==="start"){
  let config:Awaited<ReturnType<typeof vaultRead>>
  try{config=await vaultRead(db,env,request.signal)}catch{return json("connection_unavailable",503)}
  const credentials=weeztixClientPair(env.UPT_WEEZTIX_OAUTH_CLIENT_ID,env.UPT_WEEZTIX_OAUTH_CLIENT_SECRET,config)
  if(!credentials)
   return json("oauth_app_registration_required",409)
  const eventId=new URL(request.url).searchParams.get("eventId")||""
  if(!uuid.test(eventId))return json("select_event_first",422)
  const selected=await confirmedWeeztixEvent(eventId,request.signal,signal=>
   db.from("events").select("id").eq("id",eventId).abortSignal(signal).maybeSingle())
  if(selected==="unavailable")return json("events_unavailable",503)
  if(selected==="missing")return json("unknown_event",404)
  const workspace=await adminWorkspace(db,userId,wantsAdminProviderWorkspace(new URL(request.url).searchParams),request.signal)
  if(workspace==="unavailable")return json("workspace_unavailable",503)
  const s=state(),target=new URL(WEEZTIX_AUTH_BASE)
  target.searchParams.set("client_id",credentials.clientId)
  target.searchParams.set("redirect_uri",uri)
  target.searchParams.set("response_type","code")
  target.searchParams.set("state",s)
  return redirect(target.toString(),"/api/administration/integrations/weeztix",
   "upt_weeztix_oauth_state",providerWorkspacePayload([s,userId,eventId],workspace==="admin"))
 }
 const saved=cookie(request,"upt_weeztix_oauth_state")
 const {parts:[expected="",user="",eventId=""],adminTool:originatedInAdmin}=readProviderWorkspacePayload(saved,3)
 const query=new URL(request.url).searchParams
 if(user!==userId||!uuid.test(eventId)||!same(expected,query.get("state")||""))
  return finish(request,"weeztix","expired")
 const workspace=await adminWorkspace(db,userId,originatedInAdmin,request.signal)
 if(workspace==="unavailable")return json("workspace_unavailable",503)
 const adminTool=workspace==="admin"
 if(query.has("error"))return finish(request,"weeztix","denied",adminTool)
 const code=query.get("code")||""
 if(code.length<6||code.length>2048||/[\u0000-\u001f\u007f]/.test(code))
  return finish(request,"weeztix","failed",adminTool)
 let config:Awaited<ReturnType<typeof vaultRead>>
 try{config=await vaultRead(db,env,request.signal)}catch{return finish(request,"weeztix","failed",adminTool)}
 const credentials=weeztixClientPair(env.UPT_WEEZTIX_OAUTH_CLIENT_ID,env.UPT_WEEZTIX_OAUTH_CLIENT_SECRET,config)
 if(!credentials)return finish(request,"weeztix","failed",adminTool)
 const selected=await confirmedWeeztixEvent(eventId,request.signal,signal=>
  db.from("events").select("id").eq("id",eventId).abortSignal(signal).maybeSingle())
 if(selected!=="confirmed")return finish(request,"weeztix","failed",adminTool)
 const {clientId,clientSecret}=credentials
 const tokens=await requestWeeztixOAuthTokens({
  grant_type:"authorization_code",client_id:clientId,client_secret:clientSecret,
  redirect_uri:uri,code
 },request.signal)
 if(!tokens)return finish(request,"weeztix","failed",adminTool)
 const next={WEEZTIX_CLIENT_ID:clientId,WEEZTIX_CLIENT_SECRET:clientSecret,
  WEEZTIX_ACTIVE_EVENT_ID:eventId,WEEZTIX_SCANNING_ENABLED:"true",...tokens}
 return finish(request,"weeztix",await save(db,env,"weeztix",next,request.signal)?"connected":"failed",adminTool)
}
