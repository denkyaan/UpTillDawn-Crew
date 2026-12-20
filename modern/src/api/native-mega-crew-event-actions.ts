import {checklistFormCheckbox,checklistFormText} from '../../../lib/crew/checklist-form-fields.ts'
import {EventCreateFormError,eventRowReceipt,parseEventCreate} from '../shared/event-create-form.ts'
import {insertWorkplace,saveWorkplace} from "../../../lib/crew/workplace-maintenance.ts"
import {PlatformOperationFailure,platformOperationFailure} from "../../../lib/administration/platform-operation-receipts.ts"
import {parseWorkplaceCreation,parseWorkplaceUpdate} from "../shared/workplace-update-form.ts"
import {confirmEventConfiguration,confirmEventLifecycle,EventConfigurationUnconfirmed,eventConfigurationUnconfirmedMessage,eventConfigurationUnconfirmedResponse} from '../../../lib/events/event-configuration-receipt.ts'
// Eighth source-exact original action wave: event creation, safe staffing,
// responsible coverage and lifecycle state. Same screens; QA writes disabled.
import {z} from "zod"
import {confirmResponsibleAssignment,ResponsibleAssignmentFailure,responsibleAssignmentFailure} from "../../../lib/crew/responsible-assignment-result.ts"
import {eventWorkplaceRecoveryPath} from "../../../lib/events/event-command-navigation.ts"
import {tryEventWorkplaceSetup} from "../../../lib/events/workplace-setup.ts"
import {confirmShiftPlan,ShiftPlanUnconfirmed,shiftPlanUnconfirmedResponse} from '../../../lib/crew/shift-change-request-receipt.ts'
import {confirmEventMemberWrite,eventMemberReceiptFields,eventMemberRole} from '../../../lib/crew/event-member-receipt.ts'
import {requestQueryOnce,withRequestDeadline} from "../../../lib/request-deadline.ts"
import {fetchFacebookEventInfo} from "../../../lib/facebook-event.ts"
import {platformRpcOnce,type NativeAdminActionDb} from "./native-admin-actions.ts"
import {hasAdminRole,parseMegaRequest,uuid,done,failure,redirect,capacityActionFailure} from "./native-mega-helpers.ts"

