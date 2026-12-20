import {withRequestDeadline} from '../request-deadline.ts'

export type StaffTaskAttachment={id:string;task_id:string;storage_path:string}
type Result={data:unknown;error:unknown}

export async function readStaffTaskAttachments(
 taskIds:readonly string[], read:(signal:AbortSignal)=>PromiseLike<Result>, signal?:AbortSignal, timeoutMs=3500,
):Promise<StaffTaskAttachment[]>{
 if(!taskIds.length)return []
 const requested=new Set(taskIds)
 const result=await withRequestDeadline(timeoutMs,read,signal)
 if(result.error!==null||!Array.isArray(result.data))throw Error('Task attachments unavailable')
 const seen=new Set<string>()
 for(const row of result.data){
  if(!row||typeof row.id!=='string'||!row.id||seen.has(row.id)||!requested.has(row.task_id)||
   typeof row.storage_path!=='string'||!row.storage_path.trim())throw Error('Invalid task attachments')
  seen.add(row.id)
 }
 return result.data
}
