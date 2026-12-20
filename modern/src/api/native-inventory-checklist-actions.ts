import {checklistFormText,checklistFormCheckbox} from '../../../lib/crew/checklist-form-fields.ts'
import {inventoryFormQuantity,inventoryFormText,inventoryFormValue} from "../../../lib/crew/inventory-form-fields.ts"
import {confirmChecklistLifecycle,ChecklistLifecycleUnconfirmed,checklistLifecycleUnconfirmedResponse} from '../../../lib/crew/checklist-lifecycle-receipt.ts'
// Fourth disabled native action wave: inventory tracking and checklist
// lifecycle. Original action IDs, field names and audited RPCs only.
import {ChecklistCreationUnconfirmed,checklistCreationUnconfirmedResponse,requireChecklistCreation} from "../../../lib/crew/checklist-creation-receipt.ts"
import {confirmInventoryWrite,confirmVoidInventoryWrite,InventoryWriteUnconfirmed,inventoryWriteUnconfirmedResponse,requiresInventoryWriteReceipt,requiresVoidInventoryReceipt} from "../../../lib/crew/inventory-write-receipt.ts"
import {z} from "zod"
import {boundedMigrationForm} from "../../../lib/migration/bounded-form.ts"
import {decode,encode} from "../../../lib/migration/wire.ts"
import {withRequestDeadline} from "../../../lib/request-deadline.ts"
import {platformRpcOnce,type NativeAdminActionDb} from "./native-admin-actions.ts"

export const nativeInventoryManagerActionIds=[
 "lib/actions/uptilldawn.ts#createInventoryItem",
 "lib/actions/uptilldawn.ts#updateInventoryAssetDetails",
 "lib/actions/uptilldawn.ts#reportWorkplaceInventoryCondition",
 "lib/actions/uptilldawn.ts#restockInventoryItem",
 "lib/actions/uptilldawn.ts#issueInventoryItem",
 "lib/actions/uptilldawn.ts#decideInventorySettlement",
 "lib/actions/uptilldawn.ts#restoreInventoryQuantity",
 "lib/actions/uptilldawn.ts#applyOperationalChecklistTemplate",
 "lib/actions/uptilldawn.ts#addOperationalChecklistItem",
 "lib/actions/uptilldawn.ts#closeOperationalChecklist",
 "lib/actions/uptilldawn.ts#reopenOperationalChecklist",
] as const
export const nativeInventoryMemberActionIds=[
 "lib/actions/uptilldawn.ts#settleInventoryIssue",
 "lib/actions/uptilldawn.ts#requestInventorySettlement",
 "lib/actions/uptilldawn.ts#cancelInventorySettlement",
] as const
export const nativeInventoryActionIds=[...nativeInventoryManagerActionIds,...nativeInventoryMemberActionIds] as const
export type NativeInventoryActionId=typeof nativeInventoryActionIds[number]
const exactIds=new Set<string>(nativeInventoryActionIds)
const managerIds=new Set<string>(nativeInventoryManagerActionIds)
export const nativeInventoryActionAllowed=(id:string|null):id is NativeInventoryActionId=>
 typeof id==="string"&&exactIds.has(id)

const uuid=z.string().uuid()
const text=z.string().trim().min(1).max(200)
const kind=z.enum(["asset","consumable"])
const condition=z.enum(["returned","damaged","missing"])
const badCondition=z.enum(["damaged","missing"])
const phase=z.enum(["opening","closing"])
const decision=z.enum(["approved","rejected"])
const notes=(fd:FormData)=>inventoryFormText(fd,"notes",1000)
const failure=(status:number,code:string)=>Response.json(
 {error:"De actie kon niet worden uitgevoerd. Probeer opnieuw.",code},
 {status,headers:{"Cache-Control":"private, no-store"}}
)
type Command={rpc:string;args:Record<string,unknown>}

