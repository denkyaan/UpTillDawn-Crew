import {withRequestDeadline} from "@/lib/request-deadline"
import {notFound,redirect} from "next/navigation"
import {getCurrentUser} from "@/lib/actions/auth"
import {createClient} from "@/lib/supabase/crew-server"
import {canOpenPortal,type PortalAssignment} from "@/lib/portal-access"
import {buildContractDocument} from "@/lib/administration/contract-document"
import {renderContractPrintHtml} from "@/lib/administration/contract-print"
import {contractSha256} from "@/lib/administration/contract-integrity"

export const dynamic="force-dynamic"
const unavailable=(error:string)=>Response.json({error},{status:503,headers:{"Cache-Control":"private, no-store"}})

export async function GET(request:Request,{params}:{params:Promise<{id:string;versionId:string}>}){
 const {id,versionId}=await params
 const valid=(value:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
 if(!valid(id)||!valid(versionId))notFound()
 let stage="access_unavailable"
 const observed=await withRequestDeadline(7000,async signal=>{
  const user=await getCurrentUser()
  if(signal.aborted)return {response:unavailable(stage)}
  if(!user)return {location:"/login"}
  if((!user.approved||user.account_blocked)&&!user.isOwner)return {location:"/portals"}
  const db=await createClient()
  signal.throwIfAborted()
  if(!user.isAdmin&&!user.isOwner){
   const {data,error}=await db.rpc("upt_my_portal_assignments").retry(false).abortSignal(signal)
   if(signal.aborted||error||!Array.isArray(data))return {response:unavailable(stage)}
   if(!canOpenPortal("administration",data as PortalAssignment[],{approved:user.approved,blocked:Boolean(user.account_blocked)}))
    return {location:"/portals"}
  }
  stage="contract_read_unavailable"
  const {data:version,error}=await db.from("admin_artist_agreement_versions")
   .select("id,version_number,snapshot,approved_at").eq("id",versionId).eq("booking_id",id).retry(false).abortSignal(signal).maybeSingle()
  if(signal.aborted||(error&&error.code!=="42501"))return {response:unavailable(stage)}
  if(error||!version?.approved_at||version.id!==versionId.toLowerCase())return {missing:true}
  return {version,approvedAt:version.approved_at}
 },request.signal).catch(()=>({response:unavailable(stage)}))
 if("location" in observed&&observed.location)redirect(observed.location)
 if("response" in observed&&observed.response)return observed.response
 if(!("version" in observed)||!observed.version)notFound()
 const version=observed.version
 if(!Number.isSafeInteger(version.version_number)||version.version_number<1)return unavailable(stage)
 const snapshot=version.snapshot
 if(!snapshot||typeof snapshot!=="object"||Array.isArray(snapshot))notFound()
 const values=snapshot as Record<string,unknown>
 const str=(key:string)=>typeof values[key]==="string"?values[key] as string:""
 const terms={
  payment:str("agreement_payment_terms"),
  cancellation:str("agreement_cancellation_terms"),
  liability:str("agreement_liability_terms"),
  governing_law:str("agreement_governing_law")
 }
 if(Object.values(terms).some(value=>!value.trim()))notFound()
 const fee=typeof values.fee_amount==="number"?values.fee_amount:null
 if(fee!==null)terms.payment+="\nAgreed fee: "+fee+" "+str("currency")
 try{
  const doc=buildContractDocument({
   documentId:version.id,documentType:"artist",version:version.version_number,
   eventName:str("event_name"),eventDate:str("event_start_at"),
   issuer:{name:"Up Till Dawn",email:process.env.CONTRACT_ISSUER_EMAIL??"contracts@uptilldawn.be"},
   recipient:{name:str("agency_name"),email:str("agency_email")},
   terms,approvedAt:observed.approvedAt
  })
  const digest=await contractSha256(doc)
  const html=renderContractPrintHtml(doc)
  return new Response(html,{headers:{
   "Content-Type":"text/html; charset=utf-8",
   "Cache-Control":"private, no-store",
   "Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
   "X-Content-Type-Options":"nosniff",
   "X-Contract-SHA256":digest,
   "Content-Disposition":'inline; filename="agreement-'+version.version_number+'.html"'
  }})
 }catch{notFound()}
}
