import {withRequestDeadline} from "../request-deadline.ts"

type CatalogResult={data:unknown;error:unknown}

export function confirmedWorkplaceSetup(result:CatalogResult|null|undefined):boolean{
 if(result?.error!==null)return false
 const value=result.data
 if(!value||typeof value!=='object'||Array.isArray(value))return false
 const reply=value as Record<string,unknown>
 return [reply.workplaces,reply.items].every(count=>
  typeof count==='number'&&Number.isSafeInteger(count)&&count>=0)
}

/** The event is already saved. A failed follow-up cannot undo that write. */
type CatalogRequest=PromiseLike<CatalogResult>&{
 retry?:(enabled:boolean)=>CatalogRequest
 abortSignal?:(signal:AbortSignal)=>CatalogRequest
}
export async function tryEventWorkplaceSetup(run:()=>CatalogRequest,signal?:AbortSignal):Promise<boolean>{
 try{
  return confirmedWorkplaceSetup(signal?await withRequestDeadline(5_000,attempt=>{
   const request=run()
   const once=request.retry?.(false)??request
   return once.abortSignal?.(attempt)??once
  },signal):await run())
 }catch{
  return false
 }
}
