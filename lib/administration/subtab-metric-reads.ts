import {withRequestDeadline} from '../request-deadline.ts'

const unavailable={data:null,count:null,error:true} as const
type Read=(signal:AbortSignal)=>PromiseLike<unknown>|unknown

/** Preserve confirmed sibling metrics even if a transport hangs or rejects.
 * Keep at most four reads active and never start queued reads after exit. */
export async function collectSubtabMetrics<const T extends readonly Read[]>(
 reads:T,parent?:AbortSignal,deadlineMs=8_000,
):Promise<{[K in keyof T]:Awaited<ReturnType<T[K]>>|typeof unavailable}>{
 const results:unknown[]=reads.map(()=>unavailable)
 let cursor=0
 try{
  await withRequestDeadline(deadlineMs,signal=>Promise.all(
   Array.from({length:Math.min(4,reads.length)},async()=>{
    while(!signal.aborted&&cursor<reads.length){
     const index=cursor++
     try{
      const value=await reads[index](signal)
      if(!signal.aborted&&value&&typeof value==='object')results[index]=value
     }catch{/* This read stays unavailable; siblings continue independently. */}
    }
   })
  ),parent)
 }catch{/* The completed, signed results remain valid; no late result is applied. */}
 return results as {[K in keyof T]:Awaited<ReturnType<T[K]>>|typeof unavailable}
}
