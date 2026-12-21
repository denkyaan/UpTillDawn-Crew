import {postgresJsonTimestamp} from "@/lib/postgres-json-timestamp"
import {artistAgreementWriteReceipt} from "@/lib/administration/artist-agreement-write-receipt"
import {observeArtistSigningHistory} from "@/lib/administration/artist-signing-history"
import {completeArtistAgreementTerms,confirmedArtistSnapshotSources,parseArtistAgreementTerms,artistAgreementField,artistAgreementFee} from "@/lib/administration/artist-agreement-snapshot"
import {ArtistAgreementSnapshotForm} from "@/components/administration/artist-agreement-snapshot-form"
import {isBookingNotesStatus} from "@/lib/administration/booking-notes-status"
import {requestQueryOnce,withRequestDeadline} from "@/lib/request-deadline"
import {eventArtistFormEvent,eventArtistId,eventArtistContextField,eventArtistWorkspacePath} from "@/lib/events/event-artist-workspace"
import {AdministrationUnavailable} from "@/components/administration/administration-unavailable"
import Link from "next/link"
import {SigningStatusCheck} from "@/components/administration/signing-status-check"
import { revalidatePath } from "next/cache"
import { notFound, redirect } from "next/navigation"
import { getCurrentUser } from "@/lib/actions/auth"
import { createClient } from "@/lib/supabase/crew-server"
import { canOpenPortal, isPortalAssignment, type PortalAssignment } from "@/lib/portal-access"
import { requestUiLocale } from "@/lib/server-locale"
import { checkSigningConnection, signingDispatchEnabled } from "@/lib/administration/documenso"
import { refreshContractSigningStatus } from "@/lib/administration/contract-signing-refresh"
import { createApprovedArtistVersionVerifier, type ApprovedArtistVersionReader } from "@/lib/administration/contract-approval-verifier"

