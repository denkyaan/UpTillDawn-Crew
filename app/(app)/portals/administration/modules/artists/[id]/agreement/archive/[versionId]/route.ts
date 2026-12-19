import {withRequestDeadline} from "@/lib/request-deadline"
import {notFound,redirect} from "next/navigation"
import {getCurrentUser} from "@/lib/actions/auth"
import {createClient} from "@/lib/supabase/crew-server"
import {canOpenPortal,type PortalAssignment} from "@/lib/portal-access"
import {downloadContractArchive} from "@/lib/administration/contract-archive-server"
import {isContractArchivePath,contractArchiveDownloadError} from "@/lib/administration/contract-archive"

export const dynamic="force-dynamic"
const unavailable=(error:string)=>Response.json({error},{status:503,headers:{"Cache-Control":"private, no-store"}})

/** Read an approved DJ contract from the private archive; no public object URL. */
export async function GET(request:Request,{params}:{params:Promise<{id:string;versionId:string}>}){
 const {id,versionId}=await params
 const valid=(value:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
 if(!valid(id)||!valid(versionId))notFound()
 const accessError="access_unavailable"
 let stage=accessError
 const observed=await withRequestDeadline(7000,async signal=>{
  const user=await getCurrentUser()
  if(signal.aborted)return {response:unavailable(accessError)}
  if(!user)return {location:"/login"}
  if((!user.approved||user.account_blocked)&&!user.isOwner)return {location:"/portals"}
  const db=await createClient()
  if(signal.aborted)return {response:unavailable(accessError)}
  if(!user.isAdmin&&!user.isOwner){
   const {data,error}=await db.rpc("upt_my_portal_assignments").retry(false).abortSignal(signal)
   if(signal.aborted||error||!Array.isArray(data))return {response:unavailable(accessError)}
   if(!canOpenPortal("administration",data as PortalAssignment[],{approved:user.approved,blocked:Boolean(user.account_blocked)}))
    return {location:"/portals"}
  }
  stage="contract_read_unavailable"
  const {data:version,error}=await db.from("admin_artist_agreement_versions")
   .select("id,version_number,approved_at").eq("id",versionId).eq("booking_id",id).retry(false).abortSignal(signal).maybeSingle()
  if(signal.aborted||(error&&error.code!=="42501"))return {response:unavailable(stage)}
  if(error||!version?.approved_at||version.id!==versionId.toLowerCase())return {missing:true}
  if(!Number.isSafeInteger(version.version_number)||version.version_number<1)return {response:unavailable(stage)}
  const path=new URL(request.url).searchParams.get("path")
  const prefix="artist/"+versionId+"/v"+version.version_number+"/"
  if(!path||!isContractArchivePath(path)||!path.startsWith(prefix)||!path.endsWith(".pdf"))return {missing:true}
  try{
   const bytes=await downloadContractArchive(path,db,signal)
   if(signal.aborted)return {response:unavailable(stage)}
   return {response:new Response(new Blob([bytes],{type:"application/pdf"}),{headers:{
    "Content-Type":"application/pdf",
    "Content-Disposition":'attachment; filename="agreement-'+version.version_number+'.pdf"',
    "Cache-Control":"private, no-store",
    "X-Content-Type-Options":"nosniff"
   }})}
  }catch(error){return {response:contractArchiveDownloadError(error)}}
 },request.signal).catch(()=>({response:unavailable(stage)}))
 if("location" in observed&&observed.location)redirect(observed.location)
 if("response" in observed&&observed.response)return observed.response
 notFound()
}
