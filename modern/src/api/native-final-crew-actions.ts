import {checklistFormCheckbox,checklistFormText,selectedBriefingDocument} from '../../../lib/crew/checklist-form-fields.ts'

import {requestQueryOnce,withRequestDeadline,type CancellableQuery} from "../../../lib/request-deadline.ts"
import {priceListDocumentTitle,eventDocumentDescriptionPreview} from '../../../lib/crew/price-list-document-title.ts'
import {confirmAssignedTaskCreation,confirmedTaskCleanup,saveTaskAssignments,TaskSaveUnconfirmed,taskWriteUnconfirmed} from "../../../lib/crew/task-assignment-confirmation.ts"
import {confirmDriverTripSave} from "../../../lib/operations/driver-trip-save-receipt.ts"
import {driverTripShiftEligibility} from "../../../lib/operations/driver-trip-shift-observation.ts"
import {parseDriverRouteEstimate,parseDriverRoutePoint} from "../../../lib/operations/driver-route-estimate.ts"
import {confirmWorkAttachment,confirmWorkInstructionCreation,editWorkWithAttachments,requireWorkAttachmentCapacity,WorkAttachmentCountUnavailable,workAttachmentCountUnavailableResponse,WorkAttachmentUnconfirmed,workAttachmentUnconfirmedResponse} from "../../../lib/crew/work-attachment-confirmation.ts"
import {CREW_ATTACHMENT_BATCH_LIMIT,CREW_BRIEFING_BODY_LIMIT} from "../../../lib/crew-briefing-template.ts"
import {parseBrusselsRosterTime} from "../../../lib/administration/roster-local-time.ts"
import {confirmUploadedEventDocument,eventDocumentUnconfirmedResponse,EventDocumentUnconfirmed,eventDocumentUploadField,uploadEventDocumentOnce} from "../../../lib/crew/event-document-write-confirmation.ts"
// Final native action bundle — original crew briefings, personal instructions,
// assigned tasks, event documents and driver trips. The deployed Main QA Worker
// still blocks all writes; every entrypoint additionally verifies signed identity.
// Source of truth: lib/actions/uptilldawn.ts.
import {z} from "zod"
import {readBoundedUpstreamJson} from "./native-bounded-upstream.ts"
import {safeUploadName,validateUploadSecurity} from "../../../lib/upload-security.ts"
import {platformRpcOnce,type NativeAdminActionDb} from "./native-admin-actions.ts"
import {parseBoundedMegaRequest,approvedAdmin,uuid,done,failure,type MegaDb,type AuthContext} from "./native-mega-helpers.ts"

export const finalCrewActionIds=[
 "lib/actions/uptilldawn.ts#createBriefing",
 "lib/actions/uptilldawn.ts#createPersonalInstruction",
 "lib/actions/uptilldawn.ts#updateBriefing",
 "lib/actions/uptilldawn.ts#updatePersonalInstruction",
 "lib/actions/uptilldawn.ts#createTask",
 "lib/actions/uptilldawn.ts#createEventDocument",
 "lib/actions/uptilldawn.ts#createPriceListDocument",
 "lib/actions/uptilldawn.ts#createDriverTransportTask",
] as const
export type FinalCrewActionId=typeof finalCrewActionIds[number]
const registered=new Set<string>(finalCrewActionIds)
export const finalCrewActionAllowed=(id:string|null):id is FinalCrewActionId=>
 typeof id==="string"&&registered.has(id)