export function originalInventoryCommand(id:NativeInventoryActionId,fd:FormData):Command{
 switch(id){
  case "lib/actions/uptilldawn.ts#createInventoryItem":
   return {rpc:"upt_create_inventory_item",args:{
    p_workplace:uuid.parse(inventoryFormValue(fd,"workplace_id")),
    p_name:text.parse(inventoryFormValue(fd,"name")),
    p_category:inventoryFormText(fd,"category",120),
    p_quantity:inventoryFormQuantity(fd),
    p_item_kind:kind.parse(inventoryFormValue(fd,"item_kind")||"consumable")
   }}
  case "lib/actions/uptilldawn.ts#updateInventoryAssetDetails":
   return {rpc:"upt_set_inventory_asset_details",args:{
    p_item:uuid.parse(inventoryFormValue(fd,"item_id")),
    p_kind:kind.parse(inventoryFormValue(fd,"item_kind")),
    p_asset_code:inventoryFormText(fd,"asset_code",120),
    p_barcode:inventoryFormText(fd,"barcode",120),
    p_serial_number:inventoryFormText(fd,"serial_number",200)
   }}
  case "lib/actions/uptilldawn.ts#reportWorkplaceInventoryCondition":
   return {rpc:"upt_report_workplace_inventory_condition",args:{
    p_item:uuid.parse(inventoryFormValue(fd,"item_id")),
    p_phase:phase.parse(inventoryFormValue(fd,"phase")),
    p_condition:badCondition.parse(inventoryFormValue(fd,"condition")),
    p_quantity:inventoryFormQuantity(fd),
    p_notes:notes(fd)
   }}
  case "lib/actions/uptilldawn.ts#restockInventoryItem":
   return {rpc:"upt_restock_inventory_item",args:{
    p_item:uuid.parse(inventoryFormValue(fd,"item_id")),p_quantity:inventoryFormQuantity(fd),
    p_notes:notes(fd)
   }}
  case "lib/actions/uptilldawn.ts#issueInventoryItem":
   return {rpc:"upt_issue_inventory",args:{
    p_item:uuid.parse(inventoryFormValue(fd,"item_id")),
    p_user:uuid.parse(inventoryFormValue(fd,"user_id")),p_quantity:inventoryFormQuantity(fd),
    p_notes:notes(fd)
   }}
  case "lib/actions/uptilldawn.ts#settleInventoryIssue":
   return {rpc:"upt_settle_inventory_issue",args:{
    p_issue:uuid.parse(inventoryFormValue(fd,"issue_id")),
    p_condition:condition.parse(inventoryFormValue(fd,"condition")),
    p_quantity:inventoryFormQuantity(fd),p_notes:notes(fd)
   }}
  case "lib/actions/uptilldawn.ts#requestInventorySettlement":
   return {rpc:"upt_request_inventory_settlement",args:{
    p_issue:uuid.parse(inventoryFormValue(fd,"issue_id")),
    p_condition:condition.parse(inventoryFormValue(fd,"condition")),
    p_quantity:inventoryFormQuantity(fd),p_notes:notes(fd)
   }}
  case "lib/actions/uptilldawn.ts#cancelInventorySettlement":
   return {rpc:"upt_cancel_inventory_settlement",args:{
    p_request:uuid.parse(inventoryFormValue(fd,"request_id"))
   }}
  case "lib/actions/uptilldawn.ts#decideInventorySettlement":{
   const outcome=decision.parse(inventoryFormValue(fd,"decision"))
   const note=inventoryFormText(fd,"note",1000)??""
   if(outcome==="rejected"&&note.length<3)throw Error("Invalid rejection reason",{cause:"inventory_decision_note"})
   return {rpc:"upt_decide_inventory_settlement",args:{
    p_request:uuid.parse(inventoryFormValue(fd,"request_id")),
    p_decision:outcome,...(note?{p_note:note}:{})
   }}
  }
  case "lib/actions/uptilldawn.ts#restoreInventoryQuantity":
   return {rpc:"upt_restore_inventory_quantity",args:{
    p_item:uuid.parse(inventoryFormValue(fd,"item_id")),
    p_condition:badCondition.parse(inventoryFormValue(fd,"condition")),
    p_quantity:inventoryFormQuantity(fd),p_notes:notes(fd)
   }}
  case "lib/actions/uptilldawn.ts#applyOperationalChecklistTemplate":
   return {rpc:"upt_apply_operational_checklist_template",args:{
    p_template:uuid.parse(checklistFormText(fd,"template_id")),
    p_event:uuid.parse(checklistFormText(fd,"event_id")),
    p_workplace:uuid.parse(checklistFormText(fd,"workplace_id"))
   }}
  case "lib/actions/uptilldawn.ts#addOperationalChecklistItem":
   return {rpc:"upt_add_operational_checklist_item",args:{
    p_checklist:uuid.parse(checklistFormText(fd,"checklist_id")),
    p_label:z.string().trim().min(1).max(300).parse(checklistFormText(fd,"label")),
    p_required:checklistFormCheckbox(fd,"required"),
    p_requires_photo:checklistFormCheckbox(fd,"requires_photo")
   }}
  case "lib/actions/uptilldawn.ts#closeOperationalChecklist":
   return {rpc:"upt_close_operational_checklist",args:{
    p_checklist:uuid.parse(checklistFormText(fd,"checklist_id"))
   }}
  case "lib/actions/uptilldawn.ts#reopenOperationalChecklist":
   return {rpc:"upt_reopen_operational_checklist",args:{
    p_checklist:uuid.parse(checklistFormText(fd,"checklist_id"))
   }}
 }
}

