import {confirmedGodAutomationRules} from '../../../lib/god-automation-rule-observation.ts'
import {automationReadUnavailable,godAutomationRequest} from "../../../lib/god-automation-rule-update.ts"
import {errorReportStatusReceipt} from '../../../lib/error-report-status-receipt.ts'
import {confirmedErrorReportRead,ERROR_REPORT_READ_UNAVAILABLE} from '../../../lib/error-report-storage-read.ts'
import {GOD_SESSION_UNAVAILABLE,godSessionState,SIGNED_ACCESS_UNAVAILABLE,signedReadAccess} from "../../../lib/god-session-check.ts"
import {readGodRoleRules} from "../../../lib/god-role-rule-receipt.ts"
import {confirmedMakerPreviewRole} from "../../../lib/god-preview-role-receipt.ts"
import {withRequestDeadline} from "../../../lib/request-deadline.ts"
import {makerReportListLimit,readMakerReport,validExactMakerReport,validMakerReportList} from "../../../lib/god-mode-error-triage.ts"
// Original Maker/God Mode read paths extracted from Next. Every request still
// needs the original signed Supabase session, the private God session cookie
// AND upt_god_session_valid. No service-role key, GitHub token or management
// API is available in this Worker.
import {parseCookieHeader} from "@supabase/ssr"
import {z} from "zod"
import type {SupabaseClient} from "@supabase/supabase-js"

export type GodReadPath=
 "/api/god/automation-rules"|"/api/god/preview-role"|"/api/god/rules"|
 "/api/god/data"|"/api/god/error-reports"
export type ReadDb=Pick<SupabaseClient,"rpc"|"from">
const studio=(value:unknown,status=200)=>Response.json(value,{status,headers:{
 "Cache-Control":"no-store","X-Content-Type-Options":"nosniff"
}})
const failed=()=>studio({error:"De actie kon niet worden voltooid. Vernieuw de status voordat je opnieuw opslaat."},500)
const studioMessage=(text:string,status:number)=>studio({error:text},status)
const unavailable=(status:number)=>Response.json({error:"view_data_unavailable"},{status,headers:{"Cache-Control":"private, no-store"}})
const signedAccess=(db:ReadDb,name:"upt_current_is_owner"|"upt_is_approved",parent?:AbortSignal)=>
 signedReadAccess(()=>db.rpc(name),parent)
const tokenFrom=(header:string)=>parseCookieHeader(header).find(x=>x.name==="uptilldawn-god-session")?.value||""
export function godRequestCrossSite(request:Request):boolean{
 const site=request.headers.get("sec-fetch-site"),origin=request.headers.get("origin")
 return site==="cross-site"||Boolean(origin&&origin!==new URL(request.url).origin)
}
/** The original Maker studio requires a freshly validated God session on
 * EVERY GET; an authenticated ordinary owner session alone is insufficient. */
export async function makerReadResponse(db:ReadDb,request:Request,cookieHeader:string,path:GodReadPath):Promise<Response>{
 if(godRequestCrossSite(request))return studioMessage("Ongeldige oorsprong.",403)
 const token=tokenFrom(cookieHeader)
 if(!token)return studioMessage("Meld opnieuw aan bij God Mode.",401)
 try{
  const state=await godSessionState(signal=>{
   const check=db.rpc("upt_god_session_valid",{p_token:token})
   const once=check.retry?.(false)??check
   return once.abortSignal?.(signal)??once
  },request.signal)
  if(state==="unavailable")return studioMessage(GOD_SESSION_UNAVAILABLE,503)
  if(state==="expired")return studioMessage("God Mode sessie verlopen.",401)
  const url=new URL(request.url)
  if(path==="/api/god/automation-rules"){
   const owner=await signedAccess(db,"upt_current_is_owner",request.signal)
   if(owner==="unavailable")return studioMessage(SIGNED_ACCESS_UNAVAILABLE,503)
   if(owner!=="active")return studioMessage("Alleen de maker kan automatiseringen beheren.",403)
   const result=await godAutomationRequest(()=>db.from("automation_rules")
    .select("automation_key,label,description,enabled,trigger_key,action_key,delay_minutes,reminder_minutes,escalation_minutes,audience,channels,auto_action,audit_enabled,cooldown_minutes,max_retries,last_run_at,settings")
    .order("automation_key"),request.signal)
   if(!result||result.error!==null||!confirmedGodAutomationRules(result.data))return studioMessage(automationReadUnavailable,503)
   return studio({rules:result.data})
  }
  if(path==="/api/god/preview-role"){
   const owner=await signedAccess(db,"upt_current_is_owner",request.signal)
   if(owner==="unavailable")return studioMessage(SIGNED_ACCESS_UNAVAILABLE,503)
   if(owner!=="active")return studioMessage("Alleen de maker kan rolvoorbeelden openen.",403)
   const data=await confirmedMakerPreviewRole(request.signal,signal=>{
    const rpc=db.rpc("upt_current_effective_role"),once=rpc.retry?.(false)??rpc
    return once.abortSignal?.(signal)??once
   })
   if(!data)return studioMessage("De actieve voorbeeldrol is niet beschikbaar.",503)
   return studio({role:data})
  }
  if(path==="/api/god/rules"){
   const requested=url.searchParams.get("role")
   if(requested!=="staff"&&requested!=="responsible_lead"&&requested!=="admin")return studioMessage("Ongeldige rol.",400)
   const rules=await withRequestDeadline(4500,async signal=>{
    const call=db.rpc("upt_god_role_rules",{p_token:token,p_role:requested})
    const once=call.retry?.(false)??call
    const {data,error}=await (once.abortSignal?.(signal)??once)
    return error===null?readGodRoleRules(data,requested):null
   },request.signal).catch(()=>null)
   if(!rules)return studioMessage("Rolregels konden niet worden geladen.",503)
   return studio({rules})
  }
  if(path==="/api/god/error-reports"){
   if(url.searchParams.has("id")){
    const id=z.string().uuid().safeParse(url.searchParams.get("id"))
    if(!id.success||url.searchParams.getAll("id").length!==1)return studioMessage("Ongeldig foutrapport.",400)
    const data=await readMakerReport(()=>db.rpc("upt_god_open_error_report",{p_token:token,p_report:id.data}),request.signal)
    if(!validExactMakerReport(data,id.data))return studioMessage("Foutrapport is tijdelijk niet controleerbaar.",503)
    return studio({report:data})
   }
   const limit=makerReportListLimit(url.searchParams.get("limit"))
   const data=await readMakerReport(()=>db.rpc("upt_god_error_reports",{p_token:token,p_limit:limit}),request.signal)
   if(!validMakerReportList(data,limit))return studioMessage("Foutrapporten zijn tijdelijk niet controleerbaar.",503)
   return studio({reports:data})
  }
  if(path==="/api/god/data"){
   const table=url.searchParams.get("table")
   const offset=Number(url.searchParams.get("offset")||0)
   if(table&&(!Number.isInteger(offset)||offset<0||offset>100000))
    return studioMessage("Ongeldige gegevens.",400)
   const result=await withRequestDeadline(4500,signal=>{
    const query=table
     ?db.rpc("upt_god_data_rows",{p_token:token,p_table:table,p_offset:offset})
     :db.rpc("upt_god_data_catalog",{p_token:token})
    const once=query.retry?.(false)??query
    return once.abortSignal?.(signal)??once
   },request.signal).catch(()=>null)
   if(result?.error!==null||!Array.isArray(result.data))
    return studioMessage("Gegevens konden niet worden geladen.",503)
   return studio({data:result.data})
  }
  return failed()
 }catch{return failed()}
}
/** Legacy view-data God RPC whitelist; original owner and no-cookie behavior
 * are intentionally different from the authenticated Maker studio GETs. */
