import {withRequestDeadline} from './request-deadline.ts'

type OwnedRow = {id:string;user_id:string}
type ReadResult<T> = {data:T[]|null;error:unknown}
type Read<T> = (signal:AbortSignal)=>PromiseLike<ReadResult<T>>

function verifiedRows<T extends OwnedRow>(result:ReadResult<T>,userId:string):T[]{
 if(result.error||!Array.isArray(result.data))throw new Error('Equipment status unavailable')
 const seen=new Set<string>()
 for(const row of result.data){
  if(!row||row.user_id!==userId||typeof row.id!=='string'||!row.id||seen.has(row.id))throw new Error('Equipment status unavailable')
  seen.add(row.id)
 }
 return result.data
}

export function loadStaffEquipmentStatus<I extends OwnedRow,R extends OwnedRow>(
 userId:string,issues:Read<I>,requests:Read<R>,signal?:AbortSignal,timeoutMs=4500,
):Promise<[I[],R[]]>{
 return withRequestDeadline(timeoutMs,async deadline=>{
  const [issueRows,requestRows]=await Promise.all([issues(deadline),requests(deadline)])
  return [verifiedRows(issueRows,userId),verifiedRows(requestRows,userId)]
 },signal)
}
