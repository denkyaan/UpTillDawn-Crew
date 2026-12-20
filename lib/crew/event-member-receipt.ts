import {PlatformOperationFailure} from '../administration/platform-operation-receipts.ts'
import {withRequestDeadline} from '../request-deadline.ts'

export const eventMemberReceiptFields='event_id,user_id,event_role' as const
export type EventMemberWrite={event_id:string;user_id:string;event_role:'admin'|'responsible_lead'|'employee'}

export function eventMemberRole(role:unknown):EventMemberWrite['event_role']{
 return role==='responsible_lead'?'responsible_lead':role==='admin'?'admin':'employee'
}

/** A missing transport acknowledgement is not proof of rollback. Require a
 * complete exact set, and do not replay the write to check its outcome. */
export async function confirmEventMemberWrite(
 expected:readonly EventMemberWrite[],send:(signal:AbortSignal)=>PromiseLike<{data?:unknown;error?:unknown}>,
 parent?:AbortSignal,timeout=8000,
){
 let receipt
 try{receipt=await withRequestDeadline(timeout,send,parent)}
 catch{throw new PlatformOperationFailure('unknown')}
 const code=(receipt?.error as {code?:unknown}|null)?.code
 if(typeof code==='string'&&['P0001','22023','23503','23505','23514','42501'].includes(code))
  throw new PlatformOperationFailure('rejected')
 const rows=receipt?.data
 if(receipt?.error!==null||!Array.isArray(rows)||rows.length!==expected.length)
  throw new PlatformOperationFailure('unknown')
 const remaining=new Map(expected.map(row=>[row.user_id.toLowerCase(),row]))
 for(const row of rows){
  const key=typeof row?.user_id==='string'?row.user_id.toLowerCase():null
  const matching=key?remaining.get(key):undefined
  if(!key||!matching||typeof row.event_id!=='string'||row.event_id.toLowerCase()!==matching.event_id.toLowerCase()||
   row.event_role!==matching.event_role)throw new PlatformOperationFailure('unknown')
  remaining.delete(key)
 }
 if(remaining.size!==0)throw new PlatformOperationFailure('unknown')
}