export async function godSourceReadResponse(db:ReadDb,cookieHeader:string,args:unknown[],signal?:AbortSignal):Promise<Response>{
 try{
  const owner=await signedAccess(db,"upt_current_is_owner",signal)
  if(owner==="unavailable")return unavailable(503)
  if(owner!=="active")return unavailable(403)
  const fn=args[0]
  if(fn!=="upt_god_session_valid"&&fn!=="upt_god_upload_security_audit")return unavailable(400)
  const token=tokenFrom(cookieHeader)
  if(!token)return Response.json({value:{data:fn==="upt_god_session_valid"?false:[],error:null}},{headers:{"Cache-Control":"private, no-store"}})
  const result=await withRequestDeadline(3400,readSignal=>{
   const call=fn==="upt_god_session_valid"
    ?db.rpc("upt_god_session_valid",{p_token:token})
    :db.rpc("upt_god_upload_security_audit",{p_token:token,p_limit:200})
   const once=call.retry?.(false)??call
   return once.abortSignal?.(readSignal)??once
  },signal)
  if(result?.error||(fn==="upt_god_session_valid"?typeof result?.data!=="boolean":!Array.isArray(result?.data)))
   return unavailable(503)
  return Response.json({value:{data:result.data,error:null}},{headers:{"Cache-Control":"private, no-store"}})
 }catch{return unavailable(503)}
}
/** Original user_error_reports RLS single-item lookup, with an independent
 * 'upt_is_approved' gate even for authenticated owners. */
export async function userErrorReportReadResponse(db:ReadDb,request:Request):Promise<Response>{
 if(godRequestCrossSite(request))return Response.json({error:"Ongeldige oorsprong."},{status:403})
 try{
  const approved=await signedAccess(db,"upt_is_approved",request.signal)
  if(approved==="unavailable")return studioMessage(SIGNED_ACCESS_UNAVAILABLE,503)
  if(approved!=="active")return studioMessage("Aanmelden vereist.",401)
  const [id,...otherSelections]=new URL(request.url).searchParams.getAll("id")
  if(!id||otherSelections.length||!z.string().uuid().safeParse(id).success)
   return Response.json({error:"Ongeldig foutrapport."},{status:400})
  const lookup=await confirmedErrorReportRead(signal=>{
   const query=db.from("user_error_reports")
    .select("id,status,ai_category,ai_severity,ai_summary,ai_user_message,auto_action,maker_action_required,updated_at,resolved_at")
    .eq("id",id)
   const once=query.retry?.(false)??query
   return (once.abortSignal?.(signal)??once).maybeSingle()
  },request.signal)
  if(!lookup)return studioMessage(ERROR_REPORT_READ_UNAVAILABLE,503)
  const {data}=lookup
  if(data===null)return studioMessage("Foutrapport niet gevonden.",404)
  if(!errorReportStatusReceipt(data,id.toLowerCase()))return studioMessage(ERROR_REPORT_READ_UNAVAILABLE,503)
  return Response.json({report:data},{headers:{"Cache-Control":"no-store"}})
 }catch{return studioMessage(ERROR_REPORT_READ_UNAVAILABLE,503)}
}
