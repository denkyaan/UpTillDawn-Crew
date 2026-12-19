import {NextResponse} from "next/server"
import {integrationManagementAccess} from "@/lib/administration/integration-management-access"
import {readStrictJson} from "@/lib/strict-json-body"
import {requestHasSameOrigin} from "@/lib/request-origin"
import {checkProviderConnection,type ConnectionState} from "@/lib/administration/provider-connection-check"
import {getManagedIntegrationConfig} from "@/lib/administration/integration-store"
import {authorizedProviderOAuthConfig} from "@/lib/administration/provider-user-oauth-refresh"

export const dynamic="force-dynamic"
const headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}
const fail=(error:string,status:number)=>NextResponse.json({status:"unavailable",error},{status,headers})
export async function POST(request:Request){
 if(!requestHasSameOrigin(request))return fail("forbidden",403)
 // Use the same verified portal permissions as Administration screens,
 // including revocation and blocking checks. Never trust client role claims.
 let access:Awaited<ReturnType<typeof integrationManagementAccess>>
 try{access=await integrationManagementAccess()}catch{return fail("authorization_unavailable",503)}
 if(!access.ok)return fail(access.status===401?"unauthorized":access.status===403?"forbidden":"authorization_unavailable",access.status)
 if(request.headers.get("content-type")?.split(";",1)[0].trim().toLowerCase()!=="application/json")return fail("unsupported",415)
 // Only accept a tiny allowlisted request body, never raw credentials or URLs.
 let input:unknown
 try{input=await readStrictJson(request,256,{signal:request.signal,timeoutMs:4000})}catch(error){
  if(error instanceof Error&&error.name==="TimeoutError")return fail("invalid_request",408)
  return fail("invalid_request",error instanceof Error&&error.message==="too_large"?413:400)
 }
 if(!input||typeof input!=="object"||Array.isArray(input))return fail("invalid_request",400)
 const value=(input as {provider?:unknown}).provider
 if((value!=="sumup"&&value!=="documenso"&&value!=="banking"&&value!=="peppol")||Object.keys(input).some(key=>key!=="provider"))return fail("invalid_provider",422)
 // Prefer the encrypted application-managed credentials over any legacy
 // Worker bindings. Never return stored values or provider response bodies.
 let environment:NodeJS.ProcessEnv=process.env
 try{
  const managed=await getManagedIntegrationConfig(access.db,value)
  // For delegated login, refresh on the server using the application's own
  // OAuth client. A revoked grant requires the customer to authorize again.
  if((value==="sumup"||value==="peppol")&&
     managed?.[value==="sumup"?"SUMUP_OAUTH_ACCESS_TOKEN":"BILLIT_OAUTH_ACCESS_TOKEN"]){
   const current=await authorizedProviderOAuthConfig(access.db,value)
   if(!current)return fail("provider_reauthorization_required",409)
   environment={...process.env,...current}
  }else if(managed)environment={...process.env,...managed}
 }catch(error){
  if(error instanceof Error&&(error.message==="oauth_reauthorization_required"||
     error.message==="oauth_environment_changed"))return fail("provider_reauthorization_required",409)
  return fail("integration_storage_unavailable",503)
 }
 let status:ConnectionState
 try{status=await checkProviderConnection(value,environment,request.signal)}catch{return fail("provider_unavailable",503)}
 // Even a successful credential check is not a completed integration.
 return NextResponse.json({status,scope:value==="banking"?"bank_accounts_read_only":"credentials_only"},{headers})
}
