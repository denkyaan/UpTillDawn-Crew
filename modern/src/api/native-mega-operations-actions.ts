import {withRequestDeadline} from "../../../lib/request-deadline.ts"
import {parseEventUpdate} from "../shared/event-update-form.ts"
import {eventConfigurationUnconfirmedResponse} from "../../../lib/events/event-configuration-receipt.ts"
import {confirmPlatformRow,confirmPlatformInsert,knowledgeArticleEvent,PlatformOperationFailure,platformOperationFailure,platformOperationReceipt} from '../../../lib/administration/platform-operation-receipts.ts'
import {knowledgeArticleInput} from '../../../lib/administration/knowledge-article-input.ts'
import {salesEuroToCents} from '../../../lib/sales/euro-amount.ts'
import {ChecklistItemMutationUnconfirmed,checklistItemMutationUnconfirmed,mutateChecklistItem} from "../../../lib/crew/checklist-item-mutation.ts"
import {confirmTaskAssignmentRemoval,readTaskRemovalScope,TaskRemovalUnconfirmed,taskRemovalUnconfirmed} from "../../../lib/crew/task-assignment-confirmation.ts"
import {registerOperationalQr,QrRegistrationFailure,qrRegistrationFailure,type QrCreateQuery} from "../../../lib/qr-resource-registration.ts"
import {archiveEventDocumentAndCleanup,EventDocumentArchiveUnconfirmed,eventDocumentArchiveUnconfirmedResponse} from "../../../lib/crew/event-document-write-confirmation.ts"
import {assetMaintenanceTimestamp} from '../../../lib/administration/asset-maintenance-clock.ts'
import {confirmedNotificationInboxCount,notificationInboxIntent,NotificationInboxWriteUnconfirmed,notificationInboxUnconfirmedResponse,requestNotificationInboxUpdate} from "../../../lib/notification-inbox-intent.ts"
// Wave seven B: ten direct-table and post-RPC original admin/crew operations.
// Source UI and server-side flag stay unchanged; real Main-QA writes disabled.
import {z} from "zod"
import {platformRpcOnce,type NativeAdminActionDb} from "./native-admin-actions.ts"
import {parseMegaRequest,hasAdminRole,uuid,option,done,failure} from "./native-mega-helpers.ts"

export const megaOperationsActionIds=[
 "lib/actions/platform.ts#savePayRate",
 "lib/actions/platform.ts#createKnowledgeArticle",
 "lib/actions/platform.ts#createQrResource",
 "lib/actions/platform.ts#updateAssetMetadata",
 "lib/actions/uptilldawn.ts#removeOperationalChecklistItem",
 "lib/actions/uptilldawn.ts#reopenOperationalChecklistItem",
 "lib/actions/uptilldawn.ts#archiveEventDocument",
 "lib/actions/uptilldawn.ts#removeTaskAssignment",
 "lib/actions/uptilldawn.ts#markAllNotificationsRead",
 "lib/actions/uptilldawn.ts#updateEvent",
] as const
export type MegaOperationsActionId=typeof megaOperationsActionIds[number]
const ids=new Set<string>(megaOperationsActionIds)
export const megaOperationsAllowed=(id:string|null):id is MegaOperationsActionId=>
 typeof id==="string"&&ids.has(id)
