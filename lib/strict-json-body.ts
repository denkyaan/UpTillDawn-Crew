import {withRequestDeadline} from './request-deadline.ts'

type ReadOptions={signal:AbortSignal;timeoutMs:number}

// Bounds JSON at the byte stream; callers may also bound the time they wait.
export async function readStrictJson(
 request:Pick<Request,'headers'|'body'>,maxBytes=32768,options?:ReadOptions,
):Promise<unknown>{
 const declared=Number(request.headers.get('content-length'))
 if(Number.isFinite(declared)&&declared>maxBytes)throw new Error('too_large')
 async function read(signal?:AbortSignal){
  const reader=request.body?.getReader()
  if(!reader)throw new Error('invalid_json')
  const cancel=()=>{void reader.cancel().catch(()=>{})}
  signal?.addEventListener('abort',cancel,{once:true})
  try{
   const chunks:Uint8Array[]=[]
   let total=0
   for(;;){
    const part=await reader.read().catch(error=>{if(options)throw new Error('body_incomplete');throw error})
    if(signal?.aborted)throw signal.reason
    if(part.done)break
    total+=part.value.byteLength
    if(total>maxBytes){void reader.cancel().catch(()=>{});throw new Error('too_large')}
    chunks.push(part.value)
   }
   const bytes=new Uint8Array(total)
   let offset=0
   for(const part of chunks){bytes.set(part,offset);offset+=part.byteLength}
   try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}
   catch{throw new Error('invalid_json')}
  }finally{
   signal?.removeEventListener('abort',cancel)
   reader.releaseLock()
  }
 }
 return options?withRequestDeadline(options.timeoutMs,read,options.signal):read()
}
