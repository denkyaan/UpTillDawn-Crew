import {checklistFormText} from '../../../lib/crew/checklist-form-fields.ts'
import {confirmCrewAction,CrewConfirmationUnconfirmed,crewConfirmationUnconfirmedResponse} from "../../../lib/crew/crew-confirmation-receipt.ts"
import {isPortalAssignment} from "../../../lib/portal-access.ts"
import {promotionModerationCopy} from "../../../lib/promotion-moderation-feedback.ts"
import {promotionTaskWriteFeedback} from "../../../lib/administration/promotion-task-receipt.ts"
import {promotionPhotoFields,promotionPhotoReceipt,promotionPhotoUpload,promotionReceipt} from "../../../lib/promotion-action-receipt.ts"
import {confirmRosterAction,readRosterReview,RosterActionUnconfirmed,rosterActionUnconfirmedResponse,RosterReviewUnavailable,rosterReviewUnavailableResponse} from "../../../lib/administration/roster-action-receipt.ts"
import {confirmAdditionalTaskAssignment,confirmEventTaskEdit,confirmTaskAssignmentRemoval,TaskRemovalUnconfirmed,taskRemovalUnconfirmed,TaskSaveUnconfirmed,taskWriteUnconfirmed} from "../../../lib/crew/task-assignment-confirmation.ts"
import {requestQueryOnce,withRequestDeadline} from "../../../lib/request-deadline.ts"
import {promotionRestrictionRecovery} from "../../../lib/promotion-recovery-copy.ts"
import {parseAcceptLanguage,parseUiLocale} from "../../../lib/locale-preferences.ts"
import {administrationDraftLocation} from "../../../lib/administration/event-draft-location.ts"
import {administrationDraftFields} from "../../../lib/administration/event-draft-input.ts"
import {confirmedDraftReturn,DraftSaveUnconfirmed,draftSaveUnconfirmedResponse} from "../../../lib/administration/event-draft-receipt.ts"
import {confirmedNotificationInboxCount,notificationInboxIntent,NotificationInboxWriteUnconfirmed,notificationInboxUnconfirmedResponse,requestNotificationInboxUpdate} from "../../../lib/notification-inbox-intent.ts"
// Original inline event-task, promotion, roster and administration mutations.
// These are selected by immutable source IDs; the Worker enforces the public
// write-disable gate and the original signed database subject before dispatch.
import {parseBrusselsRosterTime} from "../../../lib/administration/roster-local-time.ts"
import {validateUploadSecurity} from "../../../lib/upload-security.ts"
import {platformRpcOnce,type NativeAdminActionDb} from "./native-admin-actions.ts"
import {parseMegaRequest,hasAdminRole,uuid,done,redirect,failure,type MegaDb,type AuthContext} from "./native-mega-helpers.ts"

export const finalOperationsActionIds=[
 "app/(app)/admin/management/event-tasks/page.tsx#updateAssignment",
 "app/(app)/admin/management/event-tasks/page.tsx#editEventTask",
 "app/(app)/portals/administration/promotion-tasks/page.tsx#assignPromotionTask",
 "app/(app)/portals/administration/promotion-tasks/page.tsx#removePromotionAssignment",
 "app/(app)/portals/administration/promotion-discipline/page.tsx#unblock",
 "app/(app)/portals/administration/promotion-discipline/page.tsx#registerReference",
 "app/(app)/portals/administration/promotion-discipline/page.tsx#reviewEvidence",
 "app/(app)/portals/promotion/tasks/page.tsx#changePromotionTaskStatus",
 "app/(app)/portals/promotion/tasks/page.tsx#submitPromotionEvidence",
 "app/(app)/portals/administration/rosters/page.tsx#createProposal",
 "app/(app)/portals/administration/rosters/page.tsx#shiftAction",
 "app/(app)/portals/administration/rosters/page.tsx#planNewShift",
 "app/(app)/portals/administration/rosters/page.tsx#changeStatus",
 "app/(app)/portals/administration/modules/[slug]/page.tsx#saveAdministrationEventDraft",
 "app/(app)/portals/administration/modules/[slug]/page.tsx#markAdministrationNotificationRead",
 "app/(app)/portals/administration/modules/[slug]/page.tsx#markAllAdministrationNotificationsRead",
] as const
export type FinalOperationsActionId=typeof finalOperationsActionIds[number]
const registered=new Set<string>(finalOperationsActionIds)
export const finalOperationsActionAllowed=(id:string|null):id is FinalOperationsActionId=>
 typeof id==="string"&&registered.has(id)
