import {providerReturnPath,readProviderWorkspacePayload} from "@/lib/administration/provider-return-workspace"
import {canUseAdminFinance} from "@/lib/administration/finance-workspace"
import {NextRequest,NextResponse} from "next/server"
import {integrationManagementAccess} from "@/lib/administration/integration-management-access"
import {validIntegrationMasterKey} from "@/lib/administration/integration-crypto"
import {saveIntegrationCredentials} from "@/lib/administration/integration-store"
import {exchangeUserOAuthCode,oauthStoredConfiguration,userOAuthCallbackUrl,userOAuthCookie,verifyOAuthState,type UserOAuthProvider} from "@/lib/administration/provider-user-oauth"

export const dynamic="force-dynamic"
const headers={"Cache-Control":"no-store","Referrer-Policy":"no-referrer"}
function finish(request:NextRequest,provider:UserOAuthProvider,result:"authorized"|"denied"|"expired"|"failed",adminTool=false){
 const target=new URL(providerReturnPath(provider,adminTool),request.url)
 target.searchParams.set(provider+"_oauth",result)
 const response=NextResponse.redirect(target,{status:303,headers})
 response.cookies.set(userOAuthCookie(provider),"",{
  httpOnly:true,secure:target.protocol==="https:",sameSite:"lax",
  maxAge:0,path:"/api/administration/integrations/oauth/"+provider
 })
 return response
}
export async function GET(request:NextRequest,{params}:{params:Promise<{provider:string}>}){
 const {provider}=await params
 if(provider!=="sumup"&&provider!=="peppol")
  return NextResponse.json({error:"unsupported_provider"},{status:404,headers})
 const access=await integrationManagementAccess()
 if(!access.ok)return NextResponse.json({error:"forbidden"},{status:access.status,headers})
 const stored=request.cookies.get(userOAuthCookie(provider))?.value??""
 const {parts:[expected="",account=""],adminTool:originatedInAdmin}=readProviderWorkspacePayload(stored,2)
 const state=request.nextUrl.searchParams.get("state")??""
 if(account!==access.user.id||!verifyOAuthState(expected,state))return finish(request,provider,"expired")
 const adminTool=originatedInAdmin&&canUseAdminFinance(access.user)
 if(request.nextUrl.searchParams.has("error"))return finish(request,provider,"denied",adminTool)
 if(!validIntegrationMasterKey(process.env.UPT_INTEGRATION_ENCRYPTION_KEY))
  return finish(request,provider,"failed",adminTool)
 let callback:string
 try{callback=userOAuthCallbackUrl(request,provider)}
 catch{return finish(request,provider,"failed",adminTool)}
 const code=request.nextUrl.searchParams.get("code")??""
 const tokens=await exchangeUserOAuthCode(provider,code,callback)
 if(!tokens)return finish(request,provider,"failed",adminTool)
 try{
  await saveIntegrationCredentials(access.db,provider,oauthStoredConfiguration(provider,tokens))
 }catch{return finish(request,provider,"failed",adminTool)}
 return finish(request,provider,"authorized",adminTool)
}
