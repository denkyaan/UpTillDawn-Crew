// Original Maker studio role-preview and feature-rule changes without Next.
// Requires signed and active SSR identity, original private God session token,
// upt_god_session_valid, upt_current_is_owner, and QA write gate in worker.ts.
import {z} from "zod"
import {parseCookieHeader} from "@supabase/ssr"
import type {SupabaseClient} from "@supabase/supabase-js"
import {godRequestJsonFailure,readGodRequestJson} from "../../../lib/god-request-json.ts"
import {GOD_ROLE_SAVE_UNCONFIRMED,findConfirmedGodRoleRules,normalizeGodRoleRules} from "../../../lib/god-role-rule-receipt.ts"
import {confirmedMakerPreviewRole,GOD_PREVIEW_UNCONFIRMED,makerPreviewRoles} from "../../../lib/god-preview-role-receipt.ts"
import {GOD_SESSION_UNAVAILABLE,SIGNED_ACCESS_UNAVAILABLE,godSessionState,signedReadAccess} from "../../../lib/god-session-check.ts"
import {withRequestDeadline} from "../../../lib/request-deadline.ts"
import type {RoleUiRule} from "../../../lib/role-ui.ts"
import {godRequestCrossSite} from "./native-maker-reads.ts"
const role=z.enum(makerPreviewRoles)
const condition=z.enum(["always","assigned_event","assigned_workplace_role","event_active","shift_active","never"])
const rule=z.object({
 role,feature_key:z.string().min(1).max(100),
 label:z.string().max(80),group_key:z.string().max(100),
 visible:z.boolean(),enabled:z.boolean(),
 condition_key:condition,sort_order:z.number().int(),
 settings:z.custom<RoleUiRule["settings"]>().optional()
})
const studio=(data:unknown,status=200)=>Response.json(data,{status,headers:{
 "Cache-Control":"no-store","X-Content-Type-Options":"nosniff"
}})
const denied=()=>studio({error:"Meld opnieuw aan bij God Mode."},401)
async function makerToken(db:SupabaseClient,request:Request,cookies:string){
 if(godRequestCrossSite(request))return {error:studio({error:"Ongeldige oorsprong."},403)}
 const token=parseCookieHeader(cookies).find(c=>c.name==="uptilldawn-god-session")?.value||""
 if(!token)return {error:denied()}
 const [session,owner]=await Promise.all([
  godSessionState(signal=>{
   const check=db.rpc("upt_god_session_valid",{p_token:token})
   const once=check.retry?.(false)??check
   return once.abortSignal?.(signal)??once
  },request.signal),
  signedReadAccess(()=>db.rpc("upt_current_is_owner"),request.signal)
 ])
 if(session==="unavailable")return {error:studio({error:GOD_SESSION_UNAVAILABLE},503)}
 if(session==="expired")return {error:denied()}
 if(owner==="unavailable")return {error:studio({error:SIGNED_ACCESS_UNAVAILABLE},503)}
 if(owner!=="active")
  return {error:studio({error:"Alleen de maker kan rolvoorbeelden openen."},403)}
 return {token}
}
export async function nativeGodPreviewRolePost(
 db:SupabaseClient,request:Request,cookies:string
):Promise<Response>{
 const auth=await makerToken(db,request,cookies)
 if("error" in auth)return auth.error!
 let body:unknown
 try{body=await readGodRequestJson(request,8192)}
 catch(error){
  const failure=godRequestJsonFailure(error)
  return studio({error:failure.status===400?"Ongeldige voorbeeldrol.":failure.copy},failure.status)
 }
 const parsed=z.object({role}).safeParse(body)
 if(!parsed.success)return studio({error:"Ongeldige voorbeeldrol."},400)
 const wanted=parsed.data.role
 const stored=await confirmedMakerPreviewRole(request.signal,signal=>{
  const rpc=db.rpc("upt_set_admin_role_mode",{p_role:wanted}),once=rpc.retry?.(false)??rpc
  return once.abortSignal?.(signal)??once
 })
 if(stored!==wanted)return studio({error:GOD_PREVIEW_UNCONFIRMED},503)
 return studio({ok:true,role:parsed.data.role})
}
export async function nativeGodRulesPost(
 db:SupabaseClient,request:Request,cookies:string
):Promise<Response>{
 const auth=await makerToken(db,request,cookies)
 if("error" in auth)return auth.error!
 let body:unknown
 try{body=await readGodRequestJson(request,96_000)}
 catch(error){
  const failure=godRequestJsonFailure(error)
  return studio({error:failure.status===400?"Ongeldige editorgegevens.":failure.copy},failure.status)
 }
 const parsed=z.object({role,rules:z.array(rule).max(60)}).safeParse(body)
 const normalized=parsed.success?normalizeGodRoleRules(parsed.data.rules,parsed.data.role):null
 if(!parsed.success||!normalized)return studio({error:"Ongeldige editorgegevens."},400)
 if(!normalized.length)return studio({ok:true,rules:[]})
 const wanted=parsed.data.role
 const confirmed=await withRequestDeadline(8500,async signal=>{
  const write=db.rpc("upt_god_save_role_rules",{p_token:auth.token!,p_role:wanted,p_rules:normalized})
  const withoutRetry=write.retry?.(false)??write
  const result=await (withoutRetry.abortSignal?.(signal)??withoutRetry)
  if(result.data!==null||result.error!==null||signal.aborted)return null
  const read=db.rpc("upt_god_role_rules",{p_token:auth.token!,p_role:wanted})
  const singleRead=read.retry?.(false)??read
  const current=await (singleRead.abortSignal?.(signal)??singleRead)
  return current.error?null:findConfirmedGodRoleRules(current.data,wanted,normalized)
 },request.signal).catch(()=>null)
 if(!confirmed)return studio({error:GOD_ROLE_SAVE_UNCONFIRMED},503)
 return studio({ok:true,rules:confirmed})
}
