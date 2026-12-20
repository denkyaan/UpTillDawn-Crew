import {withRequestDeadline} from '../request-deadline.ts'

export const missingGuestlistImportReceipt='De import is niet bevestigd. Controleer de guestlist vóór je het bestand opnieuw importeert.'

// The atomic import counts each row as either new or existing. Supplemented
// entries are a subset of existing entries, not an additional row count.
export function guestlistImportCounts(value:unknown){
 if(!value||typeof value!=='object'||Array.isArray(value))return null
 const {inserted,duplicates,supplemented}=value as Record<string,unknown>
 if(typeof inserted!=='number'||typeof duplicates!=='number'||typeof supplemented!=='number'||
  ![inserted,duplicates,supplemented].every(count=>Number.isSafeInteger(count)&&count>=0)||
  !Number.isSafeInteger(inserted+duplicates)||supplemented>duplicates)return null
 return {inserted,duplicates,supplemented}
}

export function guestlistImportReceipt(value:unknown,expectedRows:number){
 const counts=guestlistImportCounts(value)
 return counts&&counts.inserted+counts.duplicates===expectedRows?counts:null
}

type ImportResult={data?:unknown;error?:unknown}
type ImportRequest=PromiseLike<ImportResult>&{
 retry?:(enabled:boolean)=>ImportRequest
 abortSignal?:(signal:AbortSignal)=>ImportRequest
}

export async function confirmGuestlistImport(write:()=>ImportRequest,count:number,signal:AbortSignal){
 try{
  const result=await withRequestDeadline(8_000,deadline=>{
   const request=write()
   const once=request.retry?.(false)??request
   return once.abortSignal?.(deadline)??once
  },signal)
  if(result?.error!==null){
   const error=result?.error
   if(error&&typeof error==='object'&&!Array.isArray(error)&&'code' in error&&
    (error.code==='P0001'||error.code==='42501'||error.code==='23514'))return {kind:'rejected'} as const
   return {kind:'unknown'} as const
  }
  const receipt=guestlistImportReceipt(result?.data,count)
  if(receipt)return {kind:'confirmed',receipt} as const
 }catch{/* No replay: the import may have committed before transport was lost. */}
 return {kind:'unknown'} as const
}