const manager=(role:string)=>["admin","responsible_lead"].includes(role)
export async function megaOperationsResponse(
 req:Request,db:NativeAdminActionDb,selected:MegaOperationsActionId
):Promise<Response>{
 const isMarkAll=selected==="lib/actions/uptilldawn.ts#markAllNotificationsRead"
 const parsed=await parseMegaRequest(req,db,selected,isMarkAll?-2:0,undefined,req.signal)
 if(!parsed.ok)return parsed.response
 const {fd,actor,db:client}=parsed
 const id=selected.split("#")[1]
 const effectiveRole=actor.effective_role||actor.role
 const isAdminWorkflow=[
  "savePayRate","createKnowledgeArticle","createQrResource",
  "updateAssetMetadata","updateEvent"
 ].includes(id)
 if(isAdminWorkflow){
  if(!hasAdminRole(actor))return failure(422,"action_failed")
  try{
   const {data,error}=await withRequestDeadline(3500,
    signal=>platformRpcOnce(client,"upt_is_admin",{uid:actor.id},signal),req.signal)
   if(error||data!==true)return failure(422,"action_failed")
  }catch{return failure(503,"action_unavailable")}
 }
 if(["removeOperationalChecklistItem","removeTaskAssignment","archiveEventDocument"].includes(id)
  &&!manager(effectiveRole))return failure(422,"action_failed")
 try{
  switch(id){
   case "savePayRate":{
    const hourly=salesEuroToCents(fd.get("hourly_rate"))
    const multiplier=z.coerce.number().min(1).max(5).parse(fd.get("employer_multiplier")||1)
    const effective=z.string().date().parse(fd.get("effective_from"))
    await confirmPlatformInsert((id,signal)=>client.from("staff_pay_rates").insert({
     id,
     user_id:uuid(fd.get("user_id")),hourly_rate_cents:hourly,
     employer_cost_multiplier_bps:Math.round(multiplier*10000),
     currency:"EUR",effective_from:effective,notes:option(fd,"notes",1000)||null,
     created_by:actor.id
    }).select("id").retry(false).abortSignal(signal).maybeSingle(),8000,req.signal)
    return done({saved:true})
   }
   case "createKnowledgeArticle":{
    const article=knowledgeArticleInput(fd)
    const event=await knowledgeArticleEvent(article.event,article.workplace,
     (id,signal)=>client.from("workplaces").select("id,event_id").eq("id",id).retry(false).abortSignal(signal).maybeSingle(),req.signal)
    await confirmPlatformInsert((id,signal)=>client.from("knowledge_articles").insert({
     id,event_id:event,workplace_id:article.workplace,category:article.category,
     title:article.title,body:article.body,offline_critical:article.offline_critical,
     is_published:true,created_by:actor.id,
    }).select("id").retry(false).abortSignal(signal).maybeSingle(),8000,req.signal)
    return done({saved:true})
   }
   case "createQrResource":{
    await registerOperationalQr(fd,(workplace,signal)=>client.from("workplaces").select("id,event_id")
     .eq("id",workplace).retry(false).abortSignal(signal).maybeSingle(),
    (args,signal)=>(client.rpc("upt_create_qr_resource",args) as unknown as QrCreateQuery).retry(false).abortSignal(signal),req.signal)
    return done({saved:true})
   }
   case "updateAssetMetadata":{
    const reorder=z.coerce.number().int().min(0).max(100000)
     .parse(fd.get("reorder_threshold")||0)
    const raw=String(fd.get("unit_cost")||"").trim()
    const unitCost=raw?salesEuroToCents(raw,1_000_000_000):undefined
    const dueAt=assetMaintenanceTimestamp(fd.get("maintenance_due_at"),fd.get("maintenance_occurrence"))
    // The live signed client returns a PostgREST builder for this RPC.
    // The portable shared contract only exposes its Promise interface.
    type AssetRpcQuery={
     retry:(value:false)=>{abortSignal:(signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>}
    }
    await platformOperationReceipt("upt_update_inventory_asset_form",null,signal=>(client.rpc("upt_update_inventory_asset_form",{
     p_item:uuid(fd.get("item_id")),
     p_asset_code:option(fd,"asset_code",120),
     p_barcode:option(fd,"barcode",200),
     p_serial_number:option(fd,"serial_number",200),
     p_location_label:option(fd,"location_label",300),
     p_maintenance_due_at:dueAt,
     p_reorder_threshold:reorder,
     p_unit_cost_cents:unitCost,
     p_notes:option(fd,"asset_notes",4000)
    }) as unknown as AssetRpcQuery).retry(false).abortSignal(signal),8000,req.signal)
    return done({saved:true})
   }
   case "removeOperationalChecklistItem":
   case "reopenOperationalChecklistItem":{
    const item=uuid(fd.get("item_id"))
    const changed=await mutateChecklistItem(item,
     signal=>client.from("checklist_items").select("id,photo_path").eq("id",item).retry(false).abortSignal(signal).maybeSingle(),
     ()=>id==="removeOperationalChecklistItem"
      ?client.rpc("upt_remove_operational_checklist_item",{p_item:item})
      :client.rpc("upt_set_operational_checklist_item",{p_item:item,p_complete:false}),
     path=>client.storage.from("work-media").remove([path]),req.signal)
    if(!changed)throw Error("Checklist RPC rejected")
    return done()
   }
   case "archiveEventDocument":{
    const document=uuid(fd.get("document_id"))
    await archiveEventDocumentAndCleanup(()=>client.rpc("upt_archive_event_document",{p_document:document}),
     path=>client.storage.from("work-media").remove([path]),req.signal)
    return done()
   }
   case "removeTaskAssignment":{
    const assignment=uuid(fd.get("assignment_id"))
    type AssignmentRow={id:string;tasks:{event_id:string;workplace_id:string|null}|null}
    const {data,error:lookup}=await readTaskRemovalScope<{data:AssignmentRow|null;error:unknown}>(signal=>client.from("task_assignments")
     .select("id,tasks(event_id,workplace_id)").eq("id",assignment).retry(false).abortSignal(signal).single(),req.signal)
    const task=data?.id===assignment?data.tasks:null
    if(lookup||!task?.event_id)throw Error("Event task not found")
    if(effectiveRole==="responsible_lead"){
     if(!task.workplace_id)throw Error("No responsible workplace")
     const {data:responsible,error:matchError}=await readTaskRemovalScope<{data:{workplace_id:string}|null;error:unknown}>(signal=>client.from("responsible_assignments")
      .select("workplace_id").eq("event_id",task.event_id)
      .eq("workplace_id",task.workplace_id).eq("user_id",actor.id).retry(false).abortSignal(signal).maybeSingle(),req.signal)
     if(matchError||responsible?.workplace_id!==task.workplace_id)throw Error("Not assigned as responsible")
     const {data:allowed,error:featureError}=await readTaskRemovalScope(signal=>
      platformRpcOnce(client,"upt_feature_allowed",{
       p_feature:"tasks",p_event:task.event_id,p_workplace:task.workplace_id
      },signal),req.signal)
     if(featureError||allowed!==true)throw Error("Task permission denied")
    }
    const removed=await confirmTaskAssignmentRemoval(signal=>platformRpcOnce(client,"upt_remove_task_assignment",{p_assignment:assignment},signal),8000,req.signal)
    if(!removed)throw Error("Task assignment removal failed")
    return done()
   }
   case "markAllNotificationsRead":{
    const intent=notificationInboxIntent(fd)
    const {data,error}=await requestNotificationInboxUpdate(()=>client.rpc("upt_manage_own_notification_inbox",intent),req.signal)
    if(error||!confirmedNotificationInboxCount(data,intent))throw Error("Notification update rejected")
    return done()
   }
   case "updateEvent":{
    const input=parseEventUpdate(fd)
    if("code" in input)return done({code:input.code},false)
    try{
     await confirmPlatformRow(input.id,(id,signal)=>client.from("events").update(input.values)
      .eq("id",id).select("id").retry(false).abortSignal(signal).maybeSingle(),8000,req.signal)
    }catch(error){
     if(error instanceof PlatformOperationFailure&&error.kind==="rejected")return done({code:"event_edit_rejected"},false)
     return eventConfigurationUnconfirmedResponse(req)
    }
    return done({saved:true})
   }
  }
  return failure(404,"unknown_action")
 }catch(error){
  if(error instanceof NotificationInboxWriteUnconfirmed)return notificationInboxUnconfirmedResponse(req)
  if(error instanceof PlatformOperationFailure)return platformOperationFailure(req,error)
  if(error instanceof ChecklistItemMutationUnconfirmed)return checklistItemMutationUnconfirmed(req,error)
  if(error instanceof TaskRemovalUnconfirmed)return taskRemovalUnconfirmed(req)
  if(error instanceof EventDocumentArchiveUnconfirmed)return eventDocumentArchiveUnconfirmedResponse(req,error)
  if(error instanceof QrRegistrationFailure)return qrRegistrationFailure(req,error)
  return failure(422,"action_failed")
 }
}
