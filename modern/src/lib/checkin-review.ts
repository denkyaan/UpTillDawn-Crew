import {requestQueryOnce,withRequestDeadline,type CancellableQuery} from "../../../lib/request-deadline.ts"
import {supabase} from "./supabase"
import {requireUuid,verifyOwnSession} from "./operational-writes"
import {validateCheckinDecision} from "../shared/approval-validation"
export type PendingCheckin={id:string;user_id:string;event_id:string;workplace_id:string|null;
 requested_at:string|null;reviewer_kind:string|null;early_reason:string|null;type:string|null}
const reviewLimit=60
const reviewId=(value:unknown):value is string=>typeof value==="string"&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
const optionalText=(value:unknown)=>value===null||typeof value==="string"
function confirmedReviewRows<T extends PendingCheckout>(receipt:{data:unknown;error:unknown}|null,eventId:string|null,checkin:boolean,failure:string):T[]{
 if(receipt?.error!==null||!Array.isArray(receipt.data)||receipt.data.length>reviewLimit)throw new Error(failure)
 const seen=new Set<string>()
 for(const row of receipt.data){
  if(!row||!reviewId(row.id)||!reviewId(row.user_id)||!reviewId(row.event_id)||
     (eventId!==null&&row.event_id.toLowerCase()!==eventId.toLowerCase())||
     (row.workplace_id!==null&&!reviewId(row.workplace_id))||
     !optionalText(row.requested_at)||!optionalText(row.reviewer_kind)||
     (checkin&&(!optionalText(row.early_reason)||!optionalText(row.type))))throw new Error(failure)
  const key=row.id.toLowerCase()
  if(seen.has(key))throw new Error(failure)
  seen.add(key)
 }
 return receipt.data as T[]
}
export async function pendingReviewCheckins(eventId:string|null,signal:AbortSignal):Promise<PendingCheckin[]>{
 let query=supabase().from("check_ins")
  .select("id,user_id,event_id,workplace_id,requested_at,reviewer_kind,early_reason,type")
  .eq("status","pending")
  .order("created_at",{ascending:false}).limit(reviewLimit)
 if(eventId)query=query.eq("event_id",requireUuid(eventId))
 const result=await withRequestDeadline(5000,readSignal=>requestQueryOnce(query,readSignal),signal).catch(()=>null)
 return confirmedReviewRows<PendingCheckin>(result,eventId,true,"pending_checkins_unavailable")
}
export type PendingCheckout={id:string;user_id:string;event_id:string;workplace_id:string|null;
 requested_at:string|null;reviewer_kind:string|null}
export async function pendingReviewCheckouts(eventId:string|null,signal:AbortSignal):Promise<PendingCheckout[]>{
 let query=supabase().from("check_outs")
  .select("id,user_id,event_id,workplace_id,requested_at,reviewer_kind")
  .eq("status","pending").order("requested_at",{ascending:false}).limit(reviewLimit)
 if(eventId)query=query.eq("event_id",requireUuid(eventId))
 const result=await withRequestDeadline(5000,readSignal=>requestQueryOnce(query,readSignal),signal).catch(()=>null)
 return confirmedReviewRows<PendingCheckout>(result,eventId,false,"pending_checkouts_unavailable")
}
// The authoritative SQL returns the exact selected attendance ID, for
// either decision. A lost or unrelated reply is never an acknowledgement.
async function confirmDecision(
 id:string,approve:boolean,notes:string,error:string,
 query:(clean:string|null)=>CancellableQuery<{data:unknown;error:unknown}>,
){
 requireUuid(id)
 const clean=validateCheckinDecision(approve,notes)
 await verifyOwnSession()
 const result=await withRequestDeadline(8000,signal=>requestQueryOnce(query(clean),signal)).catch(()=>null)
 if(result?.error!==null||typeof result.data!=="string"||result.data.toLowerCase()!==id.toLowerCase())
  throw new Error(error)
}

export async function decideAllowedCheckout(id:string,approve:boolean,notes:string):Promise<void>{
 return confirmDecision(id,approve,notes,"checkout_decision_rejected",clean=>supabase().rpc("upt_decide_check_out",{
  p_check_out:id,p_approve:approve,p_notes:clean
 }))
}
export async function decideAllowedCheckin(id:string,approve:boolean,notes:string):Promise<void>{
 return confirmDecision(id,approve,notes,"checkin_decision_rejected",clean=>supabase().rpc("upt_decide_check_in",{
  p_check_in:id,p_approve:approve,p_notes:clean
 }))
}
