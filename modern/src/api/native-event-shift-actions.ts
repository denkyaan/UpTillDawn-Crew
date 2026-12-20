import {rosterControl} from "../../../lib/crew/roster-form-control.ts"
import {withRequestDeadline} from "../../../lib/request-deadline.ts"
import {confirmShiftDecision,confirmShiftPlan,confirmShiftRequest,ShiftPlanUnconfirmed,shiftPlanUnconfirmedResponse,ShiftRequestUnconfirmed,shiftRequestUnconfirmedResponse} from '../../../lib/crew/shift-change-request-receipt.ts'
import {confirmEventLifecycle,EventConfigurationUnconfirmed,eventConfigurationUnconfirmedResponse} from '../../../lib/events/event-configuration-receipt.ts'
// Third independent, disabled-by-default server-action wave: event lifecycle
// and self-service shift changes. Exact original source IDs and Supabase RPCs.
// Never trust a browser role or expose privileged service-role credentials.
import {z} from "zod"
import {boundedMigrationForm} from "../../../lib/migration/bounded-form.ts"
import {decode,encode} from "../../../lib/migration/wire.ts"
import {platformRpcOnce,type NativeAdminActionDb} from "./native-admin-actions.ts"
import {capacityActionFailure} from "./native-mega-helpers.ts"

export const nativeEventAdminActionIds=[
 "lib/actions/events.ts#closeEvent",
 "lib/actions/events.ts#archiveEvent",
 "lib/actions/events.ts#restoreEvent",
 "lib/actions/uptilldawn.ts#decideShiftChange",
 "lib/actions/uptilldawn.ts#cancelShift",
 "lib/actions/uptilldawn.ts#reassignShift",
] as const
export const nativeShiftMemberActionIds=[
 "lib/actions/uptilldawn.ts#confirmShift",
 "lib/actions/uptilldawn.ts#requestShiftReplacement",
 "lib/actions/uptilldawn.ts#requestShiftSwap",
 "lib/actions/uptilldawn.ts#claimOpenShift",
 "lib/actions/uptilldawn.ts#respondShiftChange",
 "lib/actions/uptilldawn.ts#cancelShiftChange",
] as const
export const nativeWaveThreeActionIds=[...nativeEventAdminActionIds,...nativeShiftMemberActionIds] as const
export type NativeWaveThreeActionId=typeof nativeWaveThreeActionIds[number]
const exactIds=new Set<string>(nativeWaveThreeActionIds)
const adminIds=new Set<string>(nativeEventAdminActionIds)
export const nativeWaveThreeAllowed=(id:string|null):id is NativeWaveThreeActionId=>
 typeof id==="string"&&exactIds.has(id)

const uuid=z.string().uuid()
const enumResponse=z.enum(["accepted","declined"])
const enumDecision=z.enum(["approved","rejected"])
const reason=(fd:FormData,max=500)=>String(rosterControl(fd,"reason")||"").trim().slice(0,max)
const requiredReason=(fd:FormData)=>z.string().trim().min(3).max(500).parse(rosterControl(fd,"reason"))
const noStore={"Cache-Control":"private, no-store"}
const failure=(status:number,code:string)=>Response.json(
 {error:"De actie kon niet worden uitgevoerd. Probeer opnieuw.",code},
 {status,headers:noStore}
)
type Command={rpc:string;args:Record<string,unknown>}

