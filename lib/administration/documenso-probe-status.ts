import {withRequestDeadline} from "../request-deadline.ts"
import {readStrictJson} from "../strict-json-body.ts"

export type SigningConnectionStatus =
 | {configured:false;healthy:false;certificateReady:false;reason:"not_configured"}
 | {configured:true;healthy:false;certificateReady:false;reason:"unreachable"}
 | {configured:true;healthy:true;certificateReady:false;reason:"certificate_missing"|"certificate_unverified"}
 | {configured:true;healthy:true;certificateReady:true;reason:"ready"}

export const notConfiguredSigningConnection={configured:false,healthy:false,certificateReady:false,reason:"not_configured"} as const
const unreachable={configured:true,healthy:false,certificateReady:false,reason:"unreachable"} as const
const MAX_PROBE_BYTES=8192

function signingStatus(value:unknown){
 if(!value||typeof value!=="object"||Array.isArray(value)||!Object.hasOwn(value,"status"))return null
 const {status}=value as {status?:unknown}
 return typeof status==="string"?status:null
}
export function confirmedDocumensoStatus(value:unknown):boolean{
 return signingStatus(value)==="ok"
}

/** Independent read-only receipts. A missing certificate and an unreadable
 * response are not the same; neither permits dispatch. */
export async function inspectDocumensoStatus(origin:string,parent?:AbortSignal):Promise<SigningConnectionStatus>{
 const probe=(path:string)=>withRequestDeadline(5000,async signal=>{
  const response=await fetch(origin+path,{cache:"no-store",redirect:"error",signal})
  const length=response.headers.get("content-length")
  if(signal.aborted||!response.ok||(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_PROBE_BYTES))){
   void response.body?.cancel().catch(()=>{})
   return null
  }
  return readStrictJson(response,MAX_PROBE_BYTES,{signal,timeoutMs:5000})
 },parent).catch(()=>null)
 const [health,cert]=await Promise.all([probe("/api/health"),probe("/api/certificate-status")])
 if(parent?.aborted||!confirmedDocumensoStatus(health))return unreachable
 const certificate=signingStatus(cert)
 if(certificate==="ok")return {configured:true,healthy:true,certificateReady:true,reason:"ready"}
 return {configured:true,healthy:true,certificateReady:false,
  reason:certificate==="missing"||certificate==="not_ready"?"certificate_missing":"certificate_unverified"}
}
