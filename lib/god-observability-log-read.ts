import {withRequestDeadline} from "./request-deadline.ts"
import {readStrictJson} from "./strict-json-body.ts"

type LogRead =
 | {kind:"http";status:number}
 | {kind:"invalid"}
 | {kind:"unavailable"}
 | {kind:"data";data:unknown}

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
