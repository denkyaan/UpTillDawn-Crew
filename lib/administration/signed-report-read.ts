import {withRequestDeadline} from "../request-deadline.ts"

type Result={data:unknown;error:unknown}
type Read=PromiseLike<Result>&{abortSignal?:(signal:AbortSignal)=>PromiseLike<Result>}

/** A signed report read is read-only. A stalled transport is not an empty export. */
export async function readSignedReport(load:()=>Read,timeoutMs=8_000):Promise<Result>{
 try{
  return await withRequestDeadline(timeoutMs,signal=>{
   const query=load()
   return query.abortSignal?query.abortSignal(signal):query
  })
 }catch{return {data:null,error:true}}
}
