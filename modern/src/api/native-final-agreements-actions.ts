import {artistAgreementWriteReceipt} from "../../../lib/administration/artist-agreement-write-receipt.ts"
import {completeArtistAgreementTerms,confirmedArtistSnapshotSources,parseArtistAgreementTerms,artistAgreementField} from "../../../lib/administration/artist-agreement-snapshot.ts"
import {postgresJsonTimestamp} from "../../../lib/postgres-json-timestamp.ts"
import {isPortalAssignment} from "../../../lib/portal-access.ts"
import {isBookingNotesStatus} from "../../../lib/administration/booking-notes-status.ts"
import {requestQueryOnce,withRequestDeadline} from "../../../lib/request-deadline.ts"
import {reconcileSigningState} from "../../../lib/administration/contract-signing-observation.ts"
import {eventArtistFormEvent,eventArtistId,eventArtistWorkspacePath} from "../../../lib/events/event-artist-workspace.ts"
// Native artist-agreement actions. Server-side identity and RLS remain
// authoritative, and remote signing status is read-only, never auto-approved.
import {platformRpcOnce,type NativeAdminActionDb} from "./native-admin-actions.ts"
import {parseMegaRequest,approvedAdmin,uuid,done,redirect,failure,type MegaDb,type AuthContext} from "./native-mega-helpers.ts"

const source="app/(app)/portals/administration/modules/artists/[id]/agreement/page.tsx#"
export const finalAgreementsActionIds=[
 source+"saveTerms",source+"snapshotAgreement",source+"approveAgreement",
 source+"prepareSignature",source+"cancelSignaturePreparation",source+"refreshSigning",
] as const
export type FinalAgreementsActionId=typeof finalAgreementsActionIds[number]
const accepted=new Set<string>(finalAgreementsActionIds)
export const finalAgreementsAllowed=(id:string|null):id is FinalAgreementsActionId=>
 typeof id==="string"&&accepted.has(id)