const title=z.string().trim().min(1).max(200)
const longText=z.string().trim().min(1).max(CREW_BRIEFING_BODY_LIMIT)
const fileExtension:Record<string,string>={
 "image/jpeg":"jpg","image/png":"png","image/webp":"webp",
 "video/mp4":"mp4","video/webm":"webm","video/quicktime":"mov",
 "application/pdf":"pdf","text/plain":"txt","text/csv":"csv",
 "application/vnd.openxmlformats-officedocument.wordprocessingml.document":"docx",
 "application/vnd.openxmlformats-officedocument.presentationml.presentation":"pptx",
 "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":"xlsx"
}
function check(r:{error?:unknown}){if(r.error)throw Error("Source write rejected")}
function manager(a:AuthContext){
 const role=a.effective_role||a.role
 if(role!=="admin"&&role!=="responsible_lead")throw Error("Manager required")
 return role
}
// Eligibility reads must finish before the first write. Do not retry a stale
// request or let a late read start a mutation after the user has left the form.
class CrewPreflightUnavailable extends Error{}
type CrewRead<T>={data:T|null;error:unknown}
async function scopedRead<T>(signal:AbortSignal,build:()=>CancellableQuery<CrewRead<T>>){
 signal.throwIfAborted()
 try{
  const result=await requestQueryOnce(build(),signal)
  signal.throwIfAborted()
  return result
 }catch{
  throw new CrewPreflightUnavailable()
 }
}
async function crewPreflight<T>(signal:AbortSignal,load:(active:AbortSignal)=>Promise<T>){
 try{
  return await withRequestDeadline(6500,load,signal)
 }catch(error){
  if(signal.aborted||(error instanceof DOMException&&error.name==="TimeoutError"))throw new CrewPreflightUnavailable()
  throw error
 }
}
async function eventManager(db:MegaDb,a:AuthContext,eventId:string,signal:AbortSignal){
 const role=manager(a)
 if(role==="admin")return
 const {data,error}=await scopedRead<{event_id:string}>(signal,()=>db.from("event_members").select("event_id")
  .eq("event_id",eventId).eq("user_id",a.id)
  .in("event_role",["responsible_lead","admin"]).maybeSingle())
 if(error!==null||(data!==null&&data?.event_id!==eventId))throw new CrewPreflightUnavailable()
 if(data===null)throw Error("Manager not assigned to event")
}
async function feature(db:MegaDb,a:AuthContext,name:string,event:string,workplace:string|null,signal:AbortSignal){
 if(manager(a)==="admin")return
 const {data,error}=await scopedRead<unknown>(signal,()=>db.rpc("upt_feature_allowed",{
  p_feature:name,p_event:event,p_workplace:workplace||undefined
 }))
 if(error!==null||typeof data!=="boolean")throw new CrewPreflightUnavailable()
 if(!data)throw Error("Feature unavailable")
}
async function workplaceEvent(fd:FormData,db:MegaDb,signal:AbortSignal,checkActive=false){
 const raw=String(fd.get("workplace_id")||"").trim()
 const workplace=raw?uuid(raw):null
 if(!workplace)return {event:uuid(fd.get("event_id")),workplace}
 const {data,error}=await scopedRead<{event_id:string;is_active:boolean}>(signal,()=>db.from("workplaces")
  .select("event_id,is_active").eq("id",workplace).single())
 if(error!==null)throw new CrewPreflightUnavailable()
 if(!data||checkActive&&!data.is_active)throw Error("Workplace unavailable")
 const event=uuid(data.event_id)
 const selected=String(fd.get("event_id")??"").trim()
 if(selected&&uuid(selected)!==event)throw Error("Selected event no longer matches the workplace")
 return {event,workplace}
}
async function attachments(fd:FormData,document:FormDataEntryValue|null=fd.get("briefing_document")){
 const files=[...fd.getAll("photos"),document]
  .filter((v):v is File=>v instanceof File&&v.size>0)
 if(files.length>CREW_ATTACHMENT_BATCH_LIMIT)throw Error("Maximum six attachments")
 for(const file of files){
  await validateUploadSecurity(file)
  if(!fileExtension[file.type])throw Error("Unsupported attachment")
 }
 return files
}
type WorkTarget={type:"briefing"|"instruction"|"task";id:string}
async function cleanup(db:MegaDb,paths:string[]){
 if(!paths.length)return
 try{
  const {data,error}=await db.from("work_attachments").delete().in("storage_path",paths).select("storage_path")
  const removed=error?[]:(data??[]).map((row:{storage_path:string})=>row.storage_path).filter((path:string)=>paths.includes(path))
  if(removed.length)await db.storage.from("work-media").remove(removed)
 }catch{/* Preserve files unless metadata deletion was confirmed. */}
}
async function uploadWorkFiles(db:MegaDb,user:string,target:WorkTarget,files:File[],parent:AbortSignal){
 if(!files.length)return [] as string[]
 const key=target.type==="briefing"?"briefing_id":target.type==="instruction"?"personal_instruction_id":"task_id"
 const uploaded:string[]=[]
 try{
  await requireWorkAttachmentCapacity(files.length,signal=>db.from("work_attachments")
   .select("id",{count:"exact",head:true}).eq(key,target.id).retry(false).abortSignal(signal),parent)
  for(const file of files){
   const path=user+"/"+target.type+"/"+target.id+"/"+crypto.randomUUID()+"."+fileExtension[file.type]
   // The storage client cannot abort upload itself. Do not register an attachment after
   // an abandoned or timed-out transfer, and do not delete an ambiguously uploaded object.
   const receipt=await withRequestDeadline(30_000,()=>db.storage.from("work-media")
    .upload(path,file,{contentType:file.type,upsert:false}),parent).catch(()=>{throw new WorkAttachmentUnconfirmed()})
   if(receipt?.error===undefined)throw new WorkAttachmentUnconfirmed()
   check(receipt)
   if(receipt.error!==null||receipt.data?.path!==path||receipt.data.fullPath!=="work-media/"+path||
     typeof receipt.data.id!=="string"||!receipt.data.id.trim())throw new WorkAttachmentUnconfirmed()
   const proof={scope:key,parent:target.id,path,actor:user,mime:file.type} as const
   const status=await confirmWorkAttachment(db,proof,signal=>db.from("work_attachments").insert({
    [key]:target.id,storage_path:path,mime_type:file.type,uploaded_by:user
   }).retry(false).abortSignal(signal),parent)
   if(status==="rejected"){
    try{await db.storage.from("work-media").remove([path])}catch{/* Fresh unlinked object only. */}
    throw Error("Attachment metadata rejected")
   }
   uploaded.push(path)
  }
  return uploaded
 }catch(e){
  if(parent.aborted)throw new WorkAttachmentUnconfirmed()
  if(!(e instanceof WorkAttachmentUnconfirmed))await cleanup(db,uploaded)
  throw e
 }
}
async function briefing(fd:FormData,db:MegaDb,a:AuthContext,action:string,signal:AbortSignal){
 const personal=action.includes("PersonalInstruction")
 const create=action.startsWith("create")
 const table=personal?"personal_instructions":"briefings"
 const selectedId=create?undefined:uuid(checklistFormText(fd,"id"))
 const target=create&&personal?uuid(checklistFormText(fd,"user_id")):undefined
 const changes={title:title.parse(checklistFormText(fd,"title")),body:longText.parse(checklistFormText(fd,"body"))}
 if(create){
  checklistFormText(fd,"event_id")
  checklistFormText(fd,"workplace_id")
 }
 const files=await attachments(fd,selectedBriefingDocument(fd))
 const {event,workplace,id}=await crewPreflight(signal,async active=>{
  let event:string,workplace:string|null
  if(create){
   const scope=await workplaceEvent(fd,db,active)
   event=scope.event;workplace=scope.workplace
  }else{
   const {data,error}=await scopedRead<{event_id:string;workplace_id:string|null}>(active,()=>db.from(table)
    .select("event_id,workplace_id").eq("id",selectedId!).maybeSingle())
   if(error!==null)throw new CrewPreflightUnavailable()
   if(!data)throw Error("Instruction not found")
   event=uuid(data.event_id);workplace=data.workplace_id===null?null:uuid(data.workplace_id)
  }
  await eventManager(db,a,event,active)
  await feature(db,a,"briefings",event,workplace,active)
  if(target){
   const {data,error}=await scopedRead<{user_id:string}>(active,()=>db.from("event_members").select("user_id")
    .eq("event_id",event).eq("user_id",target).maybeSingle())
   if(error!==null)throw new CrewPreflightUnavailable()
   if(data?.user_id!==target)throw Error("Instruction recipient is not an event member")
  }
  return {event,workplace,id:selectedId}
 })
 signal.throwIfAborted()
 if(create){
  const parentId=crypto.randomUUID()
  await confirmWorkInstructionCreation(parentId,signal=>db.from(table).insert({
   id:parentId,event_id:event,workplace_id:workplace,...changes,created_by:a.id,
   ...(personal?{user_id:target}:{})
  }).select("id").retry(false).abortSignal(signal).single(),signal)
  try{await uploadWorkFiles(db,a.id,{type:personal?"instruction":"briefing",id:parentId},files,signal)}
  catch(e){if(!(e instanceof WorkAttachmentUnconfirmed))await db.from(table).delete().eq("id",parentId);throw e}
 }else{
  const paths=await uploadWorkFiles(db,a.id,{type:personal?"instruction":"briefing",id:id!},files,signal)
  await editWorkWithAttachments(paths,{id:id!,...changes},signal=>db.from(table).update(changes)
   .eq("id",id).select("id,title,body").retry(false).abortSignal(signal).maybeSingle(),()=>cleanup(db,paths),signal)
 }
}
type TaskRecipientList={user_id:string}[]
function observedTaskRecipients(reply:CrewRead<TaskRecipientList>){
 if(reply.error!==null||!Array.isArray(reply.data)||reply.data.some(row=>typeof row?.user_id!=="string"||!row.user_id))
  throw new CrewPreflightUnavailable()
 return new Set(reply.data.map(row=>row.user_id))
}
async function task(fd:FormData,db:MegaDb,a:AuthContext,signal:AbortSignal){
 const name=title.parse(checklistFormText(fd,"title"))
 const description=(checklistFormText(fd,"description")||"").slice(0,4000)
 checklistFormText(fd,"event_id")
 checklistFormText(fd,"workplace_id")
 const files=await attachments(fd)
 const {event,workplace,users}=await crewPreflight(signal,async active=>{
  const {event,workplace}=await workplaceEvent(fd,db,active,true)
  const role=manager(a)
  if(role==="responsible_lead"){
   if(!workplace)throw Error("Responsible workplace required")
   const {data,error}=await scopedRead<{workplace_id:string}>(active,()=>db.from("responsible_assignments")
    .select("workplace_id").eq("event_id",event).eq("workplace_id",workplace).eq("user_id",a.id).maybeSingle())
   if(error||!data)throw Error("Responsible assignment required")
  }else await eventManager(db,a,event,active)
  await feature(db,a,"tasks",event,workplace,active)
  const users=[...new Set(fd.getAll("user_id").map(uuid))]
  if(!users.length||users.length>100)throw Error("Invalid task recipients")
  const [members,available]=await Promise.all([
   scopedRead<TaskRecipientList>(active,()=>db.from("event_members").select("user_id").eq("event_id",event).in("user_id",users)),
   scopedRead<TaskRecipientList>(active,()=>db.from("event_availability").select("user_id").eq("event_id",event).eq("response","can").in("user_id",users))
  ])
  const memberIds=observedTaskRecipients(members),availableIds=observedTaskRecipients(available)
  if(users.some(id=>!memberIds.has(id)||!availableIds.has(id)))throw Error("Unavailable task recipient")
  if(role==="responsible_lead"){
   const membership=await scopedRead<TaskRecipientList>(active,()=>db.from("shifts").select("user_id").eq("event_id",event)
    .eq("workplace_id",workplace).neq("status","cancelled").in("user_id",users))
   const shiftIds=observedTaskRecipients(membership)
   if(users.some(id=>!shiftIds.has(id)))throw Error("Recipient outside workplace")
  }
  return {event,workplace,users}
 })
 signal.throwIfAborted()
 const [first,...others]=users
 await saveTaskAssignments(others,{
  create:active=>platformRpcOnce(db,"upt_create_assigned_task",{p_event:event,p_workplace:workplace,p_user:first,p_title:name,p_description:description},active),
  assign:(task,recipient,active)=>platformRpcOnce(db,"upt_assign_task",{p_task:task,p_user:recipient},active),
  read:(task,recipient,signal)=>db.from("task_assignments").select("id,task_id,user_id")
   .eq("task_id",task).eq("user_id",recipient).retry(false).abortSignal(signal).maybeSingle(),
  attach:async task=>{await uploadWorkFiles(db,a.id,{type:"task",id:task},files,signal)},
  remove:(task,signal)=>db.from("tasks").delete().eq("id",task).select("id")
   .retry(false).abortSignal(signal).maybeSingle(),
  retainOnAttachmentError:error=>error instanceof WorkAttachmentUnconfirmed,
 },undefined,undefined,signal)
}
async function document(fd:FormData,db:MegaDb,a:AuthContext,priceList:boolean,signal:AbortSignal){
 manager(a)
 if(priceList){
  const name=title.parse(checklistFormText(fd,"workplace_name"))
  fd.set("kind","technical")
  fd.set("audience","employee")
  fd.set("title",priceListDocumentTitle(name))
  fd.set("description","Actuele prijslijst voor "+name+".")
  fd.set("offline_critical","on")
 }
 const file=eventDocumentUploadField(fd)
 const validated=await validateUploadSecurity(file)
 const extension=fileExtension[validated.mime]
 if(!extension||validated.kind==="video")throw Error("Invalid document type")
 const event=uuid(checklistFormText(fd,"event_id"))
 const raw=String(checklistFormText(fd,"workplace_id")||"").trim()
 const workplace=raw?uuid(raw):null
 if(manager(a)==="responsible_lead"&&!workplace)throw Error("Assigned workplace required")
 // This RPC enforces the authoritative event, workplace and role scope.
 const path=a.id+"/document/"+crypto.randomUUID()+"."+extension
 const args={
   p_event:event,p_workplace:workplace as unknown as string,
   p_kind:z.enum(["briefing","safety","map","procedure","permit","technical","crew"]).parse(checklistFormText(fd,"kind")),
   p_audience:z.enum(["employee","responsible","admin"]).parse(checklistFormText(fd,"audience")),
   p_title:title.parse(checklistFormText(fd,"title")),
   p_description:eventDocumentDescriptionPreview(String(checklistFormText(fd,"description")||"").trim()),
   p_storage_path:path,p_file_name:safeUploadName(file.name),
   p_mime_type:file.type,p_file_size_bytes:file.size,
   p_offline_critical:checklistFormCheckbox(fd,"offline_critical")
 }
 await uploadEventDocumentOnce(path,()=>db.storage.from("work-media").upload(path,file,{contentType:file.type,upsert:false}),signal)
 await confirmUploadedEventDocument(db,a.id,args,active=>platformRpcOnce(db,"upt_create_event_document",args,active),signal)
}
async function geoapify(key:string,path:string,params:URLSearchParams,signal:AbortSignal){
 signal.throwIfAborted()
 if(!key)throw Error("Geoapify unavailable")
 const boundary=AbortSignal.any([signal,AbortSignal.timeout(8000)])
 params.set("apiKey",key)
 const response=await fetch("https://api.geoapify.com/v1/"+path+"?"+params,{
  headers:{Accept:"application/json"},cache:"no-store",redirect:"manual",signal:boundary
 })
 if(!response.ok)throw Error("Online route unavailable")
 const data=await readBoundedUpstreamJson(response,path==="routing"?1024*1024:256*1024,boundary)
 if(!data||typeof data!=="object")throw Error("Online route unavailable")
 return data as any
}
async function geoPoint(key:string,address:string,signal:AbortSignal){
 const query=new URLSearchParams({text:address,format:"json",limit:"1",lang:"nl"})
 const data=await geoapify(key,"geocode/search",query,signal)
 const row=data.results?.[0]
 const point=parseDriverRoutePoint(row?.lat,row?.lon)
 if(!point)throw Error("Invalid online location")
 return point
}
async function routeEstimate(key:string,from:{latitude:number;longitude:number},to:{latitude:number;longitude:number},signal:AbortSignal){
 const query=new URLSearchParams({waypoints:from.latitude+","+from.longitude+"|"+to.latitude+","+to.longitude,mode:"drive"})
 const data=await geoapify(key,"routing",query,signal)
 const estimate=parseDriverRouteEstimate(data.features?.[0]?.properties)
 if(!estimate)throw Error("No valid route estimate")
 return estimate
}
type DriverShiftReply={
 data:{id:string;event_id:string;workplace_id:string;user_id:string;status?:string;response_status?:string;
  workplaces?:{name?:string};events?:{address?:unknown;latitude?:unknown;longitude?:unknown}}|null
 error:unknown
}
class DriverTripUnconfirmed extends Error{}
class DriverShiftUnavailable extends Error{}
async function driver(fd:FormData,db:MegaDb,a:AuthContext,geoKeySource:string|(()=>Promise<string>),signal:AbortSignal){
 if(!await withRequestDeadline(3500,()=>approvedAdmin(db,a),signal))throw Error("Admin privilege required")
 const shiftId=uuid(checklistFormText(fd,"shift_id"))
 const direction=z.enum(["pickup","dropoff"]).parse(checklistFormText(fd,"direction"))
 const passenger=title.parse(checklistFormText(fd,"passenger_name"))
 const phone=title.parse(checklistFormText(fd,"passenger_phone"))
 const address=z.string().trim().min(1).max(500).parse(checklistFormText(fd,"address"))
 const guest=String(checklistFormText(fd,"guestlist_entry_id")||"").trim()
 const guestId=guest?uuid(guest):null
 const localTime=String(checklistFormText(fd,"scheduled_at")||"")
 const scheduled=parseBrusselsRosterTime(localTime)
 const useOnline=checklistFormText(fd,"use_online_route")==="on"
 const manualMinutes=(checklistFormText(fd,"manual_travel_minutes")??"").trim()
 const manualKm=(checklistFormText(fd,"manual_route_km")??"").trim()
 const selectedShift=await withRequestDeadline(3500,deadline=>requestQueryOnce<DriverShiftReply>(db.from("shifts")
  .select("id,event_id,workplace_id,user_id,status,response_status,workplaces(name),events(address,latitude,longitude)")
  .eq("id",shiftId).maybeSingle(),deadline),signal).catch(()=>null)
 if(selectedShift?.error!==null)throw new DriverShiftUnavailable()
 const {data:shift}=selectedShift
 if(!shift)throw Error("Valid Driver shift required")
 const eligibility=driverTripShiftEligibility(shift,shiftId)
 if(eligibility==="unavailable")throw new DriverShiftUnavailable()
 if(eligibility!=="eligible"||!/driver/i.test(shift.workplaces?.name||"")||!shift.events)
  throw Error("Valid Driver shift required")
 let minutes:number,kilometers:number
 if(useOnline){
  try{
   const ev=shift.events
   const eventAddress=String(ev.address||"").trim()
   const eventPoint=parseDriverRoutePoint(ev.latitude,ev.longitude,true)
   if(!eventPoint&&!eventAddress)return {code:"driver_route_unavailable" as const}
   const geoKey=typeof geoKeySource==="string"?geoKeySource:await withRequestDeadline(3500,()=>geoKeySource(),signal)
   const start=eventPoint??await geoPoint(geoKey,eventAddress,signal)
   const end=await geoPoint(geoKey,address,signal)
   const route=await routeEstimate(geoKey,start,end,signal)
   minutes=route.minutes;kilometers=route.kilometers
  }catch{return {code:"driver_route_unavailable" as const}}
 }else{
  if(!/^[1-9][0-9]{0,3}$/.test(manualMinutes)||!/^(?:0|[1-9][0-9]{0,3})(?:\.[0-9]{1,2})?$/.test(manualKm))
   throw Error("Invalid manual route")
  minutes=Number(manualMinutes);kilometers=Number(manualKm)
  if(minutes>1440||kilometers<=0||kilometers>2000)throw Error("Route outside source limits")
 }
 const notify=new Date(scheduled.getTime()-(minutes+15)*60000).toISOString()
 const taskTitle=(direction==="pickup"?"Ophalen · ":"Afzetten · ")+passenger
 const description=phone+" · "+address+" · "+scheduled.toLocaleString("nl-BE",{timeZone:"Europe/Brussels"})
 const id=await confirmAssignedTaskCreation(active=>
  platformRpcOnce(db,"upt_create_assigned_task",{
   p_event:shift.event_id,p_workplace:shift.workplace_id,p_user:shift.user_id,
   p_title:taskTitle,p_description:description
  },active),undefined,signal)
 if(id===null)throw new DriverTripUnconfirmed()
 if(id===false)throw Error("Driver task creation rejected")
 const scheduledIso=scheduled.toISOString()
 const proof={task_id:id,direction,guestlist_entry_id:guestId,scheduled_at:scheduledIso,
  notify_at:notify,estimated_drive_minutes:minutes,expected_km:kilometers}
 const outcome=await confirmDriverTripSave(proof,active=>platformRpcOnce(db,"upt_set_driver_task_details",{
  p_task:id,p_direction:direction,p_passenger_name:passenger,p_passenger_phone:phone,
  p_address:address,p_scheduled_at:scheduledIso,p_estimated_drive_minutes:minutes,p_notify_at:notify,
  p_expected_km:kilometers,p_guestlist_entry:guestId
 },active),signal=>db.from("driver_task_details")
  .select("task_id,direction,guestlist_entry_id,scheduled_at,notify_at,estimated_drive_minutes,expected_km")
  .eq("task_id",id).retry(false).abortSignal(signal).maybeSingle(),undefined,undefined,signal)
 if(outcome==="saved")return
 if(outcome==="rejected"){
  if(!await confirmedTaskCleanup(id,signal=>db.from("tasks").delete().eq("id",id).select("id")
   .retry(false).abortSignal(signal).maybeSingle(),undefined,signal))throw new DriverTripUnconfirmed()
  throw Error("Driver trip rejected")
 }
 throw new DriverTripUnconfirmed()
}
export async function finalCrewActionResponse(
 req:Request,db:NativeAdminActionDb,selected:FinalCrewActionId,
 geoKey:string|(()=>Promise<string>)=""
):Promise<Response>{
 const name=selected.split("#")[1]
 const upload=name==="createEventDocument"||name==="createPriceListDocument"
 const photos=name.includes("Briefing")||name.includes("PersonalInstruction")||name==="createTask"
 const size=photos?64*1024*1024:upload?22*1024*1024:64*1024
 const parsed=await parseBoundedMegaRequest(req,db,selected,0,size)
 if(!parsed.ok)return parsed.response
 const {fd,actor,db:client}=parsed
 try{
  switch(name){
   case "createBriefing":case "createPersonalInstruction":
   case "updateBriefing":case "updatePersonalInstruction":
    await briefing(fd,client,actor,name,req.signal);break
   case "createTask":await task(fd,client,actor,req.signal);return done({saved:true})
   case "createEventDocument":await document(fd,client,actor,false,req.signal);break
   case "createPriceListDocument":await document(fd,client,actor,true,req.signal);break
   case "createDriverTransportTask":{
    const result=await driver(fd,client,actor,geoKey,req.signal)
    return result?done(result,false):done()
   }
   default:return failure(404,"unknown_action")
  }
  return done()
 }catch(error){
  if(error instanceof CrewPreflightUnavailable)return failure(503,"action_failed")
  if(error instanceof WorkAttachmentCountUnavailable)return workAttachmentCountUnavailableResponse(req)
  if(error instanceof WorkAttachmentUnconfirmed)return workAttachmentUnconfirmedResponse(req)
  if(error instanceof EventDocumentUnconfirmed)return eventDocumentUnconfirmedResponse(req)
  if(error instanceof DriverShiftUnavailable)return failure(503,"action_unavailable")
  if(error instanceof DriverTripUnconfirmed)return taskWriteUnconfirmed(req,"driver_trip_unconfirmed")
  if(error instanceof TaskSaveUnconfirmed)return taskWriteUnconfirmed(req)
  return failure(422,"action_failed")
 }
}