export const megaCrewEventActionIds=[
 "lib/actions/events.ts#createEvent",
 "lib/actions/events.ts#archiveEventWithState",
 "lib/actions/events.ts#restoreEventWithState",
 "lib/actions/uptilldawn.ts#createEvent",
 "lib/actions/uptilldawn.ts#addWorkplace",
 "lib/actions/uptilldawn.ts#updateWorkplace",
 "lib/actions/uptilldawn.ts#addEventMember",
 "lib/actions/uptilldawn.ts#addAvailableEventMembers",
 "lib/actions/uptilldawn.ts#assignAvailableCrewShift",
 "lib/actions/uptilldawn.ts#assignResponsible",
 "lib/actions/uptilldawn.ts#demoteResponsibleToStaff",
] as const
export type MegaCrewEventId=typeof megaCrewEventActionIds[number]
const ids=new Set<string>(megaCrewEventActionIds)
export const megaCrewEventAllowed=(id:string|null):id is MegaCrewEventId=>typeof id==="string"&&ids.has(id)
const title=z.string().trim().min(1).max(200)
const datetime=z.string().datetime({offset:true})
const fail=(msg="action_failed")=>failure(422,msg)
const requireValid=(result:{error:unknown})=>{if(result.error)throw Error("Original database write rejected")}
function dates(fd:FormData,from:string,to:string){
 const start=datetime.parse(checklistFormText(fd,from)),end=datetime.parse(checklistFormText(fd,to))
 if(Date.parse(end)<=Date.parse(start))throw Error("End must follow start")
 return [start,end] as const
}
async function makeEvent(fd:FormData,db:any,actor:string,variant:"events"|"uptilldawn",signal:AbortSignal){
 const fb=String(fd.get("facebook_event_url")||"").trim()
 let imported:Awaited<ReturnType<typeof fetchFacebookEventInfo>>|null
 try{
  signal.throwIfAborted()
  imported=fb?await withRequestDeadline(8_000,attempt=>fetchFacebookEventInfo(fb,attempt),signal):null
  signal.throwIfAborted()
 }
 catch{return variant==='events'?done({code:'event_create_import_unavailable'},false):fail()}
 const {image_url,...row}=parseEventCreate(fd,actor,imported,fb)
 if(variant==="uptilldawn"){
  requireValid(await db.from("events").insert(row))
  return done()
 }
 const eventId=await confirmEventConfiguration(async deadline=>eventRowReceipt(await db.from("events").insert({...row,image_url})
  .select("id").retry(false).abortSignal(deadline).single()),{signal})
 if(!eventId)return done({code:"event_create_rejected"},false)
 const setupComplete=await tryEventWorkplaceSetup(()=>db.rpc("upt_sync_workplace_catalog_to_event",{p_event:eventId}),signal)
 if(!setupComplete)return redirect(eventWorkplaceRecoveryPath(fd.get("event_workspace"),eventId,true))
 return done({saved:true})
}
class EventAvailabilityUnavailable extends Error {}
function eventAvailability<T>(load:(signal:AbortSignal)=>PromiseLike<T>,parent:AbortSignal){
 return withRequestDeadline(3500,load,parent).catch(()=>{throw new EventAvailabilityUnavailable()})
}
async function addMember(fd:FormData,db:any,bulk:boolean,parent:AbortSignal){
 const event=uuid(checklistFormText(fd,"event_id"))
 const ids=[...new Set((bulk?fd.getAll("user_id"):[checklistFormText(fd,"user_id")]).map(uuid))]
 if(!ids.length)throw Error("No staff selected")
 if(!bulk){
  const target=ids[0]
  const [{data:p,error:profileError},{data:a,error:availabilityError}]=await eventAvailability(signal=>Promise.all([
   requestQueryOnce<{data:{approved:boolean;role:string}|null;error:unknown}>(db.rpc("upt_admin_profiles")
    .select("approved,role").eq("id",target).single(),signal),
   requestQueryOnce<{data:{response:string}|null;error:unknown}>(db.from("event_availability")
    .select("response").eq("event_id",event).eq("user_id",target).maybeSingle(),signal),
  ]),parent)
  if(profileError||availabilityError)throw new EventAvailabilityUnavailable()
  if(p?.approved!==true||a?.response!=="can")
   throw Error("Staff not available")
  const row={event_id:event,user_id:target,event_role:eventMemberRole(p.role)}
  await confirmEventMemberWrite([row],signal=>requestQueryOnce(db.from("event_members")
   .upsert(row,{onConflict:"event_id,user_id"}).select(eventMemberReceiptFields),signal),parent)
 }else{
  const [{data:available,error:avError},{data:approved,error:pError}]=await eventAvailability(signal=>Promise.all([
   requestQueryOnce<{data:{user_id:string}[]|null;error:unknown}>(db.from("event_availability")
    .select("user_id").eq("event_id",event).eq("response","can").in("user_id",ids),signal),
   requestQueryOnce<{data:{id:string;role:string}[]|null;error:unknown}>(db.rpc("upt_admin_profiles")
    .select("id,role").eq("approved",true).in("id",ids),signal),
  ]),parent)
  if(avError||pError)throw new EventAvailabilityUnavailable()
  const allowed=new Set((available||[]).map((row:{user_id:string})=>row.user_id))
  const roles=new Map((approved||[]).map((row:{id:string;role:string})=>[row.id,row.role]))
  if(ids.some(id=>!allowed.has(id)||!roles.has(id)))throw Error("Staff selection stale")
  const rows=ids.map(user_id=>({event_id:event,user_id,event_role:eventMemberRole(roles.get(user_id))}))
  await confirmEventMemberWrite(rows,signal=>requestQueryOnce(db.from("event_members")
   .upsert(rows,{onConflict:"event_id,user_id"}).select(eventMemberReceiptFields),signal),parent)
 }
}
async function assignCrewShift(fd:FormData,db:NativeAdminActionDb,signal:AbortSignal){
 const event=uuid(checklistFormText(fd,"event_id")),target=uuid(checklistFormText(fd,"user_id"))
 const workplace=uuid(checklistFormText(fd,"workplace_id"))
 const [start,end]=dates(fd,"start","end")
 const roleName=title.parse(checklistFormText(fd,"role_name")||"Personeel")
 const kind=z.enum(["event","setup","breakdown"]).parse(checklistFormText(fd,"shift_kind")||"event")
 const overlap=checklistFormText(fd,"overlap_allowed")==="on"
 return confirmShiftPlan(()=>db.rpc("upt_assign_available_crew_shift",{
  p_event:event,p_workplace:workplace,p_user:target,p_role_name:roleName,
  p_start:start,p_end:end,p_overlap_allowed:overlap,p_shift_kind:kind
 }),"created",signal)
}
async function setResponsible(fd:FormData,db:NativeAdminActionDb,assign:boolean,parent:AbortSignal){
 const workplace=uuid(checklistFormText(fd,"workplace_id")),user=uuid(checklistFormText(fd,"user_id"))
 await confirmResponsibleAssignment(signal=>{
  const pending=db.rpc("upt_admin_set_responsible_assignment",{
   p_workplace:workplace,p_user:user,p_assign:assign,
  })
  type Operation=typeof pending&{
   retry?:(enabled:boolean)=>Operation
   abortSignal?:(active:AbortSignal)=>Operation
  }
  const action=pending as Operation
  const once=action.retry?.(false)??action
  return once.abortSignal?.(signal)??once
 },undefined,parent)
}
export async function megaCrewEventResponse(
 req:Request,db:NativeAdminActionDb,selected:MegaCrewEventId
):Promise<Response>{
 const state=selected.endsWith("WithState")?1:0
 const parsed=await parseMegaRequest(req,db,selected,state as 0|1,undefined,req.signal,async (client,actor,signal)=>{
  if(!hasAdminRole(actor))return false
  const {data,error}=await platformRpcOnce(client,"upt_is_admin",{uid:actor.id},signal)
  if(error)throw Error("Event permissions unavailable")
  return data===true
 })
 if(!parsed.ok)return parsed.response
 const {fd,db:client,actor}=parsed
 const action=selected.split("#")[1]
 try{
  switch(action){
   case "createEvent":return await makeEvent(fd,client,actor.id,
    selected.startsWith("lib/actions/events.ts")?"events":"uptilldawn",req.signal)
   case "archiveEventWithState":
   case "restoreEventWithState":{
    const event=uuid(checklistFormText(fd,"event_id"))
    const reason=(checklistFormText(fd,"reason")??"").trim()
    const force=action==="archiveEventWithState"&&checklistFormCheckbox(fd,"force")
    const command=action==="restoreEventWithState"?
     {rpc:"upt_restore_event",args:{p_event:event,p_reason:reason||undefined}}:
     force?
      {rpc:"upt_force_archive_event",args:{p_event:event,p_reason:reason}}:
      {rpc:"upt_archive_event",args:{p_event:event}}
    try{
     const result=await confirmEventLifecycle(()=>client.rpc(command.rpc,command.args),{signal:req.signal})
     return result.confirmed?done({error:null}):done({error:
      action==="restoreEventWithState"?"Evenement herstellen mislukt.":"Evenement archiveren mislukt."},false)
    }catch(error){
     if(!(error instanceof EventConfigurationUnconfirmed))throw error
     return done({error:eventConfigurationUnconfirmedMessage(req),unconfirmed:true},false)
    }
   }
   case "addWorkplace":{
    const input=parseWorkplaceCreation(fd)
    if("code" in input)return done({code:input.code},false)
    const result=await insertWorkplace(input.values.sort_order,
     signal=>client.from("workplaces").select("sort_order").eq("event_id",input.event).order("sort_order",{ascending:false})
      .limit(1).retry(false).abortSignal(signal).maybeSingle(),
     (id,order,signal)=>client.from("workplaces").insert({...input.values,id,event_id:input.event,sort_order:order})
      .select("id").retry(false).abortSignal(signal).maybeSingle(),req.signal)
    return done(result,"saved" in result)
   }
   case "updateWorkplace":{
    const input=parseWorkplaceUpdate(fd)
    if("code" in input)return done({code:input.code},false)
    const result=await saveWorkplace(input.id,
     signal=>client.from("workplaces").select("event_id").eq("id",input.id).retry(false).abortSignal(signal).single(),
     (id,eventId,signal)=>client.from("workplaces").update(input.values).eq("id",id).eq("event_id",eventId)
      .select("id").retry(false).abortSignal(signal).maybeSingle(),req.signal)
    return done(result,"saved" in result)
   }
   case "addEventMember":await addMember(fd,client,false,req.signal);break
   case "addAvailableEventMembers":await addMember(fd,client,true,req.signal);break
   case "assignAvailableCrewShift":{
    const result=await assignCrewShift(fd,client,req.signal)
    if(!result.confirmed)return capacityActionFailure(result.error)??fail()
    return done({saved:true})
   }
   case "assignResponsible":await setResponsible(fd,client,true,req.signal);return done({saved:true})
   case "demoteResponsibleToStaff":await setResponsible(fd,client,false,req.signal);return done({saved:true})
   default:return failure(404,"unknown_action")
  }
  return done()
 }catch(error){
  if(error instanceof EventCreateFormError)
   return selected==="lib/actions/events.ts#createEvent"?done({code:error.code},false):fail()
  if(error instanceof EventAvailabilityUnavailable)return failure(503,"action_unavailable")
  if(error instanceof EventConfigurationUnconfirmed)return eventConfigurationUnconfirmedResponse(req)
  if(error instanceof PlatformOperationFailure)return platformOperationFailure(req,error)
  if(error instanceof ShiftPlanUnconfirmed)return shiftPlanUnconfirmedResponse(req)
  if(error instanceof ResponsibleAssignmentFailure)return responsibleAssignmentFailure(req,error)
  if(selected.endsWith("WithState"))
   return done({error:selected.includes("restore")?"Evenement herstellen mislukt.":"Evenement archiveren mislukt."},false)
  return fail()
 }
}
