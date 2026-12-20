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

type SalesWorkplace={id:string;name:string;is_active:boolean}
const workplaceId=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** An authoritative empty scope and an unavailable scope have different meanings. */
export function confirmedSalesWorkplaces(result:ScopeResult<unknown>):SalesWorkplace[]|null{
 if(result.error||!Array.isArray(result.data))return null
 const ids=new Set<string>()
 const rows:SalesWorkplace[]=[]
 for(const value of result.data){
  if(!value||typeof value!=='object'||Array.isArray(value))return null
  const {id,name,is_active}=value
  if(typeof id!=='string'||!workplaceId.test(id)||typeof name!=='string'||typeof is_active!=='boolean')return null
  const normalized=id.toLowerCase()
  if(ids.has(normalized))return null
  ids.add(normalized)
  rows.push({id:normalized,name,is_active})
 }
 return rows
}
