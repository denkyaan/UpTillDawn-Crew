// Shared bounded, signed, source-exact action transport. Public writes are
// ALWAYS blocked by worker.ts unless a QA-only private fixture opts in.
import {boundedMigrationForm} from "../../../lib/migration/bounded-form.ts"
import {workplaceCapacityError} from "../../../lib/workplace-capacity.ts"
import {decode,encode} from "../../../lib/migration/wire.ts"
import {platformRpcOnce,type NativeAdminActionDb} from "./native-admin-actions.ts"
import {withRequestDeadline} from "../../../lib/request-deadline.ts"

export type AuthContext={
 id:string;role:string;approved:boolean;account_blocked:boolean;
 is_owner:boolean;effective_role:string|null
}
export type MegaDb=NativeAdminActionDb & {
 from:(name:string)=>any
 storage:{from:(name:string)=>any}
}
export const failure=(status:number,code:string)=>Response.json({
 error:"De actie kon niet worden uitgevoerd. Probeer opnieuw.",code
},{status,headers:{"Cache-Control":"private, no-store"}})
export function capacityActionFailure(error:{code?:unknown;message?:unknown}|null|undefined){
 const notice=workplaceCapacityError(error)
 return notice?Response.json({error:notice,code:"workplace_capacity_exceeded"},
  {status:422,headers:{"Cache-Control":"private, no-store"}}):null
}
export const done=(result:unknown=undefined,refresh=true)=>Response.json({
 value:encode(result,new FormData()),refresh
},{headers:{"Cache-Control":"private, no-store"}})
export const redirect=(to:string)=>Response.json({redirect:to},{
 headers:{"Cache-Control":"private, no-store"}
})
export const uuid=(id:unknown):string=>{
 const value=String(id||"")
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))
  throw Error("Invalid UUID")
 return value
}
export const option=(fd:FormData,key:string,max:number)=>
 String(fd.get(key)||"").trim().slice(0,max)||undefined
type VerifiedActionAccess=(db:MegaDb,actor:AuthContext,signal:AbortSignal,fd:FormData)=>Promise<boolean>
export async function parseMegaRequest(
 req:Request,db:NativeAdminActionDb,id:string,
 formIndex:0|1|-1|-2=0,maxBytes=64*1024,signal?:AbortSignal,verifyAccess?:VerifiedActionAccess
):Promise<{ok:true;fd:FormData;actor:AuthContext;db:MegaDb}|{ok:false;response:Response}>{
 const url=new URL(req.url),site=req.headers.get("sec-fetch-site")
 if(req.headers.get("origin")!==url.origin||(site&&site!=="same-origin"))
  return {ok:false,response:failure(403,"migration_disabled")}
 if(!(req.headers.get("content-type")||"").startsWith("multipart/form-data;"))
  return {ok:false,response:failure(415,"invalid_content_type")}
 let body:FormData
 try{body=await boundedMigrationForm(req,maxBytes)}
 catch{return {ok:false,response:failure(413,"invalid_form")}}
 if(body.get("_id")!==id)return {ok:false,response:failure(404,"unknown_action")}
 const raw=body.get("_args")
 if(typeof raw!=="string"||raw.length>1024*1024)
  return {ok:false,response:failure(413,"invalid_arguments")}
 let args:unknown
 try{args=decode(JSON.parse(raw),body)}
 catch{return {ok:false,response:failure(400,"invalid_arguments")}}
 if(!Array.isArray(args))return {ok:false,response:failure(400,"invalid_arguments")}
 const form=Array.isArray(args)&&args.length===1&&args[0] instanceof FormData?args[0]:null
 // React passes an empty form even if the original server action has no args.
 // Only inbox actions opt into the strictly parsed form payload (-2).
 const valid=formIndex===-2?(args.length===0||form!==null):
  formIndex===-1?(args.length===0||(form!==null&&!Array.from(form.keys()).length)):
  args.length===formIndex+1&&args[formIndex] instanceof FormData
 if(!valid)return {ok:false,response:failure(400,"invalid_arguments")}
 const verify=async(accessSignal:AbortSignal|undefined)=>{
  accessSignal?.throwIfAborted()
  const {data:{user},error}=await db.auth.getUser()
  accessSignal?.throwIfAborted()
  if(error||!user)return {ok:false,response:failure(401,"authentication_required")} as const
  const {data:records,error:contextError}=await (accessSignal
   ?platformRpcOnce(db,"upt_current_session_context",verifyAccess?{}:undefined,accessSignal):db.rpc("upt_current_session_context"))
  accessSignal?.throwIfAborted()
  if(verifyAccess&&(contextError||!Array.isArray(records)||records.length>1))
   return {ok:false,response:failure(503,"action_unavailable")} as const
  const actor=Array.isArray(records)?records[0] as AuthContext|null:null
  if(verifyAccess&&actor&&(typeof actor.approved!=="boolean"||
   typeof actor.account_blocked!=="boolean"||typeof actor.is_owner!=="boolean"||typeof actor.role!=="string"))
   return {ok:false,response:failure(503,"action_unavailable")} as const
  if(contextError||!actor||actor.id!==user.id||
   (!actor.approved&&!actor.is_owner)||(actor.account_blocked&&!actor.is_owner))
   return {ok:false,response:failure(422,"action_failed")} as const
  const fd=formIndex>=0?args[formIndex] as FormData:form??new FormData()
  if(verifyAccess&&accessSignal&&!await verifyAccess(db as MegaDb,actor,accessSignal,fd))
   return {ok:false,response:failure(422,"action_failed")} as const
  accessSignal?.throwIfAborted()
  return {ok:true,fd,actor,db:db as MegaDb} as const
 }
 try{
  return verifyAccess?await withRequestDeadline(6500,verify,signal):await verify(signal)
 }catch{return {ok:false,response:verifyAccess?failure(503,"action_unavailable"):failure(422,"action_failed")}}
}
/** Bound an ordinary signed form preflight without changing its role rules. */
export function parseBoundedMegaRequest(
 req:Request,db:NativeAdminActionDb,id:string,formIndex:0|1|-1|-2=0,maxBytes?:number,
){
 return withRequestDeadline(6500,signal=>parseMegaRequest(req,db,id,formIndex,maxBytes,signal),req.signal)
  .catch(()=>({ok:false,response:failure(503,"action_unavailable")} as const))
}
export const hasAdminRole=(a:AuthContext)=>
 (a.role==="admin"||a.is_owner)&&(a.approved||a.is_owner)&&(!a.account_blocked||a.is_owner)
export const approvedAdmin=async(db:MegaDb,a:AuthContext)=>{
 if(!hasAdminRole(a))return false
 const {data:allowed,error}=await db.rpc("upt_is_admin",{uid:a.id})
 return !error&&allowed===true
}