const str=(f:FormData,k:string)=>(artistAgreementField(f,k)??"").trim()
const path="/portals/administration/modules/artists/"
const email=/^[^\s@]+@[^\s@]+\.[^\s@]+$/
async function administration(db:MegaDb,actor:AuthContext,adminOnly=false,signal?:AbortSignal,strictGrants=false){
 if((!actor.approved||actor.account_blocked)&&!actor.is_owner)throw Error("Account disabled")
 if(actor.is_owner)return
 const isAdmin=await approvedAdmin(db,actor)
 signal?.throwIfAborted()
 if(adminOnly){if(!isAdmin)throw Error("Admin required");return}
 if(isAdmin)return
 const {data,error}=await (strictGrants&&signal
  ?platformRpcOnce(db,"upt_my_portal_assignments",undefined,signal):db.rpc("upt_my_portal_assignments"))
 signal?.throwIfAborted()
 if(strictGrants&&(error||!Array.isArray(data)||!data.every(isPortalAssignment)))return false
 if(error||!Array.isArray(data)||!data.some((r:any)=>r.portal==="administration"&&
   ["administrative_staff","admin"].includes(r.role)&&r.approved===true&&r.revoked_at===null))
  throw Error("Missing Administration assignment")
}
export async function finalAgreementsResponse(
 req:Request,db:NativeAdminActionDb,selected:FinalAgreementsActionId,
 config:{DOCUMENSO_API_KEY?:string;DOCUMENSO_BASE_URL?:string}={}
):Promise<Response>{
 const terms=selected===source+"saveTerms"
 const snapshot=selected===source+"snapshotAgreement"
 const status=selected===source+"refreshSigning"
 const approval=selected===source+"approveAgreement"
 const preparation=selected===source+"prepareSignature"||selected===source+"cancelSignaturePreparation"
 const unavailable=terms?"agreement_terms_unavailable":preparation?"signature_preparation_unavailable":snapshot?"agreement_snapshot_unavailable":approval?"agreement_approval_unavailable":"signing_status_unavailable"
 const action=terms||snapshot||status||approval||preparation
  ? await withRequestDeadline(7000,signal=>finalAgreementsAction(req,db,selected,config,unavailable,signal),req.signal)
   .catch(()=>failure(503,unavailable))
  : await finalAgreementsAction(req,db,selected,config,unavailable)
 if(typeof action!=="function")return action
 if(req.signal.aborted)return failure(503,unavailable)
 // Writes control their own deadlines and must never be replayed automatically.
 return action()
}
async function finalAgreementsAction(
 req:Request,db:NativeAdminActionDb,selected:FinalAgreementsActionId,
 config:{DOCUMENSO_API_KEY?:string;DOCUMENSO_BASE_URL?:string},unavailable:string,signal?:AbortSignal,
):Promise<Response|(()=>Promise<Response>)>{
 const parsed=await parseMegaRequest(req,db,selected,0,64*1024,signal)
 if(!parsed.ok)return parsed.response
 const {fd,actor,db:client}=parsed
 const name=selected.slice(source.length)
 try{
  if(await administration(client,actor,false,signal,name==="saveTerms")===false)
   return failure(503,"agreement_terms_unavailable")
  signal?.throwIfAborted()
  const terms=name==="saveTerms"?parseArtistAgreementTerms(fd):null
  if(terms&&!terms.ok)throw Error("Agreement conditions could not be saved")
  const adminEvent=eventArtistFormEvent(fd)
  if(adminEvent){
   await administration(client,actor,true,signal)
   signal?.throwIfAborted()
   const scopedBooking=uuid(artistAgreementField(fd,name==="refreshSigning"?"booking_id":"id"))
   const observed=await Promise.resolve().then(()=>{
    const scope=client.from("admin_artist_bookings").select("id,event_id").eq("id",scopedBooking).eq("event_id",adminEvent)
    return (signal?scope.retry(false).abortSignal(signal):scope).maybeSingle()
   }).catch(()=>null)
   signal?.throwIfAborted()
   if(observed?.error!==null)return failure(503,unavailable)
   const {data}=observed
   if(data?.id!==scopedBooking||data.event_id!==adminEvent)throw Error("Booking not found in this event")
  }
  const updated=(id:string)=>redirect(adminEvent?eventArtistWorkspacePath(adminEvent,{view:"agreement",bookingId:id}):path+id+"/agreement")
  if(terms?.ok){
   const {id:booking,revision,values}=terms
   return async()=>{
    try{
     const reply=await withRequestDeadline(6000,writeSignal=>{
      const update=client.from("admin_artist_bookings").update({...values,updated_at:new Date(Math.max(Date.now(),revision.instant+1)).toISOString()})
       .eq("id",booking).eq("updated_at",revision.value).in("status",["enquiry","negotiating"])
      return (adminEvent?update.eq("event_id",adminEvent):update).select("id").retry(false).abortSignal(writeSignal).maybeSingle()
     },req.signal)
     const receipt=artistAgreementWriteReceipt(reply,()=>reply.data?.id===booking,data=>data===null)
     if(receipt==="unconfirmed")return failure(503,"agreement_terms_unavailable")
     if(receipt==="rejected")return failure(422,"action_failed")
     return updated(booking)
    }catch{return failure(503,"agreement_terms_unavailable")}
   }
  }
  if(name==="snapshotAgreement"){
   if(!signal)throw Error("Read deadline required")
   const booking=uuid(artistAgreementField(fd,"id"))
   const bookingQuery=client.from("admin_artist_bookings")
    .select("id,artist_name,status,event_id,agency_contact_id,performance_at,fee_amount,currency,rider_notes,agreement_payment_terms,agreement_cancellation_terms,agreement_liability_terms,agreement_governing_law")
    .eq("id",booking)
   const observed=await Promise.resolve().then(()=>
    (adminEvent?bookingQuery.eq("event_id",adminEvent):bookingQuery).retry(false).abortSignal(signal).single()
   ).catch(()=>null)
   signal.throwIfAborted()
   if(observed?.error!==null)return failure(503,"agreement_snapshot_unavailable")
   const {data}=observed
   if(data?.id!==booking||(adminEvent&&data.event_id!==adminEvent)||
      !isBookingNotesStatus(data.status)||data.status==="cancelled"||!completeArtistAgreementTerms(data))
    throw Error("Incomplete agreement")
   const sources=await Promise.resolve().then(()=>Promise.all([
    client.from("admin_counterparties").select("id,name,email")
     .eq("id",data.agency_contact_id).retry(false).abortSignal(signal).maybeSingle(),
    client.from("events").select("id,name,start_at").eq("id",data.event_id).retry(false).abortSignal(signal).maybeSingle(),
    client.from("admin_artist_agreement_versions").select("booking_id,version_number").eq("booking_id",booking)
     .order("version_number",{ascending:false}).limit(1).retry(false).abortSignal(signal).maybeSingle()
   ])).catch(()=>null)
   signal.throwIfAborted()
   if(!sources||sources.some(source=>source?.error!==null))return failure(503,"agreement_snapshot_unavailable")
   const [agency,event,previous]=sources
   const confirmed=confirmedArtistSnapshotSources(data,agency,event,previous)
   if(!confirmed)throw Error("Unverifiable agreement snapshot")
   const snapshot={...data,...confirmed.fields},version=confirmed.version
   return async()=>{
    const r=await withRequestDeadline(7000,writeSignal=>client.from("admin_artist_agreement_versions")
     .insert({booking_id:booking,version_number:version,snapshot})
     .select("id,booking_id,version_number").retry(false).abortSignal(writeSignal).maybeSingle(),req.signal)
     .catch(()=>null)
    const created=r?.data
    const receipt=artistAgreementWriteReceipt(r,()=>!!created&&!!eventArtistId(created.id)&&
      created.booking_id===booking&&created.version_number===version)
    if(receipt==="unconfirmed")return failure(503,"agreement_snapshot_unavailable")
    if(receipt==="rejected")return failure(422,"action_failed")
    return updated(booking)
   }
  }
  if(name==="approveAgreement"){
   if(!signal)throw Error("Read deadline required")
   await administration(client,actor,true,signal)
   signal?.throwIfAborted()
   const booking=uuid(artistAgreementField(fd,"id")),version=uuid(artistAgreementField(fd,"version_id"))
   const observed=await Promise.resolve().then(()=>client.from("admin_artist_agreement_versions")
    .select("id,created_by,approved_at").eq("id",version)
    .eq("booking_id",booking).retry(false).abortSignal(signal).maybeSingle()).catch(()=>null)
   signal.throwIfAborted()
   if(observed?.error!==null)return failure(503,"agreement_approval_unavailable")
   const {data}=observed
   if(data?.id!==version||!data.created_by||data.approved_at||data.created_by===actor.id)
    throw Error("Separate reviewer required")
   return async()=>{
    const r=await withRequestDeadline(7000,writeSignal=>client.from("admin_artist_agreement_versions")
     .update({approved_by:actor.id,approved_at:new Date().toISOString()})
     .eq("id",version).eq("booking_id",booking).is("approved_at",null)
     .select("id").retry(false).abortSignal(writeSignal).maybeSingle(),req.signal)
     .catch(()=>null)
    const receipt=artistAgreementWriteReceipt(r,data=>!!data&&typeof data==="object"&&"id" in data&&data.id===version,data=>data===null)
    if(receipt==="unconfirmed")return failure(503,"agreement_approval_unavailable")
    if(receipt==="rejected")return failure(422,"action_failed")
    return updated(booking)
   }
  }
  if(name==="prepareSignature"){
   if(!signal)throw Error("Read deadline required")
   const booking=uuid(artistAgreementField(fd,"id")),version=uuid(artistAgreementField(fd,"version_id"))
   const recipient=str(fd,"recipient_email").toLowerCase()
   if(recipient.length>320||!email.test(recipient))throw Error("Invalid signer")
   const {data:approved,error:aError}=await client.from("admin_artist_agreement_versions")
    .select("id,version_number,approved_at").eq("id",version)
    .eq("booking_id",booking).retry(false).abortSignal(signal).maybeSingle()
   signal.throwIfAborted()
   if(aError!==null)return failure(503,"signature_preparation_unavailable")
   if(approved?.id!==version||!approved.approved_at||
      !Number.isSafeInteger(approved.version_number)||approved.version_number<1)
    throw Error("Approved agreement version required")
   const approvedWhen=postgresJsonTimestamp(approved.approved_at)
   if(!approvedWhen||approvedWhen.instant>Date.now()+60000)
    throw Error("Unverifiable agreement approval")
   const {data:trusted,error:tError}=await client.from("admin_artist_agreement_versions")
    .select("id,version_number,approved_at").eq("id",version)
    .eq("version_number",approved.version_number).retry(false).abortSignal(signal).maybeSingle()
   signal.throwIfAborted()
   if(tError!==null)return failure(503,"signature_preparation_unavailable")
   if(trusted?.id!==version||trusted.version_number!==approved.version_number||
      trusted.approved_at!==approved.approved_at)
    throw Error("Agreement approval changed")
   const bookingQuery=client.from("admin_artist_bookings").select("id,event_id,agency_contact_id,status").eq("id",booking)
   const {data:target,error:bookingError}=await (adminEvent?bookingQuery.eq("event_id",adminEvent):bookingQuery).retry(false).abortSignal(signal).maybeSingle()
   signal.throwIfAborted()
   if(bookingError!==null)return failure(503,"signature_preparation_unavailable")
   if(target?.id!==booking||(adminEvent&&target.event_id!==adminEvent)||!eventArtistId(target.agency_contact_id)||
     !["enquiry","negotiating","confirmed"].includes(target.status))throw Error("Booking unavailable")
   const {data:agency,error:agencyError}=await client.from("admin_counterparties")
    .select("id,email").eq("id",target.agency_contact_id).retry(false).abortSignal(signal).maybeSingle()
   signal.throwIfAborted()
   if(agencyError!==null)return failure(503,"signature_preparation_unavailable")
   if(agency?.id!==target.agency_contact_id||typeof agency.email!=="string"||agency.email.trim().toLowerCase()!==recipient)
    throw Error("Signer mismatch")
   return async()=>{
    const r=await withRequestDeadline(7000,writeSignal=>client.from("admin_artist_agreement_signature_requests")
     .insert({agreement_version_id:version,recipient_email:recipient})
     .select("id,agreement_version_id,recipient_email,status").retry(false).abortSignal(writeSignal).maybeSingle(),req.signal)
     .catch(()=>null)
    const created=r?.data
    const receipt=artistAgreementWriteReceipt(r,()=>!!eventArtistId(created?.id)&&created.agreement_version_id===version&&
      created.recipient_email===recipient&&created.status==="prepared")
    if(receipt==="unconfirmed")return failure(503,"signature_preparation_unavailable")
    if(receipt==="rejected")return failure(422,"action_failed")
    return updated(booking)
   }
  }
  if(name==="cancelSignaturePreparation"){
   if(!signal)throw Error("Read deadline required")
   const booking=uuid(artistAgreementField(fd,"id")),request=uuid(artistAgreementField(fd,"request_id"))
   const {data:signature,error:sError}=await client.from("admin_artist_agreement_signature_requests")
    .select("id,agreement_version_id,status").eq("id",request).retry(false).abortSignal(signal).maybeSingle()
   signal.throwIfAborted()
   if(sError!==null)return failure(503,"signature_preparation_unavailable")
   if(signature?.id!==request||signature.status!=="prepared")
    throw Error("Signature not in prepared state")
   const {data:version,error:vError}=await client.from("admin_artist_agreement_versions")
    .select("id").eq("id",signature.agreement_version_id)
    .eq("booking_id",booking).retry(false).abortSignal(signal).maybeSingle()
   signal.throwIfAborted()
   if(vError!==null)return failure(503,"signature_preparation_unavailable")
   if(version?.id!==signature.agreement_version_id)throw Error("Signature belongs to a different booking")
   return async()=>{
    const r=await withRequestDeadline(7000,writeSignal=>
     requestQueryOnce(client.rpc("upt_cancel_artist_signature_preparation",{p_request_id:request}),writeSignal),req.signal)
     .catch(()=>null)
    const receipt=artistAgreementWriteReceipt(r,data=>data===true,data=>data===false)
    if(receipt==="unconfirmed")return failure(503,"signature_preparation_unavailable")
    if(receipt==="rejected")return failure(422,"action_failed")
    return updated(booking)
   }
  }
  if(name==="refreshSigning"&&signal){
   const booking=uuid(artistAgreementField(fd,"booking_id")),version=uuid(artistAgreementField(fd,"version_id"))
   const sequence=Number(str(fd,"version"))
   if(!Number.isSafeInteger(sequence)||sequence<1)throw Error("Invalid version")
   const {data:approved,error}=await client.from("admin_artist_agreement_versions")
    .select("id").eq("id",version).eq("booking_id",booking)
    .eq("version_number",sequence).not("approved_at","is",null).retry(false).abortSignal(signal).maybeSingle()
   signal.throwIfAborted()
   if(error||approved?.id!==version)throw Error("Unapproved version")
   // The source refresh is intentionally read-only. Default-deny ledger RLS
   // must not be bypassed with a service-role secret.
   const {data:row,error:ledgerError}=await client.from("administration_contract_signing_requests")
    .select("document_id,document_version,envelope_id,status")
    .eq("document_type","artist").eq("document_id",version)
    .eq("document_version",sequence).retry(false).abortSignal(signal).maybeSingle()
   signal.throwIfAborted()
   if(ledgerError||!row?.envelope_id||row.document_id!==version||row.document_version!==sequence)throw Error("Signing envelope unavailable")
   const base=(config.DOCUMENSO_BASE_URL||"https://app.documenso.com").replace(/\/$/,"")
   const url=new URL(base)
   if(url.protocol!=="https:"||url.username||url.password||url.pathname!=="/"||url.search||url.hash||url.port||
      !/^(?:[a-z0-9-]+\.)*documenso\.com$/i.test(url.hostname)||
      !config.DOCUMENSO_API_KEY||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(row.envelope_id))
    throw Error("Signing provider not connected")
   const response=await fetch(base+"/api/v2/envelope/"+encodeURIComponent(row.envelope_id),{
    headers:{Authorization:config.DOCUMENSO_API_KEY,Accept:"application/json"},
    cache:"no-store",signal,redirect:"error"
   })
   const discard=()=>{void response.body?.cancel().catch(()=>{})}
   if(signal.aborted){discard();signal.throwIfAborted()}
   const mediaType=response.headers.get("content-type")?.split(";",1)[0]?.trim().toLowerCase()
   if(!response.ok||mediaType!=="application/json"){
    discard()
    throw Error("Signing provider unavailable")
   }
   const declared=response.headers.get("content-length")
   if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>65536)){
    discard()
    throw Error("Signing response oversized")
   }
   const encoding=response.headers.get("content-encoding")?.trim().toLowerCase()
   const expectedBytes=declared!==null&&(!encoding||encoding==="identity")?Number(declared):null
   const reader=response.body?.getReader()
   if(!reader)throw Error("Signing response unavailable")
   const cancel=()=>{void reader.cancel(signal.reason).catch(()=>{})}
   signal.addEventListener("abort",cancel,{once:true})
   const chunks:Uint8Array[]=[]
   let length=0
   try{
    while(true){
     const part=await reader.read()
     signal.throwIfAborted()
     if(part.done)break
     length+=part.value.byteLength
     if(length>65536){cancel();throw Error("Signing response oversized")}
     if(expectedBytes!==null&&length>expectedBytes){cancel();throw Error("Signing response length mismatch")}
     chunks.push(part.value)
    }
   }finally{signal.removeEventListener("abort",cancel);reader.releaseLock()}
   if(expectedBytes!==null&&length!==expectedBytes)throw Error("Signing response length mismatch")
   const bytes=new Uint8Array(length)
   let offset=0
   for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}
   const remote=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes))
   if(remote?.id!==row.envelope_id||
      !["DRAFT","PENDING","COMPLETED","REJECTED","CANCELLED"].includes(remote?.status))
    throw Error("Signing envelope mismatch")
   const observed=reconcileSigningState(row.status,remote.status)
   // Expose the confirmed read, but do not persist a provider transition.
   return done({bookingId:booking,versionId:version,version:sequence,state:row.status,
    remoteState:observed,requiresReconciliation:observed!==row.status},false)
  }
  return failure(404,"unknown_action")
 }catch{signal?.throwIfAborted();return failure(422,"action_failed")}
}
