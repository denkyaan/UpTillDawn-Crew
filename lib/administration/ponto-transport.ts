import {withRequestDeadline} from "../request-deadline.ts"

export const pontoApiOrigin="https://api.myponto.com"
const host=pontoApiOrigin
const apiTimeout=8000

async function boundedJson(response:Response,limit:number,signal:AbortSignal):Promise<unknown>{
 if(!response.ok)throw Error(response.status===401||response.status===403?"ponto_unauthorized":"ponto_unavailable")
 if(!/^(?:application\/json|application\/vnd\.api\+json)(?:\s*;|$)/i.test(response.headers.get("content-type")??""))
  throw Error("ponto_invalid_content")
 const declared=response.headers.get("content-length")
 if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>limit))throw Error("ponto_response_too_large")
 const stream=response.body
 if(!stream)throw Error("ponto_invalid_content")
 const reader=stream.getReader(),chunks:Uint8Array[]=[]
 const cancel=()=>{void reader.cancel().catch(()=>{})}
 signal.addEventListener("abort",cancel,{once:true})
 let length=0
 try{
  signal.throwIfAborted()
  while(true){
   const {done,value}=await reader.read()
   signal.throwIfAborted()
   if(done)break
   length+=value.byteLength
   if(length>limit){cancel();throw Error("ponto_response_too_large")}
   chunks.push(value)
  }
 }finally{signal.removeEventListener("abort",cancel);reader.releaseLock()}
 const bytes=new Uint8Array(length)
 let offset=0
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}
 try{return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)) as unknown}
 catch{throw Error("ponto_invalid_content")}
}
export async function requestPontoJson(url:URL,init:RequestInit,limit:number,parent?:AbortSignal):Promise<unknown>{
 // Restrict every provider request to preconstructed HTTPS Ponto API origins.
 if(url.origin!==host||url.username||url.password)throw Error("ponto_invalid_url")
 try{
  return await withRequestDeadline(apiTimeout,async signal=>{
   const response=await fetch(url,{...init,redirect:"error",cache:"no-store",signal})
   if(signal.aborted){
    void response.body?.cancel().catch(()=>{})
    signal.throwIfAborted()
   }
   return boundedJson(response,limit,signal)
  },parent)
 }catch(error){if(error instanceof Error&&error.message.startsWith("ponto_"))throw error;throw Error("ponto_unavailable")}
}
