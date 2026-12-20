import {peppolWriteStatus} from "../../../lib/administration/peppol-write-scope.ts"
import {confirmInventoryPurchase,type InventoryPurchaseQuery} from "../../../lib/administration/inventory-purchase-receipt.ts"
import {requestQueryOnce,withRequestDeadline} from "../../../lib/request-deadline.ts"
import {confirmBillingProfile,readBillingRevision} from "../../../lib/administration/billing-profile-receipt.ts"
import {confirmPlatformInsert,confirmPlatformRow,PlatformOperationFailure,platformOperationFailure} from "../../../lib/administration/platform-operation-receipts.ts"
import {billingWorkspacePath,financeWorkspacePath,wantsAdminFinance} from "../../../lib/administration/finance-workspace.ts"
import {counterpartyWorkspacePath,wantsAdminCounterparties,wantsInlineCounterpartySave} from "../../../lib/administration/counterparty-workspace.ts"
import {adminArtistRegisterPath,eventArtistContactFormScope,eventArtistFormEvent,eventArtistId,eventArtistWorkspacePath,wantsAdminArtistRegister} from "../../../lib/events/event-artist-workspace.ts"
// Final native administrative inline actions — customer/supplier directory,
// artist bookings, Peppol identity, billing approval, inventory and work queue.
import {bookingCreationFee,bookingDraftDetails,bookingFollowUpUpdate,bookingPerformanceTime} from "../../../lib/administration/booking-performance-time.ts"
import {administrationDeadline} from "../../../lib/administration/deadline.ts"
import {normalizeEnterprise,peppolPartyIssues,peppolVatCategories} from "../../../lib/administration/peppol.ts"
import {platformRpcOnce,type NativeAdminActionDb} from "./native-admin-actions.ts"
import {parseMegaRequest,hasAdminRole,uuid,done,redirect,failure,type MegaDb,type AuthContext} from "./native-mega-helpers.ts"

export const finalAdminDetailsActionIds=[
 "app/(app)/portals/administration/counterparties/page.tsx#addCounterparty",
 "app/(app)/portals/administration/counterparties/page.tsx#updateCounterparty",
 "app/(app)/portals/administration/modules/artists/[id]/page.tsx#recordCommunication",
 "app/(app)/portals/administration/modules/artists/[id]/page.tsx#updateBooking",
 "app/(app)/portals/administration/modules/artists/new/page.tsx#createBooking",
 "components/administration/billing-profile.tsx#save",
 "components/administration/billing-profile.tsx#approve",
 "components/administration/inventory-receipts.tsx#receive",
 "components/administration/operational-work-queue.tsx#saveCase",
 "components/administration/peppol-document-fields.tsx#saveReferences",
 "components/administration/peppol-document-fields.tsx#saveLine",
] as const
export type FinalAdminDetailsActionId=typeof finalAdminDetailsActionIds[number]
const names=new Set<string>(finalAdminDetailsActionIds)
export const finalAdminDetailsAllowed=(id:string|null):id is FinalAdminDetailsActionId=>
 typeof id==="string"&&names.has(id)
