import {withRequestDeadline} from "./request-deadline.ts"
import {confirmedPushUnreadCount} from "./push-security.ts"

type Result={data:unknown;error:unknown}
type Query=PromiseLike<Result>&{
 retry?:(enabled:false)=>Query
 abortSignal?:(signal:AbortSignal)=>PromiseLike<Result>
}
type Read=()=>Query
const unavailable=()=>Response.json({error:"Push is nog niet geconfigureerd."},{status:503,headers:{"Cache-Control":"no-store"}})

async function bounded(read:Read,deadline:number,signal?:AbortSignal):Promise<Result>{
 try{
  return await withRequestDeadline(deadline,connection=>{
   const query=read()
   const once=query.retry?.(false)??query
   return once.abortSignal?.(connection)??once
  },signal)
 }catch{return {data:null,error:true}}
}

/** A delayed badge check must not disable an otherwise confirmed push key. */
export async function confirmedPushConfig(key:Read,count:Read,signal?:AbortSignal):Promise<Response>{
 const [{data:publicKey,error:keyError},{data:unreadCount,error:countError}]=await Promise.all([
  bounded(key,4_000,signal),
  bounded(count,2_200,signal),
 ])
 if(signal?.aborted||keyError||typeof publicKey!=="string"||!publicKey.trim())return unavailable()
 return Response.json({publicKey,unreadCount:countError?null:confirmedPushUnreadCount(unreadCount)},{headers:{"Cache-Control":"no-store"}})
}
