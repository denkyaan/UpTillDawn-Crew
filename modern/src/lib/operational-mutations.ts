import {verifyOwnSession,requireUuid,MIGRATION_WRITES_ENABLED} from "./operational-writes"
import {supabase} from "./supabase"
import {normalizeShiftDeclineReason} from "../shared/shift-response"
import {requestQueryOnce,withRequestDeadline,type CancellableQuery} from "../../../lib/request-deadline.ts"

async function confirmCrewDecision(
 run:()=>CancellableQuery<{data:unknown;error:unknown}>,failure:string,
):Promise<void>{
 const receipt=await withRequestDeadline(7000,signal=>requestQueryOnce(run(),signal)).catch(()=>null)
 if(receipt?.error!==null||receipt.data!==null)throw new Error(failure)
}

// Migration feature gate remains OFF. Supabase existing SECURITY DEFINER RPCs
// independently enforce live actor, assignments, shift windows and approvals.
export async function acknowledgeOwnBriefing(id:string):Promise<void>{
 requireUuid(id);await verifyOwnSession()
 await confirmCrewDecision(()=>supabase().rpc("upt_acknowledge_briefing",{p_briefing:id}),"briefing_rejected")
}
export async function confirmOwnShift(id:string):Promise<void>{
 requireUuid(id);await verifyOwnSession()
 await confirmCrewDecision(()=>supabase().rpc("upt_confirm_shift",{p_shift:id}),"shift_confirmation_rejected")
}
// The existing function enforces auth.uid() = assigned shift user, start
// window, active-hours rules and an immutable audit event. No client UPDATE.
export async function declineOwnShift(id:string,reason:string):Promise<void>{
 requireUuid(id)
 const clean=normalizeShiftDeclineReason(reason)
 await verifyOwnSession()
 await confirmCrewDecision(()=>supabase().rpc("upt_respond_shift",{
  p_shift:id,p_response:"declined",p_reason:clean
 }),"shift_decline_rejected")
}
export async function acknowledgeAllowedIncident(id:string):Promise<void>{
 requireUuid(id);await verifyOwnSession()
 await confirmCrewDecision(()=>supabase().rpc("upt_acknowledge_incident",{p_incident:id}),"incident_acknowledgement_rejected")
}
export function writesAvailable(){return MIGRATION_WRITES_ENABLED}