// Follow each original lib/actions/{events,uptilldawn}.ts RPC argument name.
// Do not silently add a target user ID, privileged role, implicit check-in,
// or side-effect unrelated to the action.
export function originalWaveThreeCommand(id:NativeWaveThreeActionId,fd:FormData):Command{
 switch(id){
  case "lib/actions/events.ts#closeEvent":{
   const why=String(rosterControl(fd,"reason")||"").trim()||undefined
   return {rpc:"upt_close_event",args:{
    p_event:uuid.parse(rosterControl(fd,"event_id")),
    p_force:rosterControl(fd,"force")==="on",p_reason:why
   }}
  }
  case "lib/actions/events.ts#archiveEvent":{
   const event=uuid.parse(rosterControl(fd,"event_id"))
   const why=String(rosterControl(fd,"reason")||"").trim()
   return rosterControl(fd,"force")==="on"
    ?{rpc:"upt_force_archive_event",args:{p_event:event,p_reason:why}}
    :{rpc:"upt_archive_event",args:{p_event:event}}
  }
  case "lib/actions/events.ts#restoreEvent":{
   const why=String(rosterControl(fd,"reason")||"").trim()||undefined
   return {rpc:"upt_restore_event",args:{
    p_event:uuid.parse(rosterControl(fd,"event_id")),p_reason:why
   }}
  }
  case "lib/actions/uptilldawn.ts#decideShiftChange":{
   const decision=enumDecision.parse(rosterControl(fd,"decision"))
   const why=reason(fd)
   if(decision==="rejected"&&why.length<3)throw Error("Invalid rejection reason")
   return {rpc:"upt_decide_shift_change",args:{
    p_request:uuid.parse(rosterControl(fd,"request_id")),p_decision:decision,
    ...(why?{p_reason:why}:{})
   }}
  }
  case "lib/actions/uptilldawn.ts#cancelShift":{
   const why=reason(fd)
   return {rpc:"upt_cancel_shift",args:{
    p_shift:uuid.parse(rosterControl(fd,"shift_id")),...(why?{p_reason:why}:{})
   }}
  }
  case "lib/actions/uptilldawn.ts#reassignShift":
   return {rpc:"upt_reassign_shift",args:{
    p_shift:uuid.parse(rosterControl(fd,"shift_id")),
    p_user:uuid.parse(rosterControl(fd,"user_id")),p_reason:requiredReason(fd)
   }}
  case "lib/actions/uptilldawn.ts#confirmShift":
   return {rpc:"upt_confirm_shift",args:{p_shift:uuid.parse(rosterControl(fd,"shift_id"))}}
  case "lib/actions/uptilldawn.ts#requestShiftReplacement":
   return {rpc:"upt_request_shift_change",args:{
    p_type:"replacement",p_shift:uuid.parse(rosterControl(fd,"shift_id")),
    p_replacement:uuid.parse(rosterControl(fd,"replacement_user_id")),p_reason:requiredReason(fd)
   }}
  case "lib/actions/uptilldawn.ts#requestShiftSwap":
   return {rpc:"upt_request_shift_change",args:{
    p_type:"swap",p_shift:uuid.parse(rosterControl(fd,"shift_id")),
    p_replacement:uuid.parse(rosterControl(fd,"replacement_user_id")),
    p_target_shift:uuid.parse(rosterControl(fd,"target_shift_id")),p_reason:requiredReason(fd)
   }}
  case "lib/actions/uptilldawn.ts#claimOpenShift":
   return {rpc:"upt_request_shift_change",args:{
    p_type:"claim-open-shift",p_shift:uuid.parse(rosterControl(fd,"shift_id")),
    p_reason:requiredReason(fd)
   }}
  case "lib/actions/uptilldawn.ts#respondShiftChange":
   return {rpc:"upt_respond_shift_change",args:{
    p_request:uuid.parse(rosterControl(fd,"request_id")),p_response:enumResponse.parse(rosterControl(fd,"response"))
   }}
  case "lib/actions/uptilldawn.ts#cancelShiftChange":
   return {rpc:"upt_cancel_shift_change",args:{p_request:uuid.parse(rosterControl(fd,"request_id"))}}
 }
}

/** Signed Supabase user, DB approval and original owner/role/RLS remain
 * mandatory. Public deployment flag is strictly false; no mutation is
 * reachable on the deployed Main-QA Worker. */