const str=(fd:FormData,key:string)=>String(fd.get(key)??"").trim()
async function operationAccess(db:MegaDb,a:AuthContext,which:"promotion"|"administration"|"admin",signal:AbortSignal){
 if(a.is_owner)return true
 if(hasAdminRole(a)){
  const {data,error}=await platformRpcOnce(db,"upt_is_admin",{uid:a.id},signal)
  signal.throwIfAborted()
  if(error!==null||typeof data!=="boolean")throw Error("Admin permission unavailable")
  if(data)return true
 }
 if(which==="admin")return false
 const {data,error}=await platformRpcOnce(db,"upt_my_portal_assignments",{},signal)
 signal.throwIfAborted()
 if(error!==null||!Array.isArray(data)||!data.every(isPortalAssignment))throw Error("Portal access unavailable")
 const role=which==="promotion"?"promoter":"administrative_staff"
 return data.some(r=>r?.portal===which&&(r.role===role||r.role==="admin")&&r.approved===true&&r.revoked_at===null)
}
async function photo(db:MegaDb,actor:string,file:File,type:"promotion"|"promotion-reference",signal:AbortSignal){
 const security=await validateUploadSecurity(file,{allowDocuments:false})
 if(security.kind!=="image")throw Error("Image required")
 // Original upload flow checks PNG IHDR rather than only the eight-byte magic.
 if(file.type==="image/png"){
  const bytes=new Uint8Array(await file.slice(0,24).arrayBuffer())
  if(bytes.length<24||String.fromCharCode(...bytes.slice(12,16))!=="IHDR")
   throw Error("PNG IHDR missing")
 }
 const bytes=await file.arrayBuffer()
 const digest=await crypto.subtle.digest("SHA-256",bytes)
 const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("")
 const path=actor+"/"+type+"/"+crypto.randomUUID()+"."+security.extension
 const result=await promotionPhotoUpload(()=>db.storage.from("work-media").upload(path,file,{contentType:file.type,upsert:false}),signal)
 if(result==="rejected")throw Error("Promotion photo upload rejected")
 if(result!=="confirmed")throw new PromotionPhotoUnconfirmed()
 return {path,hash}
}

