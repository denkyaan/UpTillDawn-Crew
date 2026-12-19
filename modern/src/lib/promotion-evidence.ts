import {withRequestDeadline} from "../../../lib/request-deadline"
import {supabase} from "./supabase"
import {verifyOwnSession,requireUuid} from "./operational-writes"
import {validReviewReason,type EvidenceVerdict} from "../shared/approval-validation"

export type EvidenceStatus="pending"|EvidenceVerdict
export type Evidence={id:string;assignment_id:string;verification_status:EvidenceStatus;submitted_at:string;verified_at:string|null}
const timestamp=(value:unknown):value is string=>typeof value==="string"&&Number.isFinite(Date.parse(value))
function verifiedEvidenceList(data:unknown,error:unknown,message:string):Evidence[]{
 if(error||!Array.isArray(data)||data.length>80)throw new Error(message)
 const ids=new Set<string>()
 return data.map(value=>{
  if(!value||typeof value!=="object"||Array.isArray(value))throw new Error(message)
  const {id,assignment_id,verification_status,submitted_at,verified_at}=value as Record<string,unknown>
  if(typeof id!=="string"||typeof assignment_id!=="string"||
     (verification_status!=="pending"&&verification_status!=="verified"&&verification_status!=="rejected"&&verification_status!=="inconclusive")||
     !timestamp(submitted_at)||(verified_at!==null&&!timestamp(verified_at)))throw new Error(message)
  try{requireUuid(id);requireUuid(assignment_id)}catch{throw new Error(message)}
  const normalized=id.toLowerCase()
  if(ids.has(normalized))throw new Error(message)
  ids.add(normalized)
  return {id,assignment_id,verification_status,submitted_at,verified_at}
 })
}
export async function adminPromotionEvidence(signal:AbortSignal):Promise<Evidence[]>{
 // Only admin may see another user's evidence through the existing RLS policy.
 const {data,error}=await supabase().from("promotion_evidence")
  .select("id,assignment_id,verification_status,submitted_at,verified_at")
  .order("submitted_at",{ascending:false}).limit(80).abortSignal(signal)
 return verifiedEvidenceList(data,error,"promotion_evidence_review_unavailable")
}
export async function reviewPromotionEvidence(id:string,verdict:EvidenceVerdict,reason:string):Promise<void>{
 requireUuid(id)
 if(!["verified","rejected","inconclusive"].includes(verdict))throw new Error("invalid_verdict")
 const clean=validReviewReason(reason)
 await verifyOwnSession()
 try{
  const result=await withRequestDeadline(8000,()=>supabase().rpc("upt_admin_review_promotion_evidence",{
   p_evidence:id,p_status:verdict,p_details:clean
  }))
  if(result.error!==null||result.data!==null)throw new Error("evidence_review_unconfirmed")
 }catch{throw new Error("evidence_review_unconfirmed")}
}
