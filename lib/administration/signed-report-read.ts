import {withRequestDeadline} from "../request-deadline.ts"

type Result={data:unknown;error:unknown}
export type SignedReportQuery=PromiseLike<Result>&{
 retry?:(enabled:false)=>SignedReportQuery
 abortSignal?:(signal:AbortSignal)=>PromiseLike<Result>
}

/** Do not let the SDK repeat an interrupted read or return a late success. */
export function requestSignedReport(load:()=>SignedReportQuery,timeoutMs:number,parent?:AbortSignal):Promise<Result>{
 return withRequestDeadline(timeoutMs,signal=>{
  const query=load()
  const once=query.retry?.(false)??query
  return once.abortSignal?.(signal)??once
 },parent)
}

/** A stalled transport is not an empty export. */
export async function readSignedReport(load:()=>SignedReportQuery,timeoutMs=8_000,parent?:AbortSignal):Promise<Result>{
 try{return await requestSignedReport(load,timeoutMs,parent)}
 catch{return {data:null,error:true}}
}