const str=(f:FormData,k:string)=>String(f.get(k)??"").trim()
const emailValid=(s:string)=>!s||s.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)
class AdministrationAccessUnavailable extends Error{}
async function administrative(db:MegaDb,a:AuthContext,parent:AbortSignal,requireAdmin=false){
 const allowed=await withRequestDeadline(3500,async signal=>{
  if((!a.approved||a.account_blocked)&&!a.is_owner)return false
  if(a.is_owner)return true
  if(hasAdminRole(a)){
   const {data,error}=await platformRpcOnce(db,"upt_is_admin",{uid:a.id},signal)
   signal.throwIfAborted()
   if(error)throw new AdministrationAccessUnavailable()
   if(data===true)return true
  }
  if(requireAdmin)return false
  const {data,error}=await platformRpcOnce(db,"upt_my_portal_assignments",undefined,signal)
  signal.throwIfAborted()
  if(error)throw new AdministrationAccessUnavailable()
  return Array.isArray(data)&&data.some((r:any)=>
   r?.portal==="administration"&&["administrative_staff","admin"].includes(r.role)
   &&r.approved===true&&r.revoked_at===null)
 },parent).catch(()=>{throw new AdministrationAccessUnavailable()})
 if(!allowed)throw Error("Administration assignment required")
}
function billingAddress(fd:FormData){
 const street_address=str(fd,"street_address"),postal_code=str(fd,"postal_code")
 const city=str(fd,"city"),country_code=str(fd,"country_code").toUpperCase()
 if(street_address.length>300||postal_code.length>32||city.length>120||
  country_code&&!/^[A-Z]{2}$/.test(country_code)||
  /[\u0000-\u001f]/.test(street_address+postal_code+city))throw Error("Invalid address")
 return {street_address:street_address||null,postal_code:postal_code||null,
  city:city||null,country_code:country_code||null}
}
function counterparty(fd:FormData){
 const name=str(fd,"name"),kind=str(fd,"kind"),vat=str(fd,"vat_number")
 const enterprise=str(fd,"enterprise_number"),email=str(fd,"email")
 if(!name||name.length>200||vat.length>40||enterprise.length>40||
  !["customer","supplier","both"].includes(kind)||!emailValid(email))
  throw Error("Invalid counterparty")
 return {name,kind,vat_number:vat||null,enterprise_number:enterprise||null,
  email:email||null,...billingAddress(fd)}
}
const artists="/portals/administration/modules/artists"
function counterpartyReturn(fd:FormData,scope:ReturnType<typeof eventArtistContactFormScope>){
 const q=str(fd,"return_q").slice(0,100),kind=str(fd,"return_kind")
 const raw=Number.parseInt(str(fd,"return_page"),10)
 const page=Number.isFinite(raw)?Math.max(1,Math.min(raw,100000)):1
 const params=new URLSearchParams({...(q?{q}:{}),
  ...(["customer","supplier","both"].includes(kind)?{kind}:{}),
  ...(page>1?{page:String(page)}:{})})
 const target=scope?eventArtistWorkspacePath(scope.eventId,{view:"contacts",bookingId:scope.bookingId}):counterpartyWorkspacePath(wantsAdminCounterparties(fd))
 return target+(params.size?(scope?"&":"?")+params:"")
}
const billingFields=["name","street_address","postal_code","city","country_code",
 "enterprise_number","vat_number","tax_registration","peppol_endpoint","iban"] as const
