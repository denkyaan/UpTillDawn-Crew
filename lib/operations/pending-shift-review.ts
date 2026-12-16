import {withRequestDeadline} from "../request-deadline.ts"

type ReviewPage<Row>={data:Row[]|null;error:unknown}
const pageSize=100
const maxPages=4
const unavailable=()=>({data:[],unavailable:true,hasMore:false})

/** Page only pending work, oldest first. Count the sentinel only after the
 * last full page; a truncated result must never be shown as the complete queue. */
export async function pendingShiftReviews<Row extends {id:string}>(
 load:(from:number,to:number,signal:AbortSignal)=>PromiseLike<ReviewPage<Row>>,
 timeoutMs=3400,
){
 try{
  return await withRequestDeadline(timeoutMs,async signal=>{
   const rows=new Map<string,Row>()
   for(let page=0;page<maxPages;page++){
    if(signal.aborted)return unavailable()
    const from=page*pageSize
    const last=page===maxPages-1
    const result=await load(from,from+pageSize-(last?0:1),signal)
    if(result?.error||!Array.isArray(result?.data)||result.data.length>pageSize+(last?1:0))return unavailable()
    for(const row of result.data){
     if(!row||typeof row.id!=="string"||!row.id||rows.has(row.id))return unavailable()
     rows.set(row.id,row)
    }
    if(result.data.length<pageSize||last)
     return {data:[...rows.values()].slice(0,pageSize*maxPages),unavailable:false,hasMore:result.data.length>pageSize}
   }
   return unavailable()
  })
 }catch{return unavailable()}
}
