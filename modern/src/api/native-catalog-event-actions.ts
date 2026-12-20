import {checklistFormCheckbox,checklistFormText} from '../../../lib/crew/checklist-form-fields.ts'
import {EventCreateFormError,parseEventDuplicate} from '../shared/event-create-form.ts'
// Sixth disabled Main-QA action wave: original catalog maintenance, event
// templates, event duplication/archive aliases and checklist creation.
// The original Next UI and production remain unchanged; Hono writes stay OFF.
import {ChecklistCreationUnconfirmed,ChecklistWorkplaceUnavailable,checklistCreationUnconfirmedResponse,readChecklistWorkplaceEvent,requireChecklistCreation} from "../../../lib/crew/checklist-creation-receipt.ts"
import {z} from "zod"
import {EventTemplateFormError,parseTemplateApply,parseTemplateCapture} from "../shared/event-template-form.ts"
import {eventWorkplaceRecoveryPath} from "../../../lib/events/event-command-navigation.ts"
import {nativeCatalogSyncResponse} from "./native-workplace-catalog-sync.ts"
import {confirmEventConfiguration,confirmEventLifecycle,eventConfigurationUnconfirmedResponse,EventConfigurationUnconfirmed} from "../../../lib/events/event-configuration-receipt.ts"
import {confirmWorkplaceCatalogCreation,confirmWorkplaceCatalogUpdate,WorkplaceCatalogCreationUnconfirmed,workplaceCatalogCreationUnconfirmedResponse} from "../../../lib/events/workplace-catalog-creation-receipt.ts"
import {tryEventWorkplaceSetup} from "../../../lib/events/workplace-setup.ts"
import {boundedMigrationForm} from "../../../lib/migration/bounded-form.ts"
import {decode,encode} from "../../../lib/migration/wire.ts"
import {requestQueryOnce,withRequestDeadline,type CancellableQuery} from "../../../lib/request-deadline.ts"
import {parseAcceptLanguage,parseUiLocale} from "../../../lib/locale-preferences.ts"
import type {NativeAdminActionDb} from "./native-admin-actions.ts"

export const nativeCatalogAdminActionIds=[
 "lib/actions/workplace-catalog.ts#createCatalogWorkplace",
 "lib/actions/workplace-catalog.ts#updateCatalogWorkplace",
 "lib/actions/workplace-catalog.ts#createCatalogItem",
 "lib/actions/workplace-catalog.ts#updateCatalogItem",
 "lib/actions/events.ts#captureEventTemplate",
 "lib/actions/events.ts#applyEventTemplate",
 "lib/actions/uptilldawn.ts#duplicateEvent",
 "lib/actions/uptilldawn.ts#archiveEvent",
 "lib/actions/uptilldawn.ts#deleteEvent",
] as const
export const nativeCatalogManagerActionIds=[
 "lib/actions/uptilldawn.ts#createOperationalChecklist",
] as const
export const nativeCatalogActionIds=[...nativeCatalogAdminActionIds,...nativeCatalogManagerActionIds] as const
export type NativeCatalogActionId=typeof nativeCatalogActionIds[number]
const ids=new Set<string>(nativeCatalogActionIds)
const adminIds=new Set<string>(nativeCatalogAdminActionIds)
export const nativeCatalogActionAllowed=(id:string|null):id is NativeCatalogActionId=>
 typeof id==="string"&&ids.has(id)

const uuid=z.string().uuid()
const title=z.string().trim().min(1).max(200)
const nonnegative=z.coerce.number().int().min(0).max(10000)
const stock=z.coerce.number().int().min(0).max(100000)
type CatalogWriteRpc="upt_create_workplace_catalog"|"upt_create_workplace_catalog_item"|
 "upt_update_workplace_catalog"|"upt_update_workplace_catalog_item"
type EventConfigurationRpc="upt_apply_event_template_v2"|"upt_capture_event_template"|"upt_duplicate_event"
type Command={args:Record<string,unknown>}&(
 {rpc:CatalogWriteRpc;post:"sync-future"}|
 {rpc:EventConfigurationRpc;post?:"sync-created"}|
 {rpc:"upt_create_operational_checklist";post:"read-workplace"}|
 {rpc:"upt_archive_event";post?:never}
)
const noStore={"Cache-Control":"private, no-store"}
const fail=(status:number,code:string)=>Response.json({
 error:"De actie kon niet worden uitgevoerd. Probeer opnieuw.",code
},{status,headers:noStore})