class PromotionPhotoUnconfirmed extends Error{}
const promotionPhotoCopy={
 nl:"Opslag van de foto is niet bevestigd. Vernieuw deze pagina en controleer de fotolijst voordat je opnieuw uploadt.",
 fr:"L’enregistrement de la photo n’est pas confirmé. Actualisez cette page et vérifiez la liste des photos avant de réessayer.",
 en:"Photo saving could not be confirmed. Refresh this page and check the photo list before uploading again.",
 de:"Das Speichern des Fotos ist nicht bestätigt. Lade diese Seite neu und prüfe die Fotoliste vor einem weiteren Upload.",
} as const
function promotionPhotoResponse(request:Request){
 const language=request.headers.get("cookie")?.split(";").map(x=>x.trim())
  .find(x=>x.startsWith("uptilldawn-language="))?.slice("uptilldawn-language=".length)
 const locale=parseUiLocale(language)??parseAcceptLanguage(request.headers.get("accept-language"))??"nl"
 return Response.json({code:"promotion_photo_unconfirmed",error:promotionPhotoCopy[locale]},
  {status:409,headers:{"Cache-Control":"private, no-store"}})
}
async function promotionModeration(req:Request,write:Parameters<typeof promotionReceipt>[0]){
 const outcome=await promotionReceipt(write,null,req.signal)
 if(outcome==="confirmed")return done({saved:true})
 if(outcome==="rejected")return failure(422,"action_failed")
 const cookie=req.headers.get("cookie")?.split(";").map(x=>x.trim())
  .find(x=>x.startsWith("uptilldawn-language="))?.slice("uptilldawn-language=".length)
 const locale=parseUiLocale(cookie)??parseAcceptLanguage(req.headers.get("accept-language"))??"nl"
 return Response.json({code:"promotion_moderation_unconfirmed",error:promotionModerationCopy[locale].unknown},
  {status:409,headers:{"Cache-Control":"private, no-store"}})
}
const promotionTaskAssignmentReadCopy={
 nl:"De taak en deelname van deze medewerker konden niet worden gecontroleerd. Er is niets toegewezen. Probeer opnieuw.",
 en:"Could not check the task and this crew member’s eligibility. Nothing was assigned. Try again.",
 fr:"Impossible de vérifier la tâche et l’éligibilité de cette personne. Aucune affectation n’a été effectuée. Réessayez.",
 de:"Die Aufgabe und die Teilnahmeberechtigung konnten nicht geprüft werden. Es wurde nichts zugewiesen. Versuche es erneut.",
} as const
const promotionTaskRemovalReadCopy={
 nl:"De toewijzing kon niet worden gecontroleerd. Er is niets verwijderd. Probeer opnieuw.",
 en:"Could not check the assignment. Nothing was removed. Try again.",
 fr:"Impossible de vérifier cette affectation. Aucune affectation n’a été retirée. Réessayez.",
 de:"Die Zuweisung konnte nicht geprüft werden. Es wurde nichts entfernt. Versuche es erneut.",
} as const
function promotionTaskReadUnavailable(request:Request,operation?:"assign"|"remove"){
 const language=request.headers.get("cookie")?.split(";").map(x=>x.trim())
  .find(x=>x.startsWith("uptilldawn-language="))?.slice("uptilldawn-language=".length)
 const locale=parseUiLocale(language)??parseAcceptLanguage(request.headers.get("accept-language"))??"nl"
 return Response.json({code:"promotion_task_read_unconfirmed",error:operation==="assign"?promotionTaskAssignmentReadCopy[locale]:operation==="remove"?promotionTaskRemovalReadCopy[locale]:promotionRestrictionRecovery[locale].verification},
  {status:503,headers:{"Cache-Control":"private, no-store"}})
}
type PromotionAssignmentReply={
 data:{id:string;status:string;confirmed_at:string|null;portal_scope:string|null}|null
 error:unknown
}
async function confirmPromotionPhoto(db:MegaDb,actor:string,subject:string,reference:boolean,proof:{path:string;hash:string},signal:AbortSignal){
 const table=reference?"promotion_reference_media":"promotion_evidence"
 const expected=promotionPhotoFields(actor,subject,reference,proof.path,proof.hash)
 const receipt=await promotionPhotoReceipt(
  ()=>reference?db.rpc("upt_admin_register_promotion_reference",{p_task:subject,p_path:proof.path,p_sha256:proof.hash}):
   db.rpc("upt_submit_promotion_evidence",{p_assignment:subject,p_storage_path:proof.path,p_sha256:proof.hash}),
  readSignal=>{
   let query=db.from(table).select("id,"+Object.keys(expected).join(","))
   for(const [key,value] of Object.entries(expected))query=query.eq(key,value)
   const once=query.retry?.(false)??query
   return (once.abortSignal?.(readSignal)??once).maybeSingle()
  },expected,signal)
 if(receipt==="rejected")throw Error("Promotion photo rejected")
 if(receipt!=="confirmed")throw new PromotionPhotoUnconfirmed()
}