function billingParty(row:Record<string,unknown>){
 return Object.fromEntries(billingFields.map(key=>[key,String(row?.[key]??"")]))
}
export async function finalAdminDetailsResponse(
 req:Request,db:NativeAdminActionDb,selected:FinalAdminDetailsActionId
):Promise<Response>{
 const parsed=await withRequestDeadline(6500,signal=>parseMegaRequest(req,db,selected,0,undefined,signal),req.signal)
  .catch(()=>({ok:false,response:failure(503,"action_unavailable")} as const))
 if(!parsed.ok)return parsed.response
 const {fd,actor,db:client}=parsed
 try{
  const id=selected.split("#")[1],path=selected.split("#")[0]
  const scopedFinance=(path.includes("billing-profile")||path.includes("peppol-document-fields"))&&wantsAdminFinance(fd)
  const settings=billingWorkspacePath(scopedFinance),finance=financeWorkspacePath(scopedFinance)
  if(scopedFinance&&((actor.effective_role??actor.role)!=="admin"||actor.account_blocked))throw Error("Admin workspace required")
  if(scopedFinance||id==="receive"||id==="approve"&&path.includes("billing-profile"))await administrative(client,actor,req.signal,true)
  else await administrative(client,actor,req.signal)
  switch(id){
   case "addCounterparty":
   case "updateCounterparty":{
    const scope=eventArtistContactFormScope(fd)
    if(wantsAdminCounterparties(fd)){
     if((actor.effective_role??actor.role)!=="admin"||actor.account_blocked)throw Error("Admin workspace required")
     await administrative(client,actor,req.signal,true)
    }
    if(scope){
     await administrative(client,actor,req.signal,true)
     const {data,error}=await withRequestDeadline(3500,signal=>client.from("admin_artist_bookings").select("id,event_id")
      .eq("id",scope.bookingId).eq("event_id",scope.eventId).retry(false).abortSignal(signal).maybeSingle(),req.signal)
     if(error||data?.id!==scope.bookingId||data.event_id!==scope.eventId)throw Error("Booking not found in this event")
    }
    const fields=counterparty(fd)
    if(id==="addCounterparty"){
     await confirmPlatformInsert((rowId,signal)=>client.from("admin_counterparties").insert({...fields,id:rowId})
      .select("id").retry(false).abortSignal(signal).maybeSingle(),8000,req.signal)
    }else{
     await confirmPlatformRow(uuid(fd.get("id")).toLowerCase(),(rowId,signal)=>client.from("admin_counterparties").update(fields)
      .eq("id",rowId).select("id").retry(false).abortSignal(signal).maybeSingle(),8000,req.signal)
    }
    if(wantsInlineCounterpartySave(fd))return done({saved:true})
    return redirect(id==="addCounterparty"?(scope?eventArtistWorkspacePath(scope.eventId,{view:"contacts",bookingId:scope.bookingId}):counterpartyWorkspacePath(wantsAdminCounterparties(fd))):counterpartyReturn(fd,scope))
   }
   case "recordCommunication":{
    const adminEvent=eventArtistFormEvent(fd)
    if(adminEvent)await administrative(client,actor,req.signal,true)
    const booking=uuid(fd.get("id")).toLowerCase(),kind=str(fd,"kind"),details=str(fd,"details")
    if(!["email_sent","reply_received","follow_up"].includes(kind)||details.length<3||details.length>1500)
     throw Error("Invalid communication")
    const bookingQuery=client.from("admin_artist_bookings").select("id,event_id,status,follow_up_at").eq("id",booking)
    const {data,error}=await withRequestDeadline(3500,signal=>(adminEvent?bookingQuery.eq("event_id",adminEvent):bookingQuery).retry(false).abortSignal(signal).maybeSingle(),req.signal)
    if(error!==null||data?.id!==booking||adminEvent&&data.event_id!==adminEvent)throw Error("Booking not found")
    const receipt=await confirmPlatformInsert((noteId,signal)=>client.from("admin_artist_booking_communications").insert({
     id:noteId,booking_id:booking,kind,details
    }).select("id").retry(false).abortSignal(signal).maybeSingle(),8000,req.signal)
    const returnTo=(adminEvent?eventArtistWorkspacePath(adminEvent,{view:"booking",bookingId:booking}):artists+"/"+booking)+(adminEvent?"&":"?")+"communicationSaved="+receipt
    if(kind==="follow_up"&&data.follow_up_at&&["enquiry","negotiating"].includes(data.status)){
     const clear=client.from("admin_artist_bookings").update({follow_up_at:null,updated_at:new Date().toISOString()})
      .eq("id",booking).eq("follow_up_at",data.follow_up_at).in("status",["enquiry","negotiating"])
     const clearReply=await withRequestDeadline(3500,signal=>(adminEvent?clear.eq("event_id",adminEvent):clear).retry(false).abortSignal(signal).select("id,follow_up_at").maybeSingle(),req.signal).catch(()=>null)
     if(clearReply?.error!==null||clearReply.data?.id!==booking||clearReply.data.follow_up_at!==null)return redirect(returnTo+"&reminderUnconfirmed=1")
    }
    return redirect(returnTo)
   }
   case "createBooking":{
    const adminEvent=eventArtistFormEvent(fd),event=eventArtistId(fd.get("event_id"))
    if(!event||adminEvent&&adminEvent!==event)throw Error("Event not found")
    const adminTool=wantsAdminArtistRegister(fd)
    if(adminTool){
     if((actor.effective_role??actor.role)!=="admin"||actor.account_blocked)throw Error("Admin workspace required")
     await administrative(client,actor,req.signal,true)
    }
    if(adminEvent)await administrative(client,actor,req.signal,true)
    const artist=str(fd,"artist_name")
    const agencyInput=fd.get("agency_contact_id"),agency=eventArtistId(agencyInput),rider=str(fd,"rider_notes")
    const notes=str(fd,"internal_notes")
    const fee=bookingCreationFee(fd.get("fee_amount")),performance=str(fd,"performance_at")
    const date=bookingPerformanceTime(performance)
    if(!artist||artist.length>180||rider.length>5000||notes.length>5000||
     (agencyInput!==null&&agencyInput!==""&&!agency)||
     fee===undefined||
     date===undefined)throw Error("Invalid booking")
    const {data:exists,error:e}=await withRequestDeadline(3500,signal=>requestQueryOnce<{data:{id:string}|null;error:unknown}>(
     client.from("events").select("id").eq("id",event).maybeSingle(),signal),req.signal)
    if(e||exists?.id!==event)throw Error("Event not found")
    if(agency){
     const {data,error:agencyError}=await withRequestDeadline(3500,signal=>requestQueryOnce<{data:{id:string;kind:string}|null;error:unknown}>(
      client.from("admin_counterparties").select("id,kind").eq("id",agency).maybeSingle(),signal),req.signal)
     if(agencyError||data?.id!==agency||!["supplier","both"].includes(data.kind))throw Error("Agency not found")
    }
    const booking=await confirmPlatformInsert((rowId,signal)=>client.from("admin_artist_bookings").insert({
     id:rowId,artist_name:artist,event_id:event,agency_contact_id:agency,
     rider_notes:rider||null,internal_notes:notes||null,fee_amount:fee,
     performance_at:date,status:"enquiry",currency:"EUR"
    }).select("id").retry(false).abortSignal(signal).maybeSingle(),8000,req.signal)
    if(adminEvent)return redirect(eventArtistWorkspacePath(adminEvent,{view:"agreement",bookingId:booking}))
    if(adminTool)return redirect(fd.get("contract_context")==="1"?eventArtistWorkspacePath(event,{view:"agreement",bookingId:booking}):adminArtistRegisterPath)
    return redirect(fd.get("contract_context")==="1"?artists+"/"+booking+"/agreement":artists)
   }
   case "updateBooking":{
    const adminEvent=eventArtistFormEvent(fd)
    if(adminEvent)await administrative(client,actor,req.signal,true)
    const booking=uuid(fd.get("id")).toLowerCase(),status=str(fd,"status")
    const rider=str(fd,"rider_notes"),notesInput=str(fd,"internal_notes")
    if(!["enquiry","negotiating","confirmed","cancelled"].includes(status)||rider.length>5000||notesInput.length>5000)
     throw Error("Invalid booking")
    const edit=bookingDraftDetails(fd)
    if(edit===undefined)throw Error("Invalid booking details")
    const bookingQuery=client.from("admin_artist_bookings")
     .select("id,event_id,status,internal_notes,agency_contact_id,performance_at,fee_amount,updated_at,follow_up_at").eq("id",booking)
    const {data:old,error}=await withRequestDeadline(3500,signal=>(adminEvent?bookingQuery.eq("event_id",adminEvent):bookingQuery).retry(false).abortSignal(signal).maybeSingle(),req.signal)
    if(error||old?.id!==booking||adminEvent&&old.event_id!==adminEvent)throw Error("Booking not found")
    const transitions:Record<string,string[]>={enquiry:["enquiry","negotiating","cancelled"],
     negotiating:["negotiating","confirmed","cancelled"],confirmed:["confirmed","cancelled"],cancelled:["cancelled"]}
    if(!transitions[old.status]?.includes(status))throw Error("Invalid status transition")
    if(status!==old.status&&(["confirmed","cancelled"].includes(status)||
      ["confirmed","cancelled"].includes(old.status)))await administrative(client,actor,req.signal,true)
    if(edit&&(!["enquiry","negotiating"].includes(old.status)||edit.revision!==old.updated_at))throw Error("Concurrent booking change")
    const closed=["confirmed","cancelled"].includes(status)
    const followUp=bookingFollowUpUpdate(fd.get("follow_up_at"),old.follow_up_at,Date.now(),closed)
    if(!followUp)throw Error("Invalid follow-up date")
    const details=edit?.values??old
    const confirming=status==="confirmed"&&old.status!=="confirmed"
    if(confirming&&(!details.agency_contact_id||!details.performance_at||details.fee_amount===null||!old.updated_at))throw Error("Incomplete booking")
    if(details.agency_contact_id&&(confirming||edit&&details.agency_contact_id!==old.agency_contact_id)){
     const {data:agency,error:agencyError}=await withRequestDeadline(3500,signal=>requestQueryOnce<{data:{id:string;email:string|null;kind:string}|null;error:unknown}>(
      client.from("admin_counterparties").select("id,email,kind").eq("id",details.agency_contact_id).maybeSingle(),signal),req.signal)
     if(agencyError||!agency||agency.id!==details.agency_contact_id||
      !["supplier","both"].includes(agency.kind)||
      confirming&&(!agency.email||!emailValid(agency.email)))throw Error("Valid agency required")
    }
    const prior=(old.internal_notes??"").split("\n")
     .filter((v:string)=>/^\[\d{4}-\d{2}-\d{2}T.*\] \[(email_sent|reply_received|follow_up)\] \[[0-9a-f-]{36}\] /.test(v))
    const notes=[notesInput,...prior].filter(Boolean).join("\n")
    let q=client.from("admin_artist_bookings").update({
     ...edit?.values,status,rider_notes:rider||null,internal_notes:notes||null,
     ...followUp,
     updated_at:new Date().toISOString()
    }).eq("id",booking).eq("status",old.status)
    if(adminEvent)q=q.eq("event_id",adminEvent)
    if(edit||confirming)q=q.eq("updated_at",edit?.revision??old.updated_at)
    else if("follow_up_at" in followUp&&!closed)q=old.follow_up_at===null?q.is("follow_up_at",null):q.eq("follow_up_at",old.follow_up_at)
    q=old.internal_notes===null?q.is("internal_notes",null):q.eq("internal_notes",old.internal_notes)
    await confirmPlatformRow(booking,(_rowId,signal)=>q.select("id").retry(false).abortSignal(signal).maybeSingle(),8000,req.signal)
    return redirect(adminEvent?eventArtistWorkspacePath(adminEvent,{view:"booking",bookingId:booking}):edit?artists+"/"+booking:artists)
   }
   case "save":{
    const values=Object.fromEntries(billingFields.map(k=>[k,str(fd,k)])) as Record<string,string>
    if(Object.values(values).some(v=>v.length>300||/[\u0000-\u001f]/.test(v)))
     return redirect(settings+"?billing=error")
    values.country_code=values.country_code.toUpperCase()
    values.enterprise_number=normalizeEnterprise(values.enterprise_number,values.country_code)
    values.vat_number=values.vat_number.replace(/[.\s-]/g,"").toUpperCase()
    values.iban=values.iban.replace(/\s/g,"").toUpperCase()
    const existing=await readBillingRevision(signal=>client.from("admin_billing_profile")
     .select("singleton,updated_at").eq("singleton",true).retry(false).abortSignal(signal).maybeSingle(),req.signal)
    if((existing?.updated_at??"")!==str(fd,"version"))
     return redirect(settings+"?billing=error")
    try{
     await confirmBillingProfile(signal=>(existing?
      client.from("admin_billing_profile").update(values).eq("singleton",true).eq("updated_at",existing.updated_at):
      client.from("admin_billing_profile").insert({...values,singleton:true}))
      .select("singleton").retry(false).abortSignal(signal),req.signal)
    }catch(error){
     if(error instanceof PlatformOperationFailure&&error.kind==="unknown")throw error
     return redirect(settings+"?billing=error")
    }
    return done()
   }
   case "approve":{
    const profile=await readBillingRevision(signal=>client.from("admin_billing_profile")
     .select("*").eq("singleton",true).retry(false).abortSignal(signal).maybeSingle(),req.signal)
    if(!profile||profile.updated_at!==fd.get("version")||
     peppolPartyIssues(billingParty(profile) as any,"seller").length)
     return redirect(settings+"?billing=error")
    try{
     await confirmBillingProfile(signal=>client.from("admin_billing_profile")
      .update({approved_by:actor.id,approved_at:new Date().toISOString()})
      .eq("singleton",true).eq("updated_at",profile.updated_at).select("singleton").retry(false).abortSignal(signal),req.signal)
    }catch(error){
     if(error instanceof PlatformOperationFailure&&error.kind==="unknown")throw error
     return redirect(settings+"?billing=error")
    }
    return done()
   }
   case "receive":{
    const quantity=Number(fd.get("quantity"))
    if(!Number.isInteger(quantity)||quantity<1||quantity>100000)throw Error("Invalid receipt")
    const args={p_request:uuid(fd.get("request")),p_line:uuid(fd.get("line")),
     p_item:uuid(fd.get("item")),p_quantity:quantity}
    await confirmInventoryPurchase(()=>client.rpc("upt_receive_invoice_inventory",args) as unknown as InventoryPurchaseQuery,8000,req.signal)
    return done()
   }
   case "saveCase":{
    const kind=str(fd,"kind"),action=str(fd,"action")||"create"
    if(!["logistics","permits","tasks"].includes(kind))throw Error("Invalid case type")
    const table="admin_operational_obligations",id=str(fd,"id")
    if(action==="create"||action==="edit"){
     const title=str(fd,"title"),details=str(fd,"details")
     if(title.length<3||title.length>180||details.length>4000)throw Error("Invalid case")
     const due=administrationDeadline(str(fd,"deadline"))
     if(action==="create"){
      const event=str(fd,"event")
      const eventId=event?uuid(event):null
      await confirmPlatformInsert((newId,signal)=>client.from(table).insert({
       id:newId,kind,title,details,event_id:eventId,due_at:due,created_by:actor.id
      }).select("id").retry(false).abortSignal(signal).maybeSingle(),8000,req.signal)
     }else{
      const status=str(fd,"status")
      if(!["open","rejected"].includes(status))throw Error("Invalid case state")
      await confirmPlatformRow(uuid(id).toLowerCase(),(rowId,signal)=>client.from(table).update({title,details,due_at:due})
       .eq("id",rowId).eq("kind",kind).eq("status",status)
       .eq("updated_at",str(fd,"updated_at")).select("id").retry(false).abortSignal(signal).maybeSingle(),8000,req.signal)
     }
    }else{
     if(!["submitted","approved","rejected","completed"].includes(action))
      throw Error("Invalid case transition")
     if(["approved","rejected"].includes(action)){
      await administrative(client,actor,req.signal,true)
      const {data,error}=await withRequestDeadline(3500,signal=>client.from(table).select("created_by")
       .eq("id",uuid(id)).eq("kind",kind).eq("status","submitted").retry(false).abortSignal(signal).maybeSingle(),req.signal)
       .catch(()=>{throw new AdministrationAccessUnavailable()})
      if(error||!data)throw Error("Submitted case not found")
     }
     const status=str(fd,"status"),note=str(fd,"note")
     if(note.length>2000||action==="rejected"&&note.length<3)throw Error("Reason missing")
     const changes=action==="rejected"?{status:action,review_note:note}:{status:action}
     await confirmPlatformRow(uuid(id).toLowerCase(),(rowId,signal)=>client.from(table).update(changes).eq("id",rowId)
      .eq("kind",kind).eq("status",status).eq("updated_at",str(fd,"updated_at"))
      .select("id").retry(false).abortSignal(signal).maybeSingle(),8000,req.signal)
    }
    return done()
   }
   case "saveReferences":{
    const docId=uuid(fd.get("document_id")).toLowerCase()
    const status=await peppolWriteStatus(docId,signal=>client.from("admin_financial_documents")
     .select("id,status").eq("id",docId).retry(false).abortSignal(signal).maybeSingle(),req.signal)
    if(!status||status==="void")return redirect(finance+"?error=1")
    if(status!=="draft")await administrative(client,actor,req.signal,true)
    const buyer=str(fd,"buyer_reference"),order=str(fd,"order_reference")
    const date=str(fd,"delivery_date"),country=str(fd,"delivery_country").toUpperCase()
    const validDate=!date||/^\d{4}-\d{2}-\d{2}$/.test(date)&&
     Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date
    if(buyer.length>200||order.length>200||/[\u0000-\u001f]/.test(buyer+order)||
      !validDate||country&&!/^[A-Z]{2}$/.test(country))
     return redirect(finance+"?error=1")
    try{
     await confirmPlatformRow(docId.toLowerCase(),(rowId,signal)=>client.from("admin_financial_documents").update({
     buyer_reference:buyer||null,order_reference:order||null,
     delivery_date:date||null,delivery_country:country||null
    }).eq("id",rowId).eq("status",status).select("id").retry(false).abortSignal(signal).maybeSingle(),8000,req.signal)
    }catch(error){
     if(error instanceof PlatformOperationFailure&&error.kind==="rejected")return redirect(finance+"?error=1")
     throw error
    }
    return done()
   }
   case "saveLine":{
    const line=uuid(fd.get("line_id")),docId=uuid(fd.get("document_id")).toLowerCase()
    const unit=str(fd,"unit_code")||"C62",category=str(fd,"vat_category"),reason=str(fd,"vat_exemption_reason")
    if(!/^[A-Z0-9]{1,3}$/.test(unit)||
       category&&!(peppolVatCategories as readonly string[]).includes(category)||
       reason.length>500||/[\u0000-\u001f]/.test(reason))
     return redirect(finance+"?error=1")
    const status=await peppolWriteStatus(docId,signal=>client.from("admin_financial_documents")
     .select("id,status").eq("id",docId).retry(false).abortSignal(signal).maybeSingle(),req.signal)
    if(status!=="draft")return redirect(finance+"?error=1")
    try{
     await confirmPlatformRow(line.toLowerCase(),(rowId,signal)=>client.from("admin_financial_lines").update({
     unit_code:unit,vat_category:category||null,vat_exemption_reason:reason||null
    }).eq("id",rowId).eq("document_id",docId).select("id").retry(false).abortSignal(signal).maybeSingle(),8000,req.signal)
    }catch(error){
     if(error instanceof PlatformOperationFailure&&error.kind==="rejected")return redirect(finance+"?error=1")
     throw error
    }
    return done()
   }
   default:return failure(404,"unknown_action")
  }
 }catch(error){
  if(error instanceof AdministrationAccessUnavailable)return failure(503,"action_unavailable")
  return error instanceof PlatformOperationFailure&&(error.kind==="unknown"||selected.endsWith("#receive")||selected.includes("/counterparties/")&&wantsInlineCounterpartySave(fd))?platformOperationFailure(req,error):failure(422,"action_failed")
 }
}