const catalogAccessCopy={
 nl:"Je toegang kon niet worden gecontroleerd. Er is niets opgeslagen. Probeer opnieuw.",
 fr:"Impossible de vérifier votre accès. Rien n’a été enregistré. Réessayez.",
 en:"Your access could not be checked. Nothing was saved. Try again.",
 de:"Dein Zugang konnte nicht geprüft werden. Es wurde nichts gespeichert. Versuche es erneut.",
} as const
function catalogAccessUnavailable(request:Request){
 const cookie=request.headers.get("cookie")?.split(";").map(value=>value.trim())
  .find(value=>value.startsWith("uptilldawn-language="))?.slice("uptilldawn-language=".length)
 const locale=parseUiLocale(cookie)??parseAcceptLanguage(request.headers.get("accept-language"))??"nl"
 return Response.json({code:"catalog_access_unavailable",error:catalogAccessCopy[locale]},{status:503,headers:noStore})
}

function capacity(fd:FormData){
 const minimum=nonnegative.parse(checklistFormText(fd,"minimum_staff")||0)
 const target=nonnegative.parse(checklistFormText(fd,"target_staff")||0)
 const maxRaw=String(checklistFormText(fd,"maximum_staff")||"").trim()
 const maximum=maxRaw?nonnegative.parse(maxRaw):undefined
 if(minimum>target||(maximum!==undefined&&target>maximum))
  throw Error("Invalid workplace capacity")
 return {
  p_minimum_staff:minimum,p_target_staff:target,p_maximum_staff:maximum
 }
}
const optional=(fd:FormData,key:string,max:number)=>
 String(checklistFormText(fd,key)||"").trim().slice(0,max)||undefined