export async function finalOperationsActionResponse(
 req:Request,db:NativeAdminActionDb,selected:FinalOperationsActionId
):Promise<Response>{
 const name=selected.split("#")[1],prefix=selected.split("#")[0]
 const hasPhoto=name==="registerReference"||name==="submitPromotionEvidence"
 const noForm=name==="markAllAdministrationNotificationsRead"
 // Form parsing is separate from the shared signed access deadline.
 // Access retries are user-driven and cannot start a late database mutation.
 const scope=prefix.includes("portals/promotion/tasks")?"promotion":
  prefix.includes("admin/management/event-tasks")||prefix.includes("promotion-discipline")||
   prefix.includes("administration/promotion-tasks")?"admin":"administration"
 const parsed=await parseMegaRequest(req,db,selected,noForm?-2:0,hasPhoto?12*1024*1024:64*1024,
  req.signal,(client,actor,signal,fd)=>{
   const intent=str(fd,"action")
   const requiresRosterAdmin=(name==="shiftAction"&&intent==="apply")||
    (name==="changeStatus"&&(intent==="approve"||intent==="reject"))
   return operationAccess(client,actor,requiresRosterAdmin?"admin":scope,signal)
  })
 if(!parsed.ok)return parsed.response
 if(req.signal.aborted)return failure(503,"action_unavailable")
 const {fd,actor,db:client}=parsed
 try{
  switch(name){
   case "updateAssignment":{
    const remove=checklistFormText(fd,"operation")==="remove"
    if(remove){
     const assignment=uuid(checklistFormText(fd,"assignment_id"))
     const target=await withRequestDeadline(6000,signal=>client.from("task_assignments")
      .select("id,tasks(event_id)").eq("id",assignment).retry(false).abortSignal(signal).maybeSingle(),req.signal).catch(()=>null) as
      {data:{id?:unknown;tasks?:{event_id?:unknown}}|null;error:unknown}|null
     if(req.signal.aborted||target?.error!==null)return failure(503,"action_unavailable")
     if(target.data?.id!==assignment||!target.data.tasks?.event_id)throw Error("Event task required")
     if(!await confirmTaskAssignmentRemoval(signal=>platformRpcOnce(client,"upt_remove_task_assignment",{p_assignment:assignment},signal),8000,req.signal))
      throw Error("Task assignment update failed")
    }else{
     const task=uuid(checklistFormText(fd,"task_id")),user=uuid(checklistFormText(fd,"user_id"))
     const target=await withRequestDeadline(6000,signal=>client.from("tasks").select("id,event_id")
      .eq("id",task).retry(false).abortSignal(signal).maybeSingle(),req.signal).catch(()=>null) as {data:{id?:unknown;event_id?:unknown}|null;error:unknown}|null
     if(req.signal.aborted||target?.error!==null)return failure(503,"action_unavailable")
     if(target.data?.id!==task||!target.data.event_id)throw Error("Event task required")
     if(!await confirmAdditionalTaskAssignment(task,user,
      (id,recipient,signal)=>platformRpcOnce(client,"upt_assign_task",{p_task:id,p_user:recipient},signal),
      (id,recipient,signal)=>client.from("task_assignments").select("id,task_id,user_id")
       .eq("task_id",id).eq("user_id",recipient).retry(false).abortSignal(signal).maybeSingle(),
      undefined,undefined,req.signal,
     ))throw Error("Task assignment update failed")
    }
    return done({saved:true})
   }
   case "editEventTask":{
    const task=uuid(checklistFormText(fd,"task_id")),title=(checklistFormText(fd,"title")??"").trim(),description=checklistFormText(fd,"description")??""
    if(!title||title.length>200||description.length>4000)throw Error("Invalid task")
    if(!await confirmEventTaskEdit({id:task,title,description},
     signal=>platformRpcOnce(client,"upt_admin_update_event_task",{p_task:task,p_title:title,p_description:description},signal),
     signal=>client.from("tasks").select("id,event_id,title,description").eq("id",task)
      .retry(false).abortSignal(signal).maybeSingle(),
     undefined,undefined,req.signal,
    ))throw Error("Task update failed")
    return done({saved:true})
   }
   case "assignPromotionTask":{
    if(checklistFormText(fd,"operation")==="classify"){
     const scope=(checklistFormText(fd,"portal_scope")??"").trim()
     if(!["promotion","event_operations"].includes(scope))throw Error("Invalid work scope")
     const assignment=uuid(checklistFormText(fd,"assignment_id"))
     const result=await promotionTaskWriteFeedback(()=>client.rpc("upt_admin_classify_event_task_assignment",{p_assignment:assignment,p_scope:scope}),assignment,false,req.signal)
     if(result==="unconfirmed")throw new TaskSaveUnconfirmed()
     if(result)throw Error("Task classification failed")
     break
    }
    const task=uuid(checklistFormText(fd,"task_id")),user=uuid(checklistFormText(fd,"user_id"))
    const eligible=await withRequestDeadline(6000,async signal=>{
     const {data:t,error:te}=await client.from("tasks").select("id,event_id").eq("id",task)
      .retry(false).abortSignal(signal).maybeSingle()
     signal.throwIfAborted()
     if(te!==null)return null
     if(t?.id!==task||!t.event_id)return false
     const [member,profile]=await Promise.all([
      client.from("event_members").select("user_id").eq("event_id",t.event_id).eq("user_id",user)
       .retry(false).abortSignal(signal).maybeSingle(),
      requestQueryOnce<{data:{id:string}|null;error:unknown}>((client.rpc("upt_admin_profiles") as unknown as {select:(columns:string)=>{eq:(column:string,value:string)=>{eq:(column:string,value:boolean)=>{maybeSingle:()=>PromiseLike<{data:{id:string}|null;error:unknown}>}}}}).select("id").eq("id",user).eq("approved",true).maybeSingle(),signal)
     ])
     if(member?.error!==null||profile?.error!==null)return null
     return member.data?.user_id===user&&profile.data?.id===user
    },req.signal).catch(()=>null)
    if(req.signal.aborted||eligible===null)return promotionTaskReadUnavailable(req,"assign")
    if(!eligible)return failure(422,"action_failed")
    const result=await promotionTaskWriteFeedback(()=>client.rpc("upt_admin_assign_event_promotion_task",{p_task:task,p_user:user}),undefined,false,req.signal)
    if(result==="unconfirmed")throw new TaskSaveUnconfirmed()
    if(result)throw Error("Task assignment failed")
    break
   }
   case "removePromotionAssignment":{
    const assignment=uuid(checklistFormText(fd,"assignment_id"))
    const eligible=await withRequestDeadline(6000,async signal=>{
     const {data,error}=await client.from("task_assignments").select("id,task_id,portal_scope")
      .eq("id",assignment).retry(false).abortSignal(signal).maybeSingle()
     signal.throwIfAborted()
     if(error!==null)return null
     if(data?.id!==assignment||data.portal_scope==="event_operations")return false
     if(data.portal_scope!==null&&data.portal_scope!=="promotion")return null
     const task=await client.from("tasks").select("id,event_id,promotion_only").eq("id",data.task_id)
      .retry(false).abortSignal(signal).maybeSingle()
     if(task?.error!==null)return null
     if(task.data?.id!==data.task_id)return false
     // Source delegates general promotion tasks to the original general RPC.
     if(task.data.event_id===null)return task.data.promotion_only===true
     return typeof task.data.event_id==="string"&&task.data.event_id.length>0?true:null
    },req.signal).catch(()=>null)
    if(req.signal.aborted||eligible===null)return promotionTaskReadUnavailable(req,"remove")
    if(!eligible)return failure(422,"action_failed")
    if(!await confirmTaskAssignmentRemoval(signal=>platformRpcOnce(client,"upt_remove_task_assignment",{p_assignment:assignment},signal),8000,req.signal))throw Error("Task removal rejected")
    break
   }
   case "unblock":{
    const reason=str(fd,"reason")
    if(reason.length<10)throw Error("A reason is required")
    const user=uuid(fd.get("user"))
    return promotionModeration(req,()=>client.rpc("upt_admin_unblock_promotion",{p_user:user,p_reason:reason}))
   }
   case "reviewEvidence":{
    const status=str(fd,"status"),reason=str(fd,"reason")
    if(!["verified","rejected","inconclusive"].includes(status)||reason.length<10)
     throw Error("Invalid evidence review")
    const evidence=uuid(fd.get("evidence_id"))
    return promotionModeration(req,()=>client.rpc("upt_admin_review_promotion_evidence",{
     p_evidence:evidence,p_status:status,p_details:reason
    }))
   }
   case "registerReference":{
    const task=uuid(fd.get("task_id")),file=fd.get("reference")
    if(!(file instanceof File))throw Error("Reference image required")
    const proof=await photo(client,actor.id,file,"promotion-reference",req.signal)
    await confirmPromotionPhoto(client,actor.id,task,true,proof,req.signal)
    break
   }
   case "changePromotionTaskStatus":
   case "submitPromotionEvidence":{
    const id=uuid(fd.get("assignment_id"))
    const restriction=await withRequestDeadline(3400,signal=>requestQueryOnce(client.rpc("upt_promotion_is_blocked"),signal),req.signal).catch(()=>null)
    if(restriction?.error!==null||typeof restriction.data!=="boolean")return promotionTaskReadUnavailable(req)
    if(restriction.data)throw Error("Promotion blocked")
    const scope=await withRequestDeadline(3400,signal=>requestQueryOnce<PromotionAssignmentReply>(
     client.from("task_assignments").select("id,status,confirmed_at,portal_scope")
      .eq("id",id).eq("user_id",actor.id).maybeSingle(),signal
    ),req.signal).catch(()=>null)
    if(scope?.error!==null||req.signal.aborted)return promotionTaskReadUnavailable(req)
    const assignment=scope.data
    if(assignment?.id!==id||assignment.portal_scope==="event_operations")throw Error("Promotion assignment not owned")
    if(name==="changePromotionTaskStatus"){
     if(fd.get("status")!=="IN PROGRESS"||
       !(assignment.status==="NOT STARTED"||assignment.status==="IN PROGRESS"&&assignment.confirmed_at===null))
      throw Error("Invalid status transition")
     const receipt=await promotionReceipt(()=>client.rpc("upt_start_promotion_task",{p_assignment:id}),id,req.signal)
     if(receipt!=="confirmed")throw Error("Promotion task start not confirmed")
    }else{
     if(assignment.status!=="IN PROGRESS")throw Error("Only started tasks accept evidence")
     const file=fd.get("evidence")
     if(!(file instanceof File))throw Error("Evidence photo required")
     const proof=await photo(client,actor.id,file,"promotion",req.signal)
     await confirmPromotionPhoto(client,actor.id,id,false,proof,req.signal)
    }
    break
   }
   case "createProposal":{
    const event=uuid(checklistFormText(fd,"event")),title=(checklistFormText(fd,"title")??"").trim(),detail=checklistFormText(fd,"details")??""
    if(!title||title.length>180||detail.length>2000)throw Error("Invalid proposal")
    const start=parseBrusselsRosterTime((checklistFormText(fd,"start")??"").trim()),end=parseBrusselsRosterTime((checklistFormText(fd,"end")??"").trim())
    if(end<=start)throw Error("Invalid shift time interval")
    await confirmRosterAction(()=>client.rpc("upt_admin_roster_create",{
     p_event:event,p_title:title,p_details:detail,p_start:start.toISOString(),p_end:end.toISOString()
    }),"create","Roster proposal rejected",req.signal)
    break
   }
   case "shiftAction":{
    const id=uuid(checklistFormText(fd,"id")),action=(checklistFormText(fd,"action")??"").trim()
    if(!["target","apply"].includes(action))throw Error("Invalid shift change")
    if(action==="target"){
     const shift=uuid(checklistFormText(fd,"shift"))
     await confirmRosterAction(()=>client.rpc("upt_admin_roster_target",{p_id:id,p_shift:shift}),"transition","Roster transition rejected",req.signal)
    }else{
     await confirmRosterAction(()=>client.rpc("upt_admin_roster_apply",{p_id:id}),"transition","Roster transition rejected",req.signal)
    }
    break
   }
   case "planNewShift":{
    const id=uuid(checklistFormText(fd,"id")),workplace=uuid(checklistFormText(fd,"workplace")),user=uuid(checklistFormText(fd,"staff"))
    const role=(checklistFormText(fd,"role")??"").trim(),kind=(checklistFormText(fd,"kind")??"").trim()||"event"
    if(!role||role.length>200||!["event","setup","breakdown"].includes(kind))
     throw Error("Invalid shift")
    const overlapValue=checklistFormText(fd,"overlap")
    if(overlapValue!==null&&overlapValue!=="on"&&overlapValue!=="off")throw Error("Invalid overlap setting")
    const overlap=overlapValue==="on"
    await confirmRosterAction(()=>client.rpc("upt_admin_roster_plan_new",{
     p_id:id,p_workplace:workplace,p_user:user,p_role_name:role,
     p_shift_kind:kind,p_overlap_allowed:overlap
    }),"transition","Roster preparation rejected",req.signal)
    break
   }
   case "changeStatus":{
    const id=uuid(checklistFormText(fd,"id")),action=(checklistFormText(fd,"action")??"").trim(),note=(checklistFormText(fd,"note")??"").trim()
    if(!["submit","approve","reject"].includes(action)||note.length>2000||
      action==="reject"&&!note)throw Error("Invalid roster status")
    if(action!=="submit"){
     const {data}=await readRosterReview(signal=>client.from("admin_roster_proposals").select("id,created_by,status")
      .eq("id",id).retry(false).abortSignal(signal).maybeSingle(),req.signal)
     if(data?.id!==id||typeof data.created_by!=="string"||!data.created_by||data.status!=="submitted"||data.created_by===actor.id)
      throw Error("Self-approval or invalid status")
    }
    if(action==="submit")await confirmRosterAction(()=>client.rpc("upt_admin_roster_submit",{p_id:id}),"transition","Roster transition rejected",req.signal)
    else await confirmRosterAction(()=>client.rpc("upt_admin_roster_review",{
     p_id:id,p_approve:action==="approve",p_note:note
    }),"transition","Roster review rejected",req.signal)
    break
   }
   case "saveAdministrationEventDraft":{
    const args=administrationDraftFields(fd)
    const location=administrationDraftLocation(fd)
    const returnTo=await confirmedDraftReturn(()=>location?client.rpc("upt_administration_save_located_event_draft",{...args,...location}):
     client.rpc("upt_administration_save_event_draft",args),args.p_event_id??"",req.signal)
    return redirect(returnTo)
   }
   case "markAdministrationNotificationRead":{
    const id=uuid(fd.get("notification_id"))
    const saved=await confirmCrewAction("upt_mark_notification_read",signal=>
     platformRpcOnce(client,"upt_mark_notification_read",{p_notification:id},signal),req.signal)
    if(!saved)return failure(422,"action_failed")
    break
   }
   case "markAllAdministrationNotificationsRead":{
    const intent=notificationInboxIntent(fd)
    const {data,error}=await requestNotificationInboxUpdate(()=>client.rpc("upt_manage_own_notification_inbox",intent),req.signal)
    if(error)throw Error("Notification update rejected")
    if(!confirmedNotificationInboxCount(data,intent))throw new NotificationInboxWriteUnconfirmed()
    break
   }
   default:return failure(404,"unknown_action")
  }
  return done()
 }catch(error){
  if(error instanceof CrewConfirmationUnconfirmed)return crewConfirmationUnconfirmedResponse(req)
  if(error instanceof NotificationInboxWriteUnconfirmed)return notificationInboxUnconfirmedResponse(req)
  if(error instanceof DraftSaveUnconfirmed)return draftSaveUnconfirmedResponse(req)
  if(error instanceof RosterActionUnconfirmed)return rosterActionUnconfirmedResponse(req)
  if(error instanceof RosterReviewUnavailable)return rosterReviewUnavailableResponse(req)
  if(error instanceof PromotionPhotoUnconfirmed)return promotionPhotoResponse(req)
  if(error instanceof TaskRemovalUnconfirmed)return taskRemovalUnconfirmed(req)
  if(error instanceof TaskSaveUnconfirmed)return taskWriteUnconfirmed(req)
  if(["updateAssignment","assignPromotionTask","removePromotionAssignment"].includes(name)&&(req.signal.aborted||error instanceof DOMException&&error.name==="TimeoutError"))return failure(503,"action_unavailable")
  return failure(422,"action_failed")
 }
}
