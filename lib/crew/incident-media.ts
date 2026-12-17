import {withRequestDeadline} from '../request-deadline.ts'

type SignedIncidentPhoto={path?:string|null;signedUrl?:string|null;error?:string|null}

/** Keep unrelated incident text and confirmed photos available during partial storage outages. */
export async function readIncidentMedia(
 paths:readonly string[],
 sign:(paths:string[],seconds:number)=>PromiseLike<{data:SignedIncidentPhoto[]|null;error:unknown}>,
 budgetMs=4200,
){
 const urls=new Map<string,string>()
 await withRequestDeadline(budgetMs,async signal=>{
  for(let offset=0;offset<paths.length&&!signal.aborted;offset+=50){
   const batch=paths.slice(offset,offset+50)
   try{
    const {data,error}=await sign(batch,300)
    if(signal.aborted||error||!Array.isArray(data))continue
    for(const entry of data)
     if(!entry?.error&&entry?.path&&entry.signedUrl&&batch.includes(entry.path))urls.set(entry.path,entry.signedUrl)
   }catch{/* Another batch can still succeed. */}
  }
 }).catch(()=>{})
 return {urls,incomplete:urls.size!==paths.length}
}