function validateEventControls(fd:FormData,keys:readonly string[],error:()=>Error){
 try{for(const key of keys)checklistFormText(fd,key)}
 catch{throw error()}
}
export function originalCatalogCommand(id:NativeCatalogActionId,fd:FormData):Command{
 switch(id){
  case "lib/actions/workplace-catalog.ts#createCatalogWorkplace":
   return {rpc:"upt_create_workplace_catalog",post:"sync-future",args:{
    p_name:title.parse(checklistFormText(fd,"name")),
    p_description:optional(fd,"description",1000),
    p_sort_order:nonnegative.parse(checklistFormText(fd,"sort_order")||0),
    ...capacity(fd)
   }}
  case "lib/actions/workplace-catalog.ts#updateCatalogWorkplace":
   return {rpc:"upt_update_workplace_catalog",post:"sync-future",args:{
    p_workplace:uuid.parse(checklistFormText(fd,"workplace_id")),
    p_name:title.parse(checklistFormText(fd,"name")),
    p_description:optional(fd,"description",1000),
    p_sort_order:nonnegative.parse(checklistFormText(fd,"sort_order")||0),
    ...capacity(fd),
    p_is_active:checklistFormCheckbox(fd,"is_active")
   }}
  case "lib/actions/workplace-catalog.ts#createCatalogItem":
   return {rpc:"upt_create_workplace_catalog_item",post:"sync-future",args:{
    p_workplace:uuid.parse(checklistFormText(fd,"workplace_id")),
    p_name:title.parse(checklistFormText(fd,"name")),
    p_category:optional(fd,"category",120),
    p_quantity:stock.parse(checklistFormText(fd,"quantity")||0)
   }}
  case "lib/actions/workplace-catalog.ts#updateCatalogItem":
   return {rpc:"upt_update_workplace_catalog_item",post:"sync-future",args:{
    p_item:uuid.parse(checklistFormText(fd,"item_id")),
    p_name:title.parse(checklistFormText(fd,"name")),
    p_category:optional(fd,"category",120),
    p_quantity:stock.parse(checklistFormText(fd,"quantity")||0),
    p_is_active:checklistFormCheckbox(fd,"is_active")
   }}
  case "lib/actions/events.ts#captureEventTemplate":
   validateEventControls(fd,["event_id","template_name"],()=>new EventTemplateFormError("event_template_invalid"))
   validateEventControls(fd,["section_workplaces","section_briefing","section_tasks","section_checklists","section_inventory"],
    ()=>new EventTemplateFormError("event_template_sections"))
   return {rpc:"upt_capture_event_template",args:parseTemplateCapture(fd)}
  case "lib/actions/events.ts#applyEventTemplate":
   validateEventControls(fd,["template_id","name","venue","address"],()=>new EventTemplateFormError("event_template_invalid"))
   validateEventControls(fd,["start_at","end_at"],()=>new EventTemplateFormError("event_template_dates"))
   return {rpc:"upt_apply_event_template_v2",post:"sync-created",args:parseTemplateApply(fd)}
  case "lib/actions/uptilldawn.ts#duplicateEvent":
   validateEventControls(fd,["event_id","name"],()=>new EventCreateFormError("event_edit_invalid"))
   validateEventControls(fd,["start_at","end_at"],()=>new EventCreateFormError("event_edit_dates"))
   return {rpc:"upt_duplicate_event",args:parseEventDuplicate(fd)}
  case "lib/actions/uptilldawn.ts#archiveEvent":
  case "lib/actions/uptilldawn.ts#deleteEvent":
   return {rpc:"upt_archive_event",args:{p_event:uuid.parse(fd.get("event_id"))}}
  case "lib/actions/uptilldawn.ts#createOperationalChecklist":
   return {rpc:"upt_create_operational_checklist",post:"read-workplace",args:{
    // The original action resolves p_event from the workplace; NEVER accept
    // an untrusted browser-supplied event_id for this foreign key.
    p_event:undefined,
    p_workplace:uuid.parse(checklistFormText(fd,"workplace_id")),
    p_kind:z.enum(["opening","closing","safety","custom"]).parse(checklistFormText(fd,"kind")),
    p_title:title.parse(checklistFormText(fd,"title")),
    p_description:String(checklistFormText(fd,"description")||"").trim().slice(0,2000)
   }}
 }
}
type WorkplaceRowRead={
 retry?:(enabled:boolean)=>WorkplaceRowRead
 abortSignal?:(signal:AbortSignal)=>WorkplaceRowRead
 maybeSingle:()=>PromiseLike<{data:unknown;error:unknown}>
}
async function workplaceEvent(db:NativeAdminActionDb,workplaceId:string,parent:AbortSignal){
 const source=db as unknown as {from:(table:string)=>{
  select(columns:string):{eq(column:string,value:string):WorkplaceRowRead}
 }}
 const event=await readChecklistWorkplaceEvent(workplaceId,signal=>{
  const query=source.from("workplaces").select("id,event_id").eq("id",workplaceId)
  const once=query.retry?.(false)??query
  return (once.abortSignal?.(signal)??once).maybeSingle()
 },parent)
 if(!event)throw Error("Workplace not found")
 return event
}
export async function nativeCatalogActionResponse(
 request:Request,db:NativeAdminActionDb,selected:NativeCatalogActionId
):Promise<Response>{
 const url=new URL(request.url),site=request.headers.get("sec-fetch-site")
 if(request.headers.get("origin")!==url.origin||(site&&site!=="same-origin"))
  return fail(403,"migration_disabled")
 if(!(request.headers.get("content-type")||"").startsWith("multipart/form-data;"))
  return fail(415,"invalid_content_type")
 let body:FormData
 try{body=await boundedMigrationForm(request,64*1024)}
 catch{return fail(413,"invalid_form")}
 if(body.get("_id")!==selected)return fail(404,"unknown_action")
 const raw=body.get("_args")
 if(typeof raw!=="string"||raw.length>1024*1024)
  return fail(413,"invalid_arguments")
 let args:unknown
 try{args=decode(JSON.parse(raw),body)}
 catch{return fail(400,"invalid_arguments")}
 if(!Array.isArray(args)||args.length!==1||!(args[0] instanceof FormData))
  return fail(400,"invalid_arguments")
 const access=await withRequestDeadline(3500,async signal=>{
  const {data:{user},error:authError}=await db.auth.getUser()
  signal.throwIfAborted()
  if(authError||!user)return "unauthenticated" as const
  const read=(name:string,args?:Record<string,unknown>)=>
   requestQueryOnce(db.rpc(name,args) as CancellableQuery<{data:unknown;error:unknown}>,signal)
  if(adminIds.has(selected)){
   const {data:approved,error:approvedError}=await read("upt_is_approved")
   signal.throwIfAborted()
   if(approvedError||approved!==true)return "denied" as const
   const {data:isAdmin,error:adminError}=await read("upt_is_admin",{uid:user.id})
   if(adminError||isAdmin!==true)return "denied" as const
  }else{
   const {data:rows,error:profileError}=await read("upt_current_profile")
   signal.throwIfAborted()
   const profile=Array.isArray(rows)?rows[0]:null
   if(profileError||profile?.approved!==true||profile?.account_blocked===true)
    return "denied" as const
   const {data:role,error:roleError}=await read("upt_current_effective_role")
   if(roleError||!["admin","responsible_lead"].includes(
    typeof role==="string"&&role?role:String(profile.role||"")
   ))return "denied" as const
  }
  signal.throwIfAborted()
  return "ready" as const
 },request.signal).catch(()=>"unavailable" as const)
 if(access==="unavailable"||request.signal.aborted)return catalogAccessUnavailable(request)
 if(access==="unauthenticated")return fail(401,"authentication_required")
 if(access==="denied")return fail(422,"action_failed")
 try{
  const command=originalCatalogCommand(selected,args[0])
  if(command.post==="read-workplace")
   command.args.p_event=await workplaceEvent(db,command.args.p_workplace as string,request.signal)
  const {rpc}=command
  const newConfiguration=rpc==="upt_duplicate_event"||rpc==="upt_capture_event_template"||rpc==="upt_apply_event_template_v2"
  const templateCommand=rpc==="upt_capture_event_template"||rpc==="upt_apply_event_template_v2"
  const newCatalogEntry=rpc==="upt_create_workplace_catalog"||rpc==="upt_create_workplace_catalog_item"
  const catalogUpdate=rpc==="upt_update_workplace_catalog"||rpc==="upt_update_workplace_catalog_item"
  const writeOnce=(signal:AbortSignal)=>requestQueryOnce(db.rpc(rpc,command.args) as
   CancellableQuery<{data:unknown;error:unknown}>,signal)
  const write=async():Promise<{data:unknown;error:unknown}>=>{
   if(rpc==="upt_archive_event"){
    const {confirmed}=await confirmEventLifecycle(()=>db.rpc(rpc,command.args),{signal:request.signal})
    return {data:null,error:!confirmed}
   }
   if(newCatalogEntry)return {data:await confirmWorkplaceCatalogCreation(writeOnce,{signal:request.signal}),error:null}
   if(catalogUpdate)return {data:null,error:!(await confirmWorkplaceCatalogUpdate(writeOnce,{signal:request.signal}))}
   if(newConfiguration){
    const data=await confirmEventConfiguration(writeOnce,{
     signal:request.signal,sourceId:rpc==="upt_duplicate_event"?String(command.args.p_event):undefined,
    })
    return {data,error:null}
   }
   const checklistRpc:"upt_create_operational_checklist"=rpc
   const data=await requireChecklistCreation(signal=>requestQueryOnce(db.rpc(checklistRpc,command.args) as
    CancellableQuery<{data:unknown;error:unknown}>,signal),request.signal)
   return {data,error:null}
  }
  const {data,error}=await write()
  if(newConfiguration&&!error&&!data)return Response.json({value:encode({code:templateCommand?"event_template_rejected":"event_create_rejected"},new FormData()),refresh:false},{headers:noStore})
  if(error||((newConfiguration||newCatalogEntry||command.post==="read-workplace")&&!data))return fail(422,"action_failed")
  if(command.post==="sync-created"){
   if(!data)return fail(422,"action_failed")
   const eventId=uuid.parse(data)
   const setupComplete=await tryEventWorkplaceSetup(()=>db.rpc("upt_sync_workplace_catalog_to_event",{p_event:eventId}),request.signal)
   if(!setupComplete)return Response.json({
    redirect:eventWorkplaceRecoveryPath(args[0].get("event_workspace"),eventId,true)
   },{headers:noStore})
  }else if(command.post==="sync-future")return nativeCatalogSyncResponse(db,false,request.signal)
  return Response.json({value:encode(newConfiguration?{saved:true}:undefined,new FormData()),refresh:true},{headers:noStore})
 }catch(error){
  if(error instanceof EventTemplateFormError||error instanceof EventCreateFormError)return Response.json({value:encode({code:error.code},new FormData()),refresh:false},{headers:noStore})
  if(error instanceof WorkplaceCatalogCreationUnconfirmed)return workplaceCatalogCreationUnconfirmedResponse(request)
  if(error instanceof EventConfigurationUnconfirmed)return eventConfigurationUnconfirmedResponse(request)
  if(error instanceof ChecklistWorkplaceUnavailable)return checklistCreationUnconfirmedResponse(request,true)
  return error instanceof ChecklistCreationUnconfirmed?checklistCreationUnconfirmedResponse(request):fail(422,"action_failed")
 }
}
