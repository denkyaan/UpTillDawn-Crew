import {withRequestDeadline} from "./request-deadline.ts"
import {readStrictJson} from "./strict-json-body.ts"

type LogRead =
 | {kind:"http";status:number}
 | {kind:"invalid"}
 | {kind:"unavailable"}
 | {kind:"data";data:unknown}

export function platformLogTimestamp(value:unknown):value is string{
 return typeof value==='string'&&Number.isFinite(Date.parse(value))
}

export function identifiedWorkerLog(script:string,service:unknown,worker:unknown):boolean{
 // An optional identity may be absent, but it may not contradict the other.
 return (service===script||worker===script)&&
  (service==null||service===script)&&(worker==null||worker===script)
}

export async function readGodObservabilityReply(url:string,init:RequestInit,parent:AbortSignal,deadlineMs:number):Promise<LogRead>{
 return withRequestDeadline(deadlineMs,async(signal):Promise<LogRead>=>{
  const response=await fetch(url,{...init,cache:"no-store",redirect:"manual",signal})
  if(signal.aborted||!response.ok){
   void response.body?.cancel().catch(()=>{})
   signal.throwIfAborted()
   return {kind:"http",status:response.status}
  }
  try{
   return {kind:"data",data:await readStrictJson(response,1_000_000,{signal,timeoutMs:deadlineMs})}
  }catch(error){
   signal.throwIfAborted()
   if(error instanceof DOMException&&error.name==="TimeoutError")return {kind:"unavailable"}
   return {kind:"invalid"}
  }
 },parent).catch(():LogRead=>({kind:"unavailable"}))
}
