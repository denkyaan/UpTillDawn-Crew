/**
 * Server-only Documenso connection. No API token is ever sent to a browser.
 * Sending envelopes remains disabled until a signing instance is configured.
 */
import "server-only"
import {readStrictJson} from "../strict-json-body.ts"
import {withRequestDeadline} from "../request-deadline.ts"

export type SigningConnectionStatus =
 | {configured:false;healthy:false;certificateReady:false;reason:"not_configured"}
 | {configured:true;healthy:boolean;certificateReady:boolean;reason:"ready"|"unreachable"|"certificate_missing"}

export function getDocumensoConfig(){
 const raw=process.env.DOCUMENSO_BASE_URL
 const token=process.env.DOCUMENSO_API_KEY
 if(!raw||!token)return null
 let url:URL
 try{url=new URL(raw)}catch{return null}
 if(url.protocol!=="https:"||url.username||url.password||url.search||url.hash)return null
 if(!url.hostname||url.hostname==="localhost"||url.hostname.endsWith(".local"))return null
 return {baseUrl:url.origin,apiKey:token}
}

export async function checkSigningConnection():Promise<SigningConnectionStatus>{
 const config=getDocumensoConfig()
 if(!config)return {configured:false,healthy:false,certificateReady:false,reason:"not_configured"}
 try{
  const probe=(path:string)=>withRequestDeadline(5000,async signal=>{
   const response=await fetch(config.baseUrl+path,{cache:"no-store",redirect:"error",signal})
   if(signal.aborted||!response.ok){
    void response.body?.cancel().catch(()=>{})
    throw new Error("Signing service unavailable")
   }
   return readStrictJson(response,64_000,{signal,timeoutMs:5000})
  })
  const results=await Promise.allSettled([probe("/api/health"),probe("/api/certificate-status")])
  if(results[0].status!=="fulfilled"||results[1].status!=="fulfilled")
   return {configured:true,healthy:false,certificateReady:false,reason:"unreachable"}
  const healthData=results[0].value,certData=results[1].value
  const status=(value:unknown)=>value!==null&&typeof value==="object"&&"status" in value?String(value.status):""
  const healthy=status(healthData)==="ok"
  const certificateReady=status(certData)==="ok"
  return {configured:true,healthy,certificateReady,reason:healthy&&certificateReady?"ready":"certificate_missing"}
 }catch{return {configured:true,healthy:false,certificateReady:false,reason:"unreachable"}}
}

/** Explicitly disabled until a validated document-upload and signing flow exists. */
export function signingDispatchEnabled():false{
 return false
}
