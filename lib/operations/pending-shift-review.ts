import {withRequestDeadline} from "../request-deadline.ts"

type ReviewPage<Row>={data:Row[]|null;error:unknown}
type ReviewLoader<Row>=(from:number,to:number,signal:AbortSignal)=>PromiseLike<ReviewPage<Row>>
const pageSize=100
const maxPages=4
const unavailable=()=>({data:[],unavailable:true,hasMore:false})

/** Page only pending work, oldest first. Count the sentinel only after the
 * last full page; a truncated result must never be shown as the complete queue. */
export async function pendingShiftReviews<Row extends {id:string}>(
 load:ReviewLoader<Row>,
 timeoutMs=3400,
 parent?:AbortSignal,
){
 try{
  return await withRequestDeadline(timeoutMs,async signal=>{
   const rows=new Map<string,Row>()
   // The last permitted page always returns, with one optional overflow row.
   for(let page=0;;page++){
    if(signal.aborted)return unavailable()
    const from=page*pageSize
    const last=page===maxPages-1
    const result=await load(from,from+pageSize-(last?0:1),signal)
    signal.throwIfAborted()
    if(result?.error!==null||!Array.isArray(result?.data)||result.data.length>pageSize+(last?1:0))return unavailable()
    for(const row of result.data){
     if(!row||typeof row.id!=="string"||!row.id||rows.has(row.id))return unavailable()
     rows.set(row.id,row)
    }
    if(result.data.length<pageSize||last)
     return {data:[...rows.values()].slice(0,pageSize*maxPages),unavailable:false,hasMore:result.data.length>pageSize}
   }
  },parent)
 }catch{return unavailable()}
}

/** Both scoped queues are required. Stop the remaining signed reads when one cannot be confirmed. */
export async function pendingShiftReviewPair<Arrival extends {id:string},Departure extends {id:string}>(
 arrivals:ReviewLoader<Arrival>,departures:ReviewLoader<Departure>,timeoutMs=3400,
){
 const controller=new AbortController()
 const read=async<Row extends {id:string}>(load:ReviewLoader<Row>)=>{
  const result=await pendingShiftReviews(load,timeoutMs,controller.signal)
  if(result.unavailable)controller.abort()
  return result
 }
 return Promise.all([read(arrivals),read(departures)])
}