export async function nativeInventoryActionResponse(
 request:Request,db:NativeAdminActionDb,selected:NativeInventoryActionId
):Promise<Response>{
 const url=new URL(request.url),site=request.headers.get("sec-fetch-site")
 if(request.headers.get("origin")!==url.origin||(site&&site!=="same-origin"))
  return failure(403,"migration_disabled")
 if(!(request.headers.get("content-type")||"").startsWith("multipart/form-data;"))
  return failure(415,"invalid_content_type")
 let body:FormData
 try{body=await boundedMigrationForm(request,64*1024)}
 catch{return failure(413,"invalid_form")}
 if(body.get("_id")!==selected)return failure(404,"unknown_action")
 const payload=body.get("_args")
 if(typeof payload!=="string"||payload.length>1024*1024)
  return failure(413,"invalid_arguments")
 let args:unknown
 try{args=decode(JSON.parse(payload),body)}
 catch{return failure(400,"invalid_arguments")}
 if(!Array.isArray(args)||args.length!==1||!(args[0] instanceof FormData))
  return failure(400,"invalid_arguments")
 try{
  const access=await withRequestDeadline(6000,async signal=>{
   const {data:{user},error:authError}=await db.auth.getUser()
   signal.throwIfAborted()
   if(authError||!user)return "unauthenticated"
   const {data:profiles,error:profileError}=await platformRpcOnce(db,"upt_current_profile",undefined,signal)
   signal.throwIfAborted()
   if(profileError!==null||!Array.isArray(profiles)||profiles.length>1)return "unavailable"
   if(profiles.length===0)return "denied"
   const profile=profiles[0]
   if(typeof profile?.approved!=="boolean"||typeof profile?.account_blocked!=="boolean")return "unavailable"
   if(!profile.approved||profile.account_blocked)return "denied"
   if(managerIds.has(selected)){
    const {data:effectiveRole,error:roleError}=await platformRpcOnce(db,"upt_current_effective_role",undefined,signal)
    signal.throwIfAborted()
    // A profile role is not a substitute for the confirmed active role.
    if(roleError!==null||typeof effectiveRole!=="string"||!effectiveRole.trim())return "unavailable"
    if(!["admin","responsible_lead"].includes(effectiveRole))return "denied"
   }
   return "ready"
  },request.signal).catch(()=>"unavailable" as const)
  if(access==="unavailable")return failure(503,"access_unavailable")
  if(access==="unauthenticated")return failure(401,"authentication_required")
  if(access==="denied")return failure(422,"action_failed")
  const command=originalInventoryCommand(selected,args[0])
  const write=(signal:AbortSignal)=>platformRpcOnce(db,command.rpc,command.args,signal)
  if(command.rpc==="upt_apply_operational_checklist_template"||command.rpc==="upt_add_operational_checklist_item"){
   const saved=await requireChecklistCreation(write,request.signal)
   if(!saved)return failure(422,"action_failed")
  }else if(command.rpc==="upt_close_operational_checklist"||command.rpc==="upt_reopen_operational_checklist"){
   const saved=await confirmChecklistLifecycle(write,{signal:request.signal})
   if(!saved)return failure(422,"action_failed")
  }else if(requiresVoidInventoryReceipt(command.rpc)){
   const saved=await confirmVoidInventoryWrite(write,request.signal)
   if(!saved)return failure(422,command.rpc==="upt_decide_inventory_settlement"?"inventory_decision_rejected":"action_failed")
  }else{
   const saved=requiresInventoryWriteReceipt(command.rpc)&&await confirmInventoryWrite(write,request.signal)
   if(!saved)return failure(422,"action_failed")
  }
  const value=command.rpc==="upt_set_inventory_asset_details"||command.rpc==="upt_decide_inventory_settlement"?{saved:true}:undefined
  return Response.json({value:encode(value,new FormData()),refresh:true},{
   headers:{"Cache-Control":"private, no-store"}
  })
 }catch(error){
  if(error instanceof Error&&error.cause==="inventory_decision_note")return failure(422,"inventory_decision_note")
  if(error instanceof ChecklistLifecycleUnconfirmed)return checklistLifecycleUnconfirmedResponse(request)
  if(error instanceof InventoryWriteUnconfirmed)return inventoryWriteUnconfirmedResponse(request)
  return error instanceof ChecklistCreationUnconfirmed?checklistCreationUnconfirmedResponse(request):failure(422,"action_failed")
 }
}
