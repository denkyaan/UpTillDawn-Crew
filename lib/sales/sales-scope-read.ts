import {withRequestDeadline} from '../request-deadline.ts'

type ScopeResult<T>={data:T|null;error:unknown}
type ScopeRequest<T>=PromiseLike<ScopeResult<T>>&{
 retry?:(enabled:false)=>ScopeRequest<T>
 abortSignal?:(signal:AbortSignal)=>PromiseLike<ScopeResult<T>>
}

/** Event selection cannot wait on provider retries or substitute another event after a failed read. */
export async function boundedSalesScopeRead<T>(read:()=>ScopeRequest<T>,timeoutMs=3400){
 try{
  return await withRequestDeadline(timeoutMs,signal=>{
   const request=read()
   const once=request.retry?.(false)??request
   return once.abortSignal?.(signal)??once
  })
 }catch{return {data:null,error:true}}
}
