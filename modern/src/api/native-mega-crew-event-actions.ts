import {saveWorkplace} from "../../../lib/crew/workplace-maintenance.ts"
import {PlatformOperationFailure,platformOperationFailure} from "../../../lib/administration/platform-operation-receipts.ts"
import {parseWorkplaceUpdate} from "../shared/workplace-update-form.ts"
import {confirmEventLifecycle,EventConfigurationUnconfirmed,eventConfigurationUnconfirmedMessage} from '../../../lib/events/event-configuration-receipt.ts'
// Eighth source-exact original action wave: event creation, safe staffing,
// responsible coverage and lifecycle state. Same screens; QA writes disabled.
import {z} from "zod"
import {confirmResponsibleAssignment,ResponsibleAssignmentFailure,responsibleAssignmentFailure} from "../../../lib/crew/responsible-assignment-result.ts"
import {eventWorkplaceRecoveryPath} from "../../../lib/events/event-command-navigation.ts"
import {tryEventWorkplaceSetup} from "../../../lib/events/workplace-setup.ts"
import {fetchFacebookEventInfo} from "../../../lib/facebook-event.ts"
import {workplaceCapacityIsValid} from "../../../lib/workplace-capacity.ts"
import type {NativeAdminActionDb} from "./native-admin-actions.ts"
import {approvedAdmin,parseMegaRequest,uuid,option,done,failure,redirect,capacityActionFailure} from "./native-mega-helpers.ts"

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
const num=(max=10000)=>z.coerce.number().int().min(0).max(max)
const fail=(msg="action_failed")=>failure(422,msg)
const requireValid=(result:{error:unknown})=>{if(result.error)throw Error("Original database write rejected")}
function dates(fd:FormData,from:string,to:string){
 const start=datetime.parse(fd.get(from)),end=datetime.parse(fd.get(to))
 if(Date.parse(end)<=Date.parse(start))throw Error("End must follow start")
 return [start,end] as const
}
function location(fd:FormData,override?:{venue?:string|null;address?:string|null}){
 const venue=String(override?.venue??fd.get("venue")??"").trim().slice(0,200)
 const address=String(override?.address??fd.get("address")??"").trim().slice(0,500)
 const latRaw=override?.address||override?.venue?"":String(fd.get("latitude")||"").trim()
 const lonRaw=override?.address||override?.venue?"":String(fd.get("longitude")||"").trim()
 const latitude=latRaw?z.coerce.number().min(-90).max(90).parse(latRaw):null
 const longitude=lonRaw?z.coerce.number().min(-180).max(180).parse(lonRaw):null
 if((latitude===null)!==(longitude===null))throw Error("Invalid geographic location")
 return {venue,address,latitude,longitude}
}
function capacities(fd:FormData){
 const minimumStaff=num().parse(fd.get("minimum_staff")||0)
 const targetStaff=num().parse(fd.get("target_staff")||0)
 const maxRaw=String(fd.get("maximum_staff")||"").trim()
 const maximumStaff=maxRaw?num().parse(maxRaw):null
 if(!workplaceCapacityIsValid({workplaceId:"form",
   minimumStaff,targetStaff,maximumStaff}))throw Error("Invalid capacity")
 return {minimum_staff:minimumStaff,target_staff:targetStaff,maximum_staff:maximumStaff}
}
function memberRole(role:string){
 return role==="responsible_lead"?"responsible_lead":role==="admin"?"admin":"employee"
}
async function makeEvent(fd:FormData,db:any,actor:string,variant:"events"|"uptilldawn"){
 const fb=String(fd.get("facebook_event_url")||"").trim()
 const imported=fb?await fetchFacebookEventInfo(fb):null
 const name=title.parse(imported?.name||String(fd.get("name")||"").trim())
 const start=imported?.startAt||(String(fd.get("start_at")||"").trim()?
  datetime.parse(fd.get("start_at")):null)
 const end=imported?.endAt||(String(fd.get("end_at")||"").trim()?
  datetime.parse(fd.get("end_at")):null)
 if(!start||!end||Date.parse(end)<=Date.parse(start))throw Error("Invalid event time")
 const place=location(fd,{venue:imported?.venue||undefined,address:imported?.address||undefined})
 const row:Record<string,unknown>={
  name,...place,start_at:start,end_at:end,start_date:start,end_date:end,
  facebook_event_url:fb?(imported?.sourceUrl||fb):null,
  checkin_radius_m:z.coerce.number().int().min(10).max(10000).parse(fd.get("radius")||100),
  created_by:actor
 }
 const reg=String(fd.get("registration_deadline")||"").trim()
 const deadline=reg?datetime.parse(reg):start
 if(Date.parse(deadline)>Date.parse(start))throw Error("Registration cutoff after start")
 const capacity=String(fd.get("max_joiners")||"").trim()
 row.registration_deadline=deadline
 row.max_joiners=capacity?num().min(1).parse(capacity):null
 if(variant==="events")row.image_url=imported?.imageUrl||null
 if(variant==="events"){
  const {data,error}=await db.from("events").insert(row).select("id").single()
  if(error||!data)throw Error("Event insertion failed")
  const eventId=uuid(data.id)
  const setupComplete=await tryEventWorkplaceSetup(()=>db.rpc("upt_sync_workplace_catalog_to_event",{p_event:eventId}))
  if(!setupComplete)return eventWorkplaceRecoveryPath(fd.get("event_workspace"),eventId,true)
 }else requireValid(await db.from("events").insert(row))
}
async function addMember(fd:FormData,db:any,bulk:boolean){
 const event=uuid(fd.get("event_id"))
 const ids=[...new Set((bulk?fd.getAll("user_id"):[fd.get("user_id")]).map(uuid))]
 if(!ids.length)throw Error("No staff selected")
 if(!bulk){
  const target=ids[0]
  const [{data:p,error:profileError},{data:a,error:availabilityError}]=await Promise.all([
   db.rpc("upt_admin_profiles").select("approved,role").eq("id",target).single(),
   db.from("event_availability").select("response").eq("event_id",event)
    .eq("user_id",target).maybeSingle()
  ])
  if(profileError||availabilityError||!p?.approved||a?.response!=="can")
   throw Error("Staff not available")
  requireValid(await db.from("event_members").upsert({
   event_id:event,user_id:target,event_role:memberRole(p.role)
  },{onConflict:"event_id,user_id"}))
 }else{
  const [{data:available,error:avError},{data:approved,error:pError}]=await Promise.all([
   db.from("event_availability").select("user_id").eq("event_id",event)
    .eq("response","can").in("user_id",ids),
   db.rpc("upt_admin_profiles").select("id,role").eq("approved",true).in("id",ids)
  ])
  if(avError||pError)throw Error("Availability lookup failed")
  const allowed=new Set((available||[]).map((row:{user_id:string})=>row.user_id))
  const roles=new Map((approved||[]).map((row:{id:string;role:string})=>[row.id,row.role]))
  if(ids.some(id=>!allowed.has(id)||!roles.has(id)))throw Error("Staff selection stale")
  requireValid(await db.from("event_members").upsert(ids.map(user_id=>({
   event_id:event,user_id,event_role:memberRole(roles.get(user_id) as string)
  })),{onConflict:"event_id,user_id"}))
 }
}
async function assignCrewShift(fd:FormData,db:any){
 const event=uuid(fd.get("event_id")),target=uuid(fd.get("user_id"))
 const workplace=uuid(fd.get("workplace_id"))
 const [start,end]=dates(fd,"start","end")
 const roleName=title.parse(fd.get("role_name")||"Personeel")
 const kind=z.enum(["event","setup","breakdown"]).parse(fd.get("shift_kind")||"event")
 const {error}=await db.rpc("upt_assign_available_crew_shift",{
  p_event:event,p_workplace:workplace,p_user:target,p_role_name:roleName,
  p_start:start,p_end:end,p_overlap_allowed:fd.get("overlap_allowed")==="on",p_shift_kind:kind
 })
 return error
}
async function setResponsible(fd:FormData,db:NativeAdminActionDb,assign:boolean){
 const workplace=uuid(fd.get("workplace_id")),user=uuid(fd.get("user_id"))
 await confirmResponsibleAssignment(()=>db.rpc("upt_admin_set_responsible_assignment",{
  p_workplace:workplace,p_user:user,p_assign:assign,
 }))
}
export async function megaCrewEventResponse(
 req:Request,db:NativeAdminActionDb,selected:MegaCrewEventId
):Promise<Response>{
 const state=selected.endsWith("WithState")?1:0
 const parsed=await parseMegaRequest(req,db,selected,state as 0|1)
 if(!parsed.ok)return parsed.response
 const {fd,db:client,actor}=parsed
 if(!await approvedAdmin(client,actor))return fail()
 const action=selected.split("#")[1]
 try{
  switch(action){
   case "createEvent":{
    const recovery=await makeEvent(fd,client,actor.id,
     selected.startsWith("lib/actions/events.ts")?"events":"uptilldawn")
    if(recovery)return redirect(recovery)
    break
   }
   case "archiveEventWithState":
   case "restoreEventWithState":{
    const event=uuid(fd.get("event_id"))
    const reason=String(fd.get("reason")||"").trim()
    const command=action==="restoreEventWithState"?
     {rpc:"upt_restore_event",args:{p_event:event,p_reason:reason||undefined}}:
     fd.get("force")==="on"?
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
    const event=uuid(fd.get("event_id"))
    const [start,end]=dates(fd,"default_shift_start","default_shift_end")
    const requested=String(fd.get("sort_order")||"").trim()
    let order:number
    if(requested)order=num().parse(requested)
    else{
     const {data,error}=await client.from("workplaces").select("sort_order")
      .eq("event_id",event).order("sort_order",{ascending:false}).limit(1).maybeSingle()
     if(error)throw Error("Workplace sequence lookup failed")
     order=Math.min(10000,(data?.sort_order??-10)+10)
    }
    requireValid(await client.from("workplaces").insert({
     event_id:event,name:title.parse(fd.get("name")),description:option(fd,"description",1000)||null,
     sort_order:order,default_shift_start:start,default_shift_end:end,
     is_active:true,...capacities(fd)
    }))
    break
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
   case "addEventMember":await addMember(fd,client,false);break
   case "addAvailableEventMembers":await addMember(fd,client,true);break
   case "assignAvailableCrewShift":{
    const error=await assignCrewShift(fd,client)
    if(error)return capacityActionFailure(error)??fail()
    break
   }
   case "assignResponsible":await setResponsible(fd,client,true);return done({saved:true})
   case "demoteResponsibleToStaff":await setResponsible(fd,client,false);return done({saved:true})
   default:return failure(404,"unknown_action")
  }
  return done()
 }catch(error){
  if(error instanceof PlatformOperationFailure)return platformOperationFailure(req,error)
  if(error instanceof ResponsibleAssignmentFailure)return responsibleAssignmentFailure(req,error)
  if(selected.endsWith("WithState"))
   return done({error:selected.includes("restore")?"Evenement herstellen mislukt.":"Evenement archiveren mislukt."})
  return fail()
 }
}
