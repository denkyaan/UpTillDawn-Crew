import {readStrictJson} from '../strict-json-body.ts'
import {withRequestDeadline} from '../request-deadline.ts'

export const providerProbeDeadlineMs=6500

export function discardProviderProbeBody(response:Response|null){
 void response?.body?.cancel().catch(()=>{})
}

// Requests are replay-free. The caller retains the same deadline through body parsing.
export async function fetchProviderProbe(url:string,init:RequestInit,signal:AbortSignal){
 try{
  signal.throwIfAborted()
  const response=await fetch(url,{...init,redirect:'error',cache:'no-store',signal})
  if(signal.aborted){discardProviderProbeBody(response);return null}
  return response
 }catch{return null}
}

export async function readProviderProbeMetadata(response:Response|null,maxBytes:number,signal:AbortSignal):Promise<unknown>{
 const size=response?.headers.get('content-length')
 if(!response?.ok||!response.body||size!=null&&(!/^\d+$/.test(size)||Number(size)>maxBytes)){
  discardProviderProbeBody(response)
  return null
 }
 try{return await readStrictJson(response,maxBytes,{signal,timeoutMs:providerProbeDeadlineMs})}
 catch{return null}
}

export function withProviderProbe<T>(run:(signal:AbortSignal)=>Promise<T>,parent?:AbortSignal):Promise<T>{
 return withRequestDeadline(providerProbeDeadlineMs,run,parent)
}
