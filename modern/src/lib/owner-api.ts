import {supabase} from "./supabase"
import {withRequestDeadline} from "../../../lib/request-deadline.ts"
import {readStrictJson} from "../../../lib/strict-json-body.ts"

type Deadline={signal?:AbortSignal;timeoutMs?:number}

async function signedRequest<T>(path:string,init:RequestInit,timeout:number,maxBytes:number,
 describe:(status:number)=>string,deadline:Deadline):Promise<T>{
 return withRequestDeadline(deadline.timeoutMs??timeout,async signal=>{
  const {data:{session},error}=await supabase().auth.getSession()
  signal.throwIfAborted()
  if(error||!session?.access_token)throw new Error("authentication_required")
  const response=await fetch(path,{...init,headers:{
   ...init.headers,Authorization:"Bearer "+session.access_token,Accept:"application/json",
  },cache:"no-store",redirect:"error",signal})
  signal.throwIfAborted()
  if(!response.ok)throw new Error(describe(response.status))
  let json:unknown
  try{json=await readStrictJson(response,maxBytes,{signal,timeoutMs:deadline.timeoutMs??timeout})}
  catch(error){
   if(signal.aborted)throw signal.reason
   throw new Error(error instanceof Error&&error.message==="too_large"?"oversized_response":"invalid_response")
  }
  if(json===null||typeof json!=="object"||Array.isArray(json))throw new Error("invalid_response")
  return json as T
 },deadline.signal)
}

// Only explicit user interaction invokes the Hono Worker. No periodic
// polling, background session writes or credentials persisted in local storage.
export async function protectedCandidateGet<T>(
 path:"/api/v1/god/diagnostics"|"/api/v1/integrations/status",deadline:Deadline={},
):Promise<T>{
 return signedRequest(path,{credentials:"omit"},12000,45000,
  status=>status===403?"access_denied":"service_unavailable",deadline)
}

// User-triggered only: allowlisted OAuth actions. Strictly same-origin and
// signed Supabase JWT; cookies contain ONLY HMAC-bound one-time OAuth state.
// No bearer token, provider secret or OAuth code is persisted in browser storage.
export async function protectedCandidatePost<T>(
 path:"/api/v1/integrations/oauth/start"|"/api/v1/integrations/oauth/complete",
 body:Record<string,string>,deadline:Deadline={},
):Promise<T>{
 return signedRequest(path,{
  method:"POST",credentials:"include",mode:"same-origin",headers:{"Content-Type":"application/json"},
  body:JSON.stringify(body),referrerPolicy:"no-referrer",
 },16000,8000,status=>status===403?"access_denied":
  status===409?"oauth_not_ready":"provider_unavailable",deadline)
}
