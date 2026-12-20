import {confirmedWeeztixEvent,weeztixClientPair} from "@/lib/administration/weeztix-oauth-selection"
import {providerReturnPath,readProviderWorkspacePayload} from "@/lib/administration/provider-return-workspace"
import {canUseAdminFinance} from "@/lib/administration/finance-workspace"
import {NextRequest,NextResponse} from "next/server"
import {integrationManagementAccess} from "@/lib/administration/integration-management-access"
import {getManagedIntegrationConfig,saveIntegrationCredentials} from "@/lib/administration/integration-store"
import {requestWeeztixOAuthTokens,WEEZTIX_OAUTH_STATE_COOKIE,weeztixCallbackUrl} from "@/lib/administration/weeztix-oauth"

export const dynamic="force-dynamic"
function sameState(expected:string,received:string):boolean{
 if(expected.length!==64||received.length!==64)return false
 let diff=0
 for(let i=0;i<64;i++)diff|=expected.charCodeAt(i)^received.charCodeAt(i)
 return diff===0
}
function outcome(request:NextRequest,status:"connected"|"denied"|"expired"|"failed",adminTool=false){
 // Only fixed internal target and small allowlisted statuses.
 const url=new URL(providerReturnPath("weeztix",adminTool),request.url)
 url.searchParams.set("weeztix_oauth",status)
 const response=NextResponse.redirect(url,{status:303,headers:{"Cache-Control":"no-store","Referrer-Policy":"no-referrer"}})
 response.cookies.set(WEEZTIX_OAUTH_STATE_COOKIE,"",{httpOnly:true,secure:url.protocol==="https:",sameSite:"lax",maxAge:0,path:"/api/administration/integrations/weeztix"})
 return response
}
export async function GET(request:NextRequest){
 const access=await integrationManagementAccess()
 if(!access.ok)return NextResponse.json({error:"forbidden"},{status:access.status,headers:{"Cache-Control":"no-store"}})
 let redirectUri:string
 try{redirectUri=weeztixCallbackUrl(request)}
 catch{return outcome(request,"failed")}
 const expected=request.cookies.get(WEEZTIX_OAUTH_STATE_COOKIE)?.value||""
 const {parts:[savedState="",account="",eventId=""],adminTool:originatedInAdmin}=readProviderWorkspacePayload(expected,3)
 if(account!==access.user.id||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(eventId))
  return outcome(request,"expired")
 const state=request.nextUrl.searchParams.get("state")||""
 const code=request.nextUrl.searchParams.get("code")||""
 if(!sameState(savedState,state))return outcome(request,"expired")
 const adminTool=originatedInAdmin&&canUseAdminFinance(access.user)
 if(request.nextUrl.searchParams.has("error"))return outcome(request,"denied",adminTool)
 if(code.length<6||code.length>2048||/[\u0000-\u001f\u007f]/.test(code))return outcome(request,"failed",adminTool)
 // The provider application credentials are maintained once by the platform
 // (legacy managed config is supported to avoid breaking existing accounts).
 const platformClient=process.env.UPT_WEEZTIX_OAUTH_CLIENT_ID
 const platformSecret=process.env.UPT_WEEZTIX_OAUTH_CLIENT_SECRET
 let credentials=weeztixClientPair(platformClient,platformSecret)
 if(!credentials){
  try{credentials=weeztixClientPair(platformClient,platformSecret,await getManagedIntegrationConfig(access.db,"weeztix"))}
  catch{return outcome(request,"failed",adminTool)}
 }
 if(!credentials)return outcome(request,"failed",adminTool)
 const selected=await confirmedWeeztixEvent(eventId,request.signal,signal=>
  access.db.from("events").select("id").eq("id",eventId).abortSignal(signal).maybeSingle())
 if(selected!=="confirmed")return outcome(request,"failed",adminTool)
 const {clientId,clientSecret}=credentials
 const tokens=await requestWeeztixOAuthTokens({
  grant_type:"authorization_code",
  client_id:clientId,
  client_secret:clientSecret,
  redirect_uri:redirectUri,
  code
 })
 if(!tokens)return outcome(request,"failed",adminTool)
 try{
  await saveIntegrationCredentials(access.db,"weeztix",{
   WEEZTIX_CLIENT_ID:clientId,WEEZTIX_CLIENT_SECRET:clientSecret,
   WEEZTIX_ACTIVE_EVENT_ID:eventId,WEEZTIX_SCANNING_ENABLED:"true",...tokens
  })
 }catch{return outcome(request,"failed",adminTool)}
 return outcome(request,"connected",adminTool)
}
