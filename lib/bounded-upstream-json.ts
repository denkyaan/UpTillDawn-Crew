/** Shared bounded strict UTF-8 JSON reader for untrusted providers.
 * Caps ACTUAL streamed bytes, not just Content-Length, on Workers Free.
 */
export async function readBoundedUpstreamJson(response:Response,maxBytes:number,signal?:AbortSignal):Promise<unknown|null>{
 if(!response.ok||!Number.isSafeInteger(maxBytes)||maxBytes<1)return null
 const length=response.headers.get("content-length")
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>maxBytes)){
  void response.body?.cancel().catch(()=>{})
  return null
 }
 const reader=response.body?.getReader()
 if(!reader)return null
 const cancel=()=>{void reader.cancel().catch(()=>{})}
 signal?.addEventListener("abort",cancel,{once:true})
 const decoder=new TextDecoder("utf-8",{fatal:true})
 let bytes=0,text=""
 try{
  if(signal?.aborted){cancel();return null}
  for(;;){
   const {done,value}=await reader.read()
   if(signal?.aborted)return null
   if(done)break
   bytes+=value.byteLength
   if(bytes>maxBytes){
    // Cleanup must not hold an already-rejected provider operation open.
    void reader.cancel().catch(()=>{})
    return null
   }
   text+=decoder.decode(value,{stream:true})
  }
  text+=decoder.decode()
  return JSON.parse(text) as unknown
 }catch{return null}finally{signal?.removeEventListener("abort",cancel);reader.releaseLock()}
}