export const dynamic="force-dynamic"
async function verifiedAdminEvent(form:FormData,db:Awaited<ReturnType<typeof createClient>>,user:NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>,bookingId:string,signal?:AbortSignal){
 const event=eventArtistFormEvent(form)
 if(!event)return null
 if(!user.realIsAdmin&&!user.isOwner)throw new Error("Admin event workspace required")
 const query=db.from("admin_artist_bookings").select("id,event_id").eq("id",bookingId).eq("event_id",event)
 const {data,error}=await (signal?query.retry(false).abortSignal(signal):query).maybeSingle()
 signal?.throwIfAborted()
 if(error!==null)throw new Error("Agreement unavailable")
 if(data?.id!==bookingId||data.event_id!==event)throw new Error("Booking not found in this event")
 return event
}
async function saveTerms(form:FormData){
 "use server"
 const terms=parseArtistAgreementTerms(form)
 if(!terms.ok){
  if(terms.reason==="booking")notFound()
  if(terms.reason==="revision")throw Error("Agreement terms revision required")
  if(terms.reason==="length")throw Error("Agreement condition is too long")
  throw Error("Agreement conditions must be submitted as text")
 }
 const {id,revision,values}=terms
 const {db,adminEvent}=await withRequestDeadline(7000,async signal=>{
  const user=await getCurrentUser()
  signal.throwIfAborted()
  if(!user)redirect("/login")
  if((!user.approved||user.account_blocked)&&!user.isOwner)redirect("/portals")
  const db=await createClient()
  signal.throwIfAborted()
  if(!user.isAdmin&&!user.isOwner){
   const {data,error}=await db.rpc("upt_my_portal_assignments").retry(false).abortSignal(signal)
   signal.throwIfAborted()
   const grants:unknown=data
   if(error||!Array.isArray(grants)||!grants.every(isPortalAssignment))
    throw Error("Administration access temporarily unavailable")
   if(!canOpenPortal("administration",grants,{approved:user.approved,blocked:Boolean(user.account_blocked)}))redirect("/portals")
  }
  return {db,adminEvent:await verifiedAdminEvent(form,db,user,id,signal)}
 })
 const reply=await withRequestDeadline(6000,signal=>{
  const update=db.from("admin_artist_bookings").update({...values,updated_at:new Date(Math.max(Date.now(),revision.instant+1)).toISOString()})
   .eq("id",id).eq("updated_at",revision.value).in("status",["enquiry","negotiating"])
  return (adminEvent?update.eq("event_id",adminEvent):update).select("id").retry(false).abortSignal(signal).maybeSingle()
 })
 const receipt=artistAgreementWriteReceipt(reply,()=>reply.data?.id===id,data=>data===null)
 if(receipt==="unconfirmed")throw new Error("Agreement terms save was not confirmed; check the current terms before retrying")
 if(receipt==="rejected")throw new Error("Agreement terms cannot be changed for this booking")
 revalidatePath(base+"/"+id+"/agreement")
 redirect(adminEvent?eventArtistWorkspacePath(adminEvent,{view:"agreement",bookingId:id}):base+"/"+id+"/agreement")
}
async function snapshotAgreement(form:FormData){
 "use server"
 const id=(artistAgreementField(form,"id")??"")
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))notFound()
 const {db,adminEvent,nextVersion,snapshot}=await withRequestDeadline(7000,async signal=>{
  const user=await getCurrentUser()
  signal.throwIfAborted()
  if(!user)redirect("/login")
  if((!user.approved||user.account_blocked)&&!user.isOwner)redirect("/portals")
  const db=await createClient()
  signal.throwIfAborted()
  if(!user.isAdmin&&!user.isOwner){
   const {data,error}=await db.rpc("upt_my_portal_assignments").retry(false).abortSignal(signal)
   signal.throwIfAborted()
   if(error)throw Error("Administration access temporarily unavailable")
   if(!canOpenPortal("administration",(data??[]) as PortalAssignment[],{approved:user.approved,blocked:Boolean(user.account_blocked)}))redirect("/portals")
  }
  const adminEvent=await verifiedAdminEvent(form,db,user,id,signal)
  const bookingQuery=db.from("admin_artist_bookings").select("id,artist_name,status,event_id,agency_contact_id,performance_at,fee_amount,currency,rider_notes,agreement_payment_terms,agreement_cancellation_terms,agreement_liability_terms,agreement_governing_law").eq("id",id)
  const {data:booking,error}=await (adminEvent?bookingQuery.eq("event_id",adminEvent):bookingQuery).retry(false).abortSignal(signal).single()
  signal.throwIfAborted()
  if(error!==null||booking?.id!==id||(adminEvent&&booking.event_id!==adminEvent)||!isBookingNotesStatus(booking.status)||booking.status==="cancelled")throw new Error("Agreement unavailable")
  if(!completeArtistAgreementTerms(booking))throw new Error("Complete agreement terms first")
  const [agency,event,latest]=await Promise.all([
   db.from("admin_counterparties").select("id,name,email").eq("id",booking.agency_contact_id!).retry(false).abortSignal(signal).maybeSingle(),
   db.from("events").select("id,name,start_at").eq("id",booking.event_id!).retry(false).abortSignal(signal).maybeSingle(),
   db.from("admin_artist_agreement_versions").select("booking_id,version_number").eq("booking_id",id).order("version_number",{ascending:false}).limit(1).retry(false).abortSignal(signal).maybeSingle(),
  ])
  signal.throwIfAborted()
  const confirmed=confirmedArtistSnapshotSources(booking,agency,event,latest)
  if(!confirmed)throw new Error("Unable to verify the contract parties, event dates or previous version")
  const snapshot={...booking,...confirmed.fields}
  return {db,adminEvent,nextVersion:confirmed.version,snapshot}
 })
 const reply=await withRequestDeadline(7000,signal=>db.from("admin_artist_agreement_versions")
  .insert({booking_id:id,version_number:nextVersion,snapshot}).select("id,booking_id,version_number").retry(false).abortSignal(signal).maybeSingle())
 const created=reply.data
 const receipt=artistAgreementWriteReceipt(reply,()=>!!created&&!!eventArtistId(created.id)&&
  created.booking_id===id&&created.version_number===nextVersion)
 if(receipt==="unconfirmed")throw new Error("Agreement save was not confirmed; check the versions before retrying")
 if(receipt==="rejected")throw new Error("Agreement version could not be saved")
 revalidatePath(base+"/"+id+"/agreement")
 redirect(adminEvent?eventArtistWorkspacePath(adminEvent,{view:"agreement",bookingId:id}):base+"/"+id+"/agreement")
}
async function approveAgreement(form:FormData){
 "use server"
 const id=(artistAgreementField(form,"id")??"")
 const versionId=(artistAgreementField(form,"version_id")??"")
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
 if(!uuid.test(id)||!uuid.test(versionId))notFound()
 const {db,user,adminEvent}=await withRequestDeadline(7000,async signal=>{
  const user=await getCurrentUser()
  signal.throwIfAborted()
  if(!user)redirect("/login")
  if(!user.realIsAdmin&&!user.isOwner)redirect("/portals")
  if((!user.approved||user.account_blocked)&&!user.isOwner)redirect("/portals")
  const db=await createClient()
  signal.throwIfAborted()
  if(!user.isAdmin&&!user.isOwner){
   const {data,error}=await db.rpc("upt_my_portal_assignments").retry(false).abortSignal(signal)
   signal.throwIfAborted()
   if(error)throw Error("Administration access temporarily unavailable")
   if(!canOpenPortal("administration",(data??[]) as PortalAssignment[],{approved:user.approved,blocked:Boolean(user.account_blocked)}))redirect("/portals")
  }
  const adminEvent=await verifiedAdminEvent(form,db,user,id,signal)
  const {data:version,error:readError}=await db.from("admin_artist_agreement_versions").select("id,created_by,approved_at").eq("id",versionId).eq("booking_id",id).retry(false).abortSignal(signal).maybeSingle()
  signal.throwIfAborted()
  if(readError!==null)throw new Error("Agreement unavailable")
  if(version?.id!==versionId||!version.created_by||version.approved_at||version.created_by===user.id)throw new Error("Approval requires a different authorized user")
  return {db,user,adminEvent}
 })
 const {data,error}=await withRequestDeadline(7000,signal=>db.from("admin_artist_agreement_versions")
  .update({approved_by:user.id,approved_at:new Date().toISOString()}).eq("id",versionId).eq("booking_id",id)
  .is("approved_at",null).select("id").retry(false).abortSignal(signal).maybeSingle())
 if(error!==null||data?.id!==versionId)throw new Error("Agreement approval was not confirmed")
 revalidatePath(base+"/"+id+"/agreement")
 redirect(adminEvent?eventArtistWorkspacePath(adminEvent,{view:"agreement",bookingId:id}):base+"/"+id+"/agreement")
}
async function prepareSignature(form:FormData){
 "use server"
 const id=(artistAgreementField(form,"id")??"")
 const versionId=(artistAgreementField(form,"version_id")??"")
 const email=(artistAgreementField(form,"recipient_email")??"").trim().toLowerCase()
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(versionId))notFound()
 if(email.length>320||!email.match(/^[^\s@]+@[^\s@]+\.[^\s@]+$/))throw new Error("Invalid recipient email")
 const {db,adminEvent}=await withRequestDeadline(7000,async signal=>{
  const user=await getCurrentUser()
  signal.throwIfAborted()
  if(!user)redirect("/login")
  if((!user.approved||user.account_blocked)&&!user.isOwner)redirect("/portals")
  const db=await createClient()
  signal.throwIfAborted()
  if(!user.isAdmin&&!user.isOwner){
   const {data,error}=await db.rpc("upt_my_portal_assignments").retry(false).abortSignal(signal)
   signal.throwIfAborted()
   if(error)throw Error("Administration access temporarily unavailable")
   if(!canOpenPortal("administration",(data??[]) as PortalAssignment[],{approved:user.approved,blocked:Boolean(user.account_blocked)}))redirect("/portals")
  }
  const adminEvent=await verifiedAdminEvent(form,db,user,id,signal)
  const {data:version,error:versionError}=await db.from("admin_artist_agreement_versions").select("id,version_number,approved_at").eq("id",versionId).eq("booking_id",id).retry(false).abortSignal(signal).maybeSingle()
  signal.throwIfAborted()
  if(versionError!==null||version?.id!==versionId||!version.approved_at||!Number.isSafeInteger(version.version_number)||version.version_number<1)throw new Error("Approved agreement version required")
  const approvalVerified=await createApprovedArtistVersionVerifier(db as unknown as ApprovedArtistVersionReader,signal)({documentType:"artist",documentId:versionId,version:version.version_number,approvedAt:version.approved_at})
  signal.throwIfAborted()
  if(!approvalVerified)throw new Error("Approved agreement version verification failed")
  const bookingQuery=db.from("admin_artist_bookings").select("id,event_id,agency_contact_id,status").eq("id",id)
  const {data:booking,error:bookingError}=await (adminEvent?bookingQuery.eq("event_id",adminEvent):bookingQuery).retry(false).abortSignal(signal).maybeSingle()
  signal.throwIfAborted()
  const agencyId=eventArtistId(booking?.agency_contact_id)
  if(bookingError!==null||booking?.id!==id||(adminEvent&&booking.event_id!==adminEvent)||!agencyId||
   !["enquiry","negotiating","confirmed"].includes(booking.status))throw new Error("Booking unavailable")
  const {data:agency,error:agencyError}=await db.from("admin_counterparties").select("id,email").eq("id",agencyId).retry(false).abortSignal(signal).maybeSingle()
  signal.throwIfAborted()
  if(agencyError!==null)throw new Error("Agency contact lookup failed")
  if(agency?.id!==agencyId||typeof agency.email!=="string"||agency.email.trim().toLowerCase()!==email)throw new Error("Agency email mismatch")
  return {db,adminEvent}
 })
 const {data:created,error}=await withRequestDeadline(7000,signal=>db.from("admin_artist_agreement_signature_requests")
  .insert({agreement_version_id:versionId,recipient_email:email})
  .select("id,agreement_version_id,recipient_email,status").retry(false).abortSignal(signal).maybeSingle())
 if(error!==null||!eventArtistId(created?.id)||created?.agreement_version_id!==versionId||created.recipient_email!==email||created.status!=="prepared")
  throw new Error("Unable to prepare signature")
 revalidatePath(base+"/"+id+"/agreement")
 redirect(adminEvent?eventArtistWorkspacePath(adminEvent,{view:"agreement",bookingId:id}):base+"/"+id+"/agreement")
}
async function cancelSignaturePreparation(form:FormData){
 "use server"
 const id=(artistAgreementField(form,"id")??"")
 const requestId=(artistAgreementField(form,"request_id")??"")
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId))notFound()
 const {db,adminEvent}=await withRequestDeadline(7000,async signal=>{
  const user=await getCurrentUser()
  signal.throwIfAborted()
  if(!user)redirect("/login")
  if((!user.approved||user.account_blocked)&&!user.isOwner)redirect("/portals")
  const db=await createClient()
  signal.throwIfAborted()
  if(!user.isAdmin&&!user.isOwner){
   const {data,error}=await db.rpc("upt_my_portal_assignments").retry(false).abortSignal(signal)
   signal.throwIfAborted()
   if(error)throw Error("Administration access temporarily unavailable")
   if(!canOpenPortal("administration",(data??[]) as PortalAssignment[],{approved:user.approved,blocked:Boolean(user.account_blocked)}))redirect("/portals")
  }
  const adminEvent=await verifiedAdminEvent(form,db,user,id,signal)
  const {data:request,error:requestError}=await db.from("admin_artist_agreement_signature_requests").select("id,agreement_version_id,status").eq("id",requestId).retry(false).abortSignal(signal).maybeSingle()
  signal.throwIfAborted()
  if(requestError!==null||request?.id!==requestId||request.status!=="prepared")throw new Error("Preparation unavailable")
  const {data:version,error:versionError}=await db.from("admin_artist_agreement_versions").select("id").eq("id",request.agreement_version_id).eq("booking_id",id).retry(false).abortSignal(signal).maybeSingle()
  signal.throwIfAborted()
  if(versionError!==null)throw new Error("Preparation version lookup failed")
  if(version?.id!==request.agreement_version_id)notFound()
  return {db,adminEvent}
 })
 const {data,error}=await withRequestDeadline(7000,signal=>
  requestQueryOnce(db.rpc("upt_cancel_artist_signature_preparation",{p_request_id:requestId}),signal))
 if(error!==null||data!==true)throw new Error("Cancellation was not confirmed")
 revalidatePath(base+"/"+id+"/agreement")
 redirect(adminEvent?eventArtistWorkspacePath(adminEvent,{view:"agreement",bookingId:id}):base+"/"+id+"/agreement")
}
async function refreshSigning(form:FormData){
 "use server"
 const bookingId=(artistAgreementField(form,"booking_id")??"")
 const versionId=(artistAgreementField(form,"version_id")??"")
 const version=Number(artistAgreementField(form,"version"))
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
 if(!uuid.test(bookingId)||!uuid.test(versionId)||!Number.isSafeInteger(version)||version<1)notFound()
 return withRequestDeadline(7000,async signal=>{
  const user=await getCurrentUser()
  signal.throwIfAborted()
  if(!user)redirect("/login")
  if((!user.approved||user.account_blocked)&&!user.isOwner)redirect("/portals")
  const db=await createClient()
  signal.throwIfAborted()
  if(!user.isAdmin&&!user.isOwner){
   const {data,error}=await db.rpc("upt_my_portal_assignments").retry(false).abortSignal(signal)
   signal.throwIfAborted()
   if(error)throw Error("Administration access temporarily unavailable")
   if(!canOpenPortal("administration",(data??[]) as PortalAssignment[],{approved:user.approved,blocked:Boolean(user.account_blocked)}))redirect("/portals")
  }
  await verifiedAdminEvent(form,db,user,bookingId,signal)
  const {data:approved,error:approvalError}=await db.from("admin_artist_agreement_versions").select("id")
   .eq("id",versionId).eq("booking_id",bookingId).eq("version_number",version)
   .not("approved_at","is",null).retry(false).abortSignal(signal).maybeSingle()
  signal.throwIfAborted()
  if(approvalError||approved?.id!==versionId)throw new Error("Approved agreement version required")
  const result=await refreshContractSigningStatus({documentType:"artist",documentId:versionId,version},signal)
  return {bookingId,versionId,version,...result}
 })
}
const base="/portals/administration/modules/artists"
export default async function AgreementDraft({params}:{params:Promise<{id:string;adminArtistEvent?:string}>}){
 const {id,adminArtistEvent}=await params
 const adminEvent=eventArtistId(adminArtistEvent)
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))notFound()
 const unavailable=async()=> <AdministrationUnavailable locale={await requestUiLocale()} inAdmin={Boolean(adminEvent)}/>
 const failedRead={data:null,error:true}
 const observe=<T,>(load:(signal:AbortSignal)=>PromiseLike<T>)=>withRequestDeadline(4200,load).catch(()=>failedRead)
 const session=await withRequestDeadline(4200,async()=>({user:await getCurrentUser()})).catch(()=>null)
 if(!session)return unavailable()
 const {user}=session
 if(!user)redirect("/login")
 if((!user.approved||user.account_blocked)&&!user.isOwner)redirect("/portals")
 if(adminEvent&&!user.realIsAdmin&&!user.isOwner)notFound()
 const db=await createClient()
 if(!user.isAdmin&&!user.isOwner){
  const {data,error}=await observe(signal=>db.rpc("upt_my_portal_assignments").retry(false).abortSignal(signal))
  if(error||!Array.isArray(data)||data.some(row=>!row||typeof row.portal!=="string"))return unavailable()
  if(!canOpenPortal("administration",data as PortalAssignment[],{approved:user.approved,blocked:Boolean(user.account_blocked)}))redirect("/portals")
 }
 const bookingQuery=db.from("admin_artist_bookings").select("id,artist_name,status,event_id,agency_contact_id,performance_at,fee_amount,currency,rider_notes,agreement_payment_terms,agreement_cancellation_terms,agreement_liability_terms,agreement_governing_law,updated_at").eq("id",id)
 if(adminEvent)bookingQuery.eq("event_id",adminEvent)
 const {data:booking,error}=await observe(signal=>bookingQuery.retry(false).abortSignal(signal).maybeSingle())
 if(error!==null)return unavailable()
 if(!booking||booking.id!==id||(adminEvent&&booking.event_id!==adminEvent))notFound()
 const [eventResult,agencyResult,revisionResult]=await Promise.all([
  observe(signal=>db.from("events").select("name,start_at").eq("id",booking.event_id).retry(false).abortSignal(signal).maybeSingle()),
  booking.agency_contact_id?observe(signal=>db.from("admin_counterparties").select("name,email").eq("id",booking.agency_contact_id!).retry(false).abortSignal(signal).maybeSingle()):{data:null,error:null},
  observe(signal=>db.from("admin_artist_agreement_versions").select("id,version_number,created_at,created_by,approved_at,snapshot").eq("booking_id",id).order("version_number",{ascending:false}).limit(20).retry(false).abortSignal(signal)),
 ])
 if(eventResult.error!==null||agencyResult.error!==null||revisionResult.error!==null||!Array.isArray(revisionResult.data))return unavailable()
 const versions=revisionResult.data
 const observedVersionIds=new Set<string>(),observedVersionNumbers=new Set<number>()
 for(const version of versions){
  const versionId=eventArtistId(version?.id)
  if(!versionId||!Number.isSafeInteger(version.version_number)||version.version_number<1||
   observedVersionIds.has(versionId)||observedVersionNumbers.has(version.version_number))return unavailable()
  observedVersionIds.add(versionId)
  observedVersionNumbers.add(version.version_number)
 }
 const versionIds=versions.map(v=>v.id)
 const [signatureResult,ledgerResult]=versionIds.length?await Promise.all([
  observe(signal=>db.from("admin_artist_agreement_signature_requests").select("id,agreement_version_id,recipient_email,created_at,status")
   .in("agreement_version_id",versionIds).order("created_at",{ascending:false}).limit(30).retry(false).abortSignal(signal)),
  observe(signal=>db.from("administration_contract_signing_requests" as never).select("document_id,document_version,status,envelope_id,signed_pdf_path")
   .eq("document_type","artist").in("document_id",versionIds).retry(false).abortSignal(signal)),
 ]):[{data:[],error:null},{data:[],error:null}]
 const isDate=(value:unknown):value is string=>postgresJsonTimestamp(value)!==null
 const hasText=(value:unknown):value is string=>typeof value==="string"&&Boolean(value.trim())
 const isEmail=(value:unknown):value is string=>hasText(value)&&value.trim().length<=320&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
 const approvedById=new Map(versions.filter(v=>isDate(v.approved_at)&&Number.isSafeInteger(v.version_number)&&v.version_number>0)
  .map(v=>[v.id,v.version_number]))
 const signatureList=signatureResult.error===null&&Array.isArray(signatureResult.data)?signatureResult.data:null
 const signatureRequests=signatureList?.filter(r=>eventArtistId(r?.id)&&approvedById.has(r.agreement_version_id)&&
  isEmail(r.recipient_email)&&isDate(r.created_at)&&(r.status==="prepared"||r.status==="cancelled"))??[]
 const signingHistory=observeArtistSigningHistory(ledgerResult,approvedById)
 const signingHistoryIncomplete=signatureList?.length!==signatureRequests.length||signingHistory.incomplete
 // Signing readiness is supplementary: the confirmed internal agreement
 // remains usable when the status endpoint fails.
 const [signingConnection,locale]=await Promise.all([
  checkSigningConnection().catch(()=>null),
  requestUiLocale(),
 ])
 const canDispatch=signingDispatchEnabled()
 const signingCopy=({
  nl:{certificateMissing:"Ondertekening niet beschikbaar: het certificaat is nog niet klaar.",certificateUnknown:"De server is bereikbaar, maar het certificaat kon niet worden gecontroleerd.",unreachable:"De ondertekeningsserver kon niet worden bereikt.",reload:"Ondertekenstatus opnieuw controleren"},
  fr:{certificateMissing:"Signature indisponible : le certificat n’est pas encore prêt.",certificateUnknown:"Le serveur répond, mais le certificat n’a pas pu être vérifié.",unreachable:"Le serveur de signature n’a pas pu être joint.",reload:"Vérifier à nouveau le statut de signature"},
  en:{certificateMissing:"Signing is unavailable: the certificate is not ready.",certificateUnknown:"The server responded, but the certificate could not be verified.",unreachable:"The signing server could not be reached.",reload:"Check signing readiness again"},
  de:{certificateMissing:"Signieren ist nicht verfügbar: Das Zertifikat ist noch nicht bereit.",certificateUnknown:"Der Server antwortet, aber das Zertifikat konnte nicht geprüft werden.",unreachable:"Der Signaturserver war nicht erreichbar.",reload:"Signaturstatus erneut prüfen"},
 } as const)[locale]
 const signingCheckIssue=signingConnection?.configured===true&&signingConnection.certificateReady===false
  ?signingConnection.healthy===true
   ?signingConnection.reason==="certificate_unverified"?signingCopy.certificateUnknown:
    signingConnection.reason==="certificate_missing"?signingCopy.certificateMissing:null
   :signingConnection.healthy===false&&signingConnection.reason==="unreachable"?signingCopy.unreachable:null
  :null
 const showSigningConnectionRetry=typeof signingConnection?.configured!=="boolean"||
  (signingConnection.configured&&(signingConnection.healthy!==true||signingConnection.certificateReady!==true))
 const copy=({
  nl:{back:"Terug naar boeking",title:"Concept boekingsafspraak",warning:"Dit is een intern concept, geen ondertekend contract. Controleer alle voorwaarden en laat beide partijen expliciet akkoord gaan.",artist:"Artiest",agency:"Agentschap",event:"Evenement",performance:"Optreden",fee:"Afgesproken vergoeding",rider:"Rider en afspraken",missing:"Nog niet ingevuld",status:"Boekingsstatus",terms:"Aan te vullen vóór ondertekening",conditions:"Betalingsvoorwaarden, annulering, technische verplichtingen, aansprakelijkheid, toepasselijk recht en handtekeningen zijn nog niet vastgelegd.",noSend:"Dit concept wordt niet automatisch verzonden of ondertekend."},
  fr:{back:"Retour à la réservation",title:"Projet d’accord de réservation",warning:"Document interne non signé. Vérifiez les conditions et obtenez l’accord explicite des deux parties.",artist:"Artiste",agency:"Agence",event:"Événement",performance:"Prestation",fee:"Cachet convenu",rider:"Rider et accords",missing:"Non renseigné",status:"Statut",terms:"À compléter avant signature",conditions:"Les modalités de paiement, l’annulation, les obligations techniques, la responsabilité, le droit applicable et les signatures restent à définir.",noSend:"Ce projet n’est ni envoyé ni signé automatiquement."},
  en:{back:"Back to booking",title:"Booking agreement draft",warning:"Internal draft only, not a signed contract. Review all terms and obtain explicit agreement from both parties.",artist:"Artist",agency:"Agency",event:"Event",performance:"Performance",fee:"Agreed fee",rider:"Rider and agreements",missing:"Not provided",status:"Booking status",terms:"Complete before signing",conditions:"Payment terms, cancellation, technical obligations, liability, governing law and signatures have not been agreed here.",noSend:"This draft is not automatically sent or signed."},
  de:{back:"Zurück zur Buchung",title:"Entwurf der Buchungsvereinbarung",warning:"Nur interner Entwurf, kein unterzeichneter Vertrag. Alle Bedingungen prüfen und die ausdrückliche Zustimmung beider Parteien einholen.",artist:"Künstler",agency:"Agentur",event:"Veranstaltung",performance:"Auftritt",fee:"Vereinbarte Gage",rider:"Rider und Vereinbarungen",missing:"Nicht angegeben",status:"Buchungsstatus",terms:"Vor Unterzeichnung ergänzen",conditions:"Zahlungsbedingungen, Stornierung, technische Pflichten, Haftung, anwendbares Recht und Unterschriften sind noch festzulegen.",noSend:"Dieser Entwurf wird weder automatisch versendet noch unterzeichnet."}
 } as const)[locale]
 const activeBooking=["enquiry","negotiating","confirmed"].includes(booking.status)
 const editableBooking=booking.status==="enquiry"||booking.status==="negotiating"
 const feeAmount=artistAgreementFee(booking.fee_amount)
 const validFee=feeAmount!=null&&typeof booking.currency==="string"&&/^[A-Z]{3}$/.test(booking.currency)
 const agencyEmail=eventArtistId(booking.agency_contact_id)&&isEmail(agencyResult.data?.email)?agencyResult.data.email.trim().toLowerCase():null
 const backPath=adminEvent?eventArtistWorkspacePath(adminEvent,{view:"booking",bookingId:booking.id}):`${base}/${booking.id}`
 const missingFields=[
  !hasText(booking.artist_name)&&copy.artist,
  !hasText(agencyResult.data?.name)&&copy.agency,
  !isEmail(agencyResult.data?.email)&&"Email",
  (!hasText(eventResult.data?.name)||!isDate(eventResult.data?.start_at))&&copy.event,
  !isDate(booking.performance_at)&&copy.performance,
  !validFee&&copy.fee,
  !hasText(booking.rider_notes)&&copy.rider,
  !hasText(booking.agreement_payment_terms)&&({nl:"Betalingsvoorwaarden",fr:"Conditions de paiement",en:"Payment terms",de:"Zahlungsbedingungen"} as const)[locale],
  !hasText(booking.agreement_cancellation_terms)&&({nl:"Annuleringsvoorwaarden",fr:"Conditions d’annulation",en:"Cancellation terms",de:"Stornierungsbedingungen"} as const)[locale],
  !hasText(booking.agreement_liability_terms)&&({nl:"Aansprakelijkheid",fr:"Responsabilité",en:"Liability",de:"Haftung"} as const)[locale],
  !hasText(booking.agreement_governing_law)&&({nl:"Toepasselijk recht",fr:"Droit applicable",en:"Governing law",de:"Anwendbares Recht"} as const)[locale]
 ].filter(Boolean).map(String)
 const date=isDate(booking.performance_at)?new Intl.DateTimeFormat(({nl:"nl-BE",fr:"fr-BE",en:"en-GB",de:"de-DE"} as const)[locale],{dateStyle:"full",timeStyle:"short",timeZone:"Europe/Brussels"}).format(new Date(booking.performance_at)):copy.missing
 return <main className="mx-auto w-full max-w-3xl space-y-5 p-4 sm:p-6">
  <Link href={backPath} className="text-sm font-semibold text-violet-400">← {copy.back}</Link>
  <h1 className="text-2xl font-bold">{copy.title}</h1>
  <p role="status" className="rounded-xl border p-4 text-sm">{copy.warning}</p>
  <dl className="grid gap-3 rounded-2xl border bg-card p-5 text-sm">
   {([[copy.artist,booking.artist_name],[copy.agency,agencyResult.data?.name??copy.missing],["Email",agencyResult.data?.email??copy.missing],[copy.event,eventResult.data?.name??copy.missing],[copy.performance,date],[copy.fee,validFee?new Intl.NumberFormat(({nl:"nl-BE",fr:"fr-BE",en:"en-GB",de:"de-DE"} as const)[locale],{style:"currency",currency:booking.currency}).format(feeAmount):copy.missing],[copy.status,booking.status],[copy.rider,booking.rider_notes||copy.missing],
   [({nl:"Betalingsvoorwaarden",fr:"Conditions de paiement",en:"Payment terms",de:"Zahlungsbedingungen"} as const)[locale],booking.agreement_payment_terms||copy.missing],
   [({nl:"Annuleringsvoorwaarden",fr:"Conditions d’annulation",en:"Cancellation terms",de:"Stornierungsbedingungen"} as const)[locale],booking.agreement_cancellation_terms||copy.missing],
   [({nl:"Aansprakelijkheid",fr:"Responsabilité",en:"Liability",de:"Haftung"} as const)[locale],booking.agreement_liability_terms||copy.missing],
   [({nl:"Toepasselijk recht",fr:"Droit applicable",en:"Governing law",de:"Anwendbares Recht"} as const)[locale],booking.agreement_governing_law||copy.missing]] as [string,string][]).map(([label,value])=><div key={label} className="border-b pb-2"><dt className="font-semibold">{label}</dt><dd className="mt-1 whitespace-pre-wrap break-words">{value}</dd></div>)}
  </dl>
  {missingFields.length>0&&<section role="status" className="rounded-2xl border p-5">
   <h2 className="font-semibold">{copy.terms}</h2>
   <ul className="mt-2 list-inside list-disc text-sm">{[...new Set(missingFields)].map(field=><li key={field}>{field}</li>)}</ul>
  </section>}
  <section className="rounded-2xl border p-5"><h2 className="font-semibold">{copy.terms}</h2><p className="mt-2 text-sm">{copy.conditions}</p></section>
  <section className="space-y-3 rounded-2xl border p-5">
   <h2 className="font-semibold">{({nl:"Contractcontrole",fr:"Vérification du contrat",en:"Contract review",de:"Vertragsprüfung"} as const)[locale]}</h2>
   <p className="text-sm text-muted-foreground">{({nl:"Leg vóór verzending schriftelijk vast: betaaltermijn, annuleringsregeling, technische rider, aansprakelijkheid en toepasselijk recht. Laat beide partijen de definitieve versie goedkeuren.",fr:"Avant tout envoi, précisez par écrit les délais de paiement, l’annulation, le rider technique, la responsabilité et le droit applicable. Faites approuver la version finale par les deux parties.",en:"Before sending, document payment terms, cancellation, technical rider, liability and governing law in writing. Obtain both parties’ approval of the final version.",de:"Vor dem Versand Zahlungsfristen, Stornierung, technischen Rider, Haftung und anwendbares Recht schriftlich festhalten. Die endgültige Fassung von beiden Parteien genehmigen lassen."} as const)[locale]}</p>
   <Link href={backPath} className="inline-flex rounded-xl border px-4 py-3 text-sm font-semibold">{copy.back}</Link>
  </section>
  <ArtistAgreementSnapshotForm mode="terms" action={saveTerms} locale={locale} reloadHref={adminEvent?eventArtistWorkspacePath(adminEvent,{view:"agreement",bookingId:booking.id}):base+"/"+booking.id+"/agreement"} className="grid gap-3 rounded-2xl border p-5">
   <input type="hidden" name="id" value={booking.id}/>{adminEvent&&<input type="hidden" name={eventArtistContextField} value={adminEvent}/>}
   <input type="hidden" name="terms_revision" value={booking.updated_at}/>
   <h2 className="font-semibold">{copy.terms}</h2>
   {([
    ["agreement_payment_terms",{nl:"Betalingsvoorwaarden",fr:"Conditions de paiement",en:"Payment terms",de:"Zahlungsbedingungen"}[locale],booking.agreement_payment_terms],
    ["agreement_cancellation_terms",{nl:"Annuleringsvoorwaarden",fr:"Conditions d’annulation",en:"Cancellation terms",de:"Stornierungsbedingungen"}[locale],booking.agreement_cancellation_terms],
    ["agreement_liability_terms",{nl:"Aansprakelijkheid",fr:"Responsabilité",en:"Liability",de:"Haftung"}[locale],booking.agreement_liability_terms],
    ["agreement_governing_law",{nl:"Toepasselijk recht",fr:"Droit applicable",en:"Governing law",de:"Anwendbares Recht"}[locale],booking.agreement_governing_law]
   ] as [string,string,string|null][]).map(([name,label,value])=><label key={name} className="text-sm font-semibold">{label}<textarea name={name} maxLength={3000} rows={3} defaultValue={value??""} disabled={!editableBooking} className="mt-1 w-full rounded-lg border bg-background p-3 font-normal"/></label>)}
   {editableBooking&&<button className="rounded-xl bg-violet-600 px-4 py-3 font-semibold text-white">{({nl:"Voorwaarden opslaan",fr:"Enregistrer les conditions",en:"Save conditions",de:"Bedingungen speichern"} as const)[locale]}</button>}
  </ArtistAgreementSnapshotForm>
  <section className="space-y-3 rounded-2xl border p-5">
   <h2 className="font-semibold">{({nl:"Contractversies",fr:"Versions du contrat",en:"Agreement versions",de:"Vertragsversionen"} as const)[locale]}</h2>
   {missingFields.length===0&&activeBooking&&<ArtistAgreementSnapshotForm action={snapshotAgreement} locale={locale} reloadHref={adminEvent?eventArtistWorkspacePath(adminEvent,{view:"agreement",bookingId:booking.id}):base+"/"+booking.id+"/agreement"}><input type="hidden" name="id" value={booking.id}/>{adminEvent&&<input type="hidden" name={eventArtistContextField} value={adminEvent}/>}<button className="rounded-xl border px-4 py-3 text-sm font-semibold">{({nl:"Nieuwe conceptversie vastleggen",fr:"Enregistrer une version du projet",en:"Save new draft version",de:"Neue Entwurfsversion speichern"} as const)[locale]}</button></ArtistAgreementSnapshotForm>}
   <ol className="space-y-2 text-sm">{(versions??[]).map(version=><li key={version.id} className="rounded-lg border p-3"><strong>{version.version_number}</strong> · {isDate(version.created_at)?new Intl.DateTimeFormat(({nl:"nl-BE",fr:"fr-BE",en:"en-GB",de:"de-DE"} as const)[locale],{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Brussels"}).format(new Date(version.created_at)):copy.missing}{approvedById.has(version.id)?<span className="ml-2">{({nl:"Intern goedgekeurd",fr:"Approuvé en interne",en:"Internally approved",de:"Intern genehmigt"} as const)[locale]}</span>:version.approved_at===null&&eventArtistId(version.created_by)&&version.created_by!==user.id&&(user.realIsAdmin||user.isOwner)?<ArtistAgreementSnapshotForm mode="approval" action={approveAgreement} locale={locale} reloadHref={adminEvent?eventArtistWorkspacePath(adminEvent,{view:"agreement",bookingId:booking.id}):base+"/"+booking.id+"/agreement"}><input type="hidden" name="id" value={booking.id}/>{adminEvent&&<input type="hidden" name={eventArtistContextField} value={adminEvent}/>}<input type="hidden" name="version_id" value={version.id}/><button className="rounded-lg border px-3 py-2 font-semibold">{({nl:"Intern goedkeuren",fr:"Approuver en interne",en:"Approve internally",de:"Intern genehmigen"} as const)[locale]}</button></ArtistAgreementSnapshotForm>:<span className="ml-2">{({nl:"Wacht op tweede goedkeurder",fr:"En attente d'un autre approbateur",en:"Awaiting another approver",de:"Wartet auf zweite Freigabe"} as const)[locale]}</span>}{approvedById.has(version.id)&&<Link href={adminEvent?eventArtistWorkspacePath(adminEvent,{view:"signing",bookingId:booking.id,versionId:version.id}):base+"/"+booking.id+"/agreement/signing-check/"+version.id} className="mt-2 mr-2 inline-block rounded-lg border px-3 py-2">{({nl:"Ondertekencontrole",fr:"Contrôle de signature",en:"Signing checks",de:"Signaturprüfung"} as const)[locale]}</Link>}
   {approvedById.has(version.id)&&<a className="mt-2 inline-block rounded-lg border px-3 py-2" href={base+"/"+booking.id+"/agreement/print/"+version.id} target="_blank" rel="noopener noreferrer">{({nl:"Afdrukvoorbeeld",fr:"Aperçu imprimable",en:"Print preview",de:"Druckvorschau"} as const)[locale]}</a>}<details className="mt-2"><summary className="cursor-pointer">{({nl:"Opgeslagen inhoud bekijken",fr:"Voir le contenu enregistré",en:"View saved content",de:"Gespeicherten Inhalt ansehen"} as const)[locale]}</summary><pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-words text-xs">{JSON.stringify(version.snapshot,null,2)}</pre></details></li>)}</ol>
  </section>
  <section className="space-y-3 rounded-2xl border p-5">
   <h2 className="font-semibold">{({nl:"Ondertekening voorbereiden",fr:"Préparer la signature",en:"Prepare signing",de:"Unterschrift vorbereiten"} as const)[locale]}</h2>
   <p className="text-sm" data-signing-connection-status>{signingCheckIssue??(typeof signingConnection?.configured!=="boolean"?({nl:"Verbinding met de ondertekeningsserver kon niet worden gecontroleerd.",fr:"Impossible de vérifier la connexion au serveur de signature.",en:"Could not check the connection to the signing server.",de:"Die Verbindung zum Signaturserver konnte nicht geprüft werden."} as const)[locale]:signingConnection.configured?(signingConnection.healthy===true&&signingConnection.certificateReady===true?({nl:"Ondertekeningsserver bereikbaar",fr:"Serveur de signature disponible",en:"Signing server reachable",de:"Signaturserver erreichbar"} as const)[locale]:({nl:"Ondertekeningsserver niet klaar",fr:"Serveur de signature indisponible",en:"Signing server not ready",de:"Signaturserver nicht bereit"} as const)[locale]):({nl:"Ondertekeningsserver nog niet geconfigureerd",fr:"Serveur de signature non configuré",en:"Signing server not configured",de:"Signaturserver noch nicht konfiguriert"} as const)[locale])}</p>
   {showSigningConnectionRetry&&<a data-signing-connection-retry className="inline-block rounded-lg border px-3 py-2 text-sm" href={adminEvent?eventArtistWorkspacePath(adminEvent,{view:"agreement",bookingId:booking.id}):base+"/"+booking.id+"/agreement"}>{signingCopy.reload}</a>}
   {!canDispatch&&<p className="text-sm text-muted-foreground">{({nl:"Automatisch verzenden is nog uitgeschakeld.",fr:"L'envoi automatique est encore désactivé.",en:"Automatic sending is still disabled.",de:"Automatischer Versand ist noch deaktiviert."} as const)[locale]}</p>}

   <p className="text-sm">{({nl:"Enkel intern goedgekeurde versies. Dit registreert een voorbereiding en verstuurt nog geen uitnodiging.",fr:"Versions approuvées uniquement. Cette étape prépare une demande sans envoyer d’invitation.",en:"Approved versions only. This records a preparation and does not send an invitation.",de:"Nur genehmigte Versionen. Dies erfasst eine Vorbereitung und versendet keine Einladung."} as const)[locale]}</p>
   {activeBooking&&!agencyEmail&&approvedById.size>0&&<p role="status" className="text-sm">{({nl:"Vul eerst een geldig e-mailadres voor het agentschap in bij de boeking.",fr:"Renseignez d’abord une adresse e-mail valide pour l’agence dans la réservation.",en:"First add a valid agency email address to the booking.",de:"Zuerst eine gültige E-Mail-Adresse der Agentur in der Buchung hinterlegen."} as const)[locale]}</p>}
   {activeBooking&&agencyEmail&&versions.filter(version=>approvedById.has(version.id)).map(version=><ArtistAgreementSnapshotForm mode="signature" locale={locale} reloadHref={adminEvent?eventArtistWorkspacePath(adminEvent,{view:"agreement",bookingId:booking.id}):base+"/"+booking.id+"/agreement"} key={version.id} action={prepareSignature} className="flex flex-wrap items-end gap-2 rounded-lg border p-3"><input type="hidden" name="id" value={booking.id}/>{adminEvent&&<input type="hidden" name={eventArtistContextField} value={adminEvent}/>}<input type="hidden" name="version_id" value={version.id}/><label className="flex-1 text-sm">{({nl:"Ontvanger",fr:"Destinataire",en:"Recipient",de:"Empfänger"} as const)[locale]} · {version.version_number}<input type="email" name="recipient_email" required maxLength={320} value={agencyEmail} readOnly className="mt-1 w-full rounded-lg border bg-background p-2"/></label><button className="rounded-lg border px-3 py-2 text-sm font-semibold">{({nl:"Voorbereiden",fr:"Préparer",en:"Prepare",de:"Vorbereiten"} as const)[locale]}</button></ArtistAgreementSnapshotForm>)}
   {signingHistoryIncomplete&&<div className="space-y-2"><p role="status" className="text-sm">{({nl:"De ondertekenhistoriek is onvolledig. Herlaad deze pagina om opnieuw te controleren.",fr:"L’historique des signatures est incomplet. Rechargez cette page pour vérifier à nouveau.",en:"The signing history is incomplete. Reload this page to check again.",de:"Der Signaturverlauf ist unvollständig. Diese Seite neu laden, um erneut zu prüfen."} as const)[locale]}</p>
    <a data-signing-history-retry className="inline-block rounded-lg border px-3 py-2 text-sm" href={adminEvent?eventArtistWorkspacePath(adminEvent,{view:"agreement",bookingId:booking.id}):base+"/"+booking.id+"/agreement"}>{signingCopy.reload}</a></div>}
   <div className="space-y-2 text-sm" aria-label={({nl:"Ondertekenstatus Documenso",fr:"Statut de signature Documenso",en:"Documenso signing status",de:"Documenso-Signaturstatus"} as const)[locale]}>
    {signingHistory.rows.map(record=><div key={record.document_id} className="rounded-lg border p-3">
     <p className="font-semibold" data-signing-ledger-state={record.status}>{({nl:"Ondertekenstatus",fr:"État de signature",en:"Signing status",de:"Signaturstatus"} as const)[locale]} · v{record.document_version}: {record.status}</p>
     <p className="text-muted-foreground">{record.signed_pdf_path?({nl:"Ondertekend document gearchiveerd",fr:"Document signé archivé",en:"Signed document archived",de:"Signiertes Dokument archiviert"} as const)[locale]:({nl:"Nog geen ondertekend document in archief",fr:"Aucun document signé archivé",en:"No signed document archived yet",de:"Noch kein signiertes Dokument archiviert"} as const)[locale]}</p>
     {record.envelope_id&&<SigningStatusCheck refreshAction={refreshSigning} locale={locale}
      bookingId={booking.id} versionId={record.document_id} version={record.document_version} adminEvent={adminEvent}/> }
    </div>)}
   </div>
   <ul className="space-y-1 text-sm">{(signatureRequests??[]).map(request=><li key={request.id} className="rounded-lg border p-2">{request.recipient_email} · {new Date(request.created_at).toLocaleDateString(locale,{timeZone:"Europe/Brussels"})} · {request.status==="cancelled"?({nl:"Geannuleerd",fr:"Annulé",en:"Cancelled",de:"Storniert"} as const)[locale]:({nl:"Voorbereid",fr:"Préparé",en:"Prepared",de:"Vorbereitet"} as const)[locale]}{request.status==="prepared"&&<ArtistAgreementSnapshotForm mode="signature" locale={locale} reloadHref={adminEvent?eventArtistWorkspacePath(adminEvent,{view:"agreement",bookingId:booking.id}):base+"/"+booking.id+"/agreement"} action={cancelSignaturePreparation} className="mt-2"><input type="hidden" name="id" value={booking.id}/>{adminEvent&&<input type="hidden" name={eventArtistContextField} value={adminEvent}/>}<input type="hidden" name="request_id" value={request.id}/><button className="rounded-lg border px-3 py-2">{({nl:"Voorbereiding annuleren",fr:"Annuler la préparation",en:"Cancel preparation",de:"Vorbereitung stornieren"} as const)[locale]}</button></ArtistAgreementSnapshotForm>}</li>)}</ul>
  </section>
  <p className="text-sm text-muted-foreground">{copy.noSend}</p>
 </main>
}