export async function nativeWaveThreeActionResponse(
 request:Request,db:NativeAdminActionDb,selected:NativeWaveThreeActionId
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
 const access=await withRequestDeadline(6500,async signal=>{
  const {data:{user},error:authError}=await db.auth.getUser()
  signal.throwIfAborted()
  if(authError||!user)return {status:401} as const
  // Authorize every event/shift action before issuing a write. If a browser
  // abandons the request, never resume from a late approval or profile read.
  if(adminIds.has(selected)){
   const {data:approved,error:approvalError}=await platformRpcOnce(db,"upt_is_approved",undefined,signal)
   signal.throwIfAborted()
   if(approvalError||approved!==true)return {status:422} as const
   const {data:admin,error:adminError}=await platformRpcOnce(db,"upt_is_admin",{uid:user.id},signal)
   signal.throwIfAborted()
   if(adminError||admin!==true)return {status:422} as const
  }else{
   const {data:profiles,error:profileError}=await platformRpcOnce(db,"upt_current_profile",undefined,signal)
   signal.throwIfAborted()
   const profile=Array.isArray(profiles)?profiles[0]:null
   if(profileError||profile?.approved!==true||profile?.account_blocked!==false)
    return {status:422} as const
  }
  return {status:200,user} as const
 },request.signal).catch(()=>({status:503} as const))
 if(access.status===503)return failure(503,"action_unavailable")
 if(access.status===401)return failure(401,"authentication_required")
 if(access.status===422)return failure(422,"action_failed")
 const {user}=access
 try{
  const command=originalWaveThreeCommand(selected,args[0])
  if(selected.startsWith("lib/actions/events.ts#")){
   const result=await confirmEventLifecycle(()=>db.rpc(command.rpc,command.args),{signal:request.signal})
   if(!result.confirmed)return failure(422,"action_failed")
   return Response.json({value:encode(undefined,new FormData()),refresh:true},{headers:noStore})
  }
  const once=(operation:ReturnType<NativeAdminActionDb["rpc"]>,signal:AbortSignal)=>{
   const mutation=operation as typeof operation&{
    retry?:(enabled:boolean)=>typeof operation
    abortSignal?:(abortSignal:AbortSignal)=>typeof operation
   }
   const request=(mutation.retry?.(false)??mutation) as typeof mutation
   return request.abortSignal?.(signal)??request
  }
  if(command.rpc==="upt_respond_shift_change"||command.rpc==="upt_cancel_shift_change"||command.rpc==="upt_decide_shift_change"){
   const id=uuid.parse(command.args.p_request)
   const result=await confirmShiftDecision(id,
    command.rpc==="upt_respond_shift_change"?{kind:"respond",actorId:user.id,response:enumResponse.parse(command.args.p_response)}
     :command.rpc==="upt_cancel_shift_change"?{kind:"cancel",actorId:user.id}
     :{kind:"decide",status:enumDecision.parse(command.args.p_decision),reason:String(command.args.p_reason??"")},
    signal=>once(db.rpc(command.rpc,command.args),signal),
    signal=>{
     const operation=db.rpc("upt_shift_change_requests")
     const filter=operation as typeof operation&{
      select?:(columns:string)=>typeof operation
      eq?:(column:string,value:string)=>typeof operation
     }
     const columns=filter.select?.("id,status,replacement_response,replacement_user_id,requester_id,decision_reason")??filter
     const query=(columns as typeof filter).eq?.("id",id)
     if(!query)throw new ShiftRequestUnconfirmed()
     return once(query,signal)
    },{signal:request.signal})
   if(!result.confirmed)return (command.rpc==="upt_decide_shift_change"?capacityActionFailure(result.error):null)??failure(422,"action_failed")
   return Response.json({value:encode(undefined,new FormData()),refresh:true},{headers:noStore})
  }
  if(command.rpc==="upt_request_shift_change"){
   const result=await confirmShiftRequest(signal=>once(db.rpc(command.rpc,command.args),signal),{signal:request.signal})
   if(result==="rejected")return failure(422,"action_failed")
   return Response.json({value:encode(undefined,new FormData()),refresh:true},{headers:noStore})
  }
  const result=await confirmShiftPlan(()=>db.rpc(command.rpc,command.args),"void",request.signal)
  if(!result.confirmed)return ((command.rpc==="upt_confirm_shift"||command.rpc==="upt_reassign_shift")?capacityActionFailure(result.error):null)??failure(422,"action_failed")
  return Response.json({value:encode(undefined,new FormData()),refresh:true},{headers:noStore})
 }catch(error){
  if(error instanceof ShiftPlanUnconfirmed)return shiftPlanUnconfirmedResponse(request)
  if(error instanceof ShiftRequestUnconfirmed)return shiftRequestUnconfirmedResponse(request)
  return error instanceof EventConfigurationUnconfirmed?eventConfigurationUnconfirmedResponse(request):failure(422,"action_failed")
 }
}
