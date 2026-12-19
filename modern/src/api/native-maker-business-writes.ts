import {confirmedGodDataMutation} from "../../../lib/god-data-mutation-receipt.ts"
import {withRequestDeadline} from "../../../lib/request-deadline.ts"
import {confirmGodGithubConnectionWrite,GOD_GITHUB_CONNECTION_UNCONFIRMED} from "../../../lib/god-github-connection-receipt.ts"
import {GOD_SESSION_UNAVAILABLE,SIGNED_ACCESS_UNAVAILABLE,signedReadAccess} from "../../../lib/god-session-check.ts"
import {automationReadUnavailable,automationSaveUnconfirmed,godAutomationRequest,godAutomationRuleArgs,godAutomationRuleFields,parseGodAutomationRuleUpdate,observedGodAutomationSave} from "../../../lib/god-automation-rule-update.ts"
import {confirmMakerWorking,confirmMakerClosure,readMakerReport,validExactMakerReport} from "../../../lib/god-mode-error-triage.ts"
import {GodGitHubError,githubRetryHeaders} from "../../../lib/god-github-read.ts"
import {ManagedGodGitHubError} from "../../../lib/god-github-installation.ts"
import {godEvidenceReadCredential,type ManagedGodGitHubBindings} from "../../../lib/god-managed-github-read.ts"
// Original Maker Studio mutations, separated from the old Next runtime.
// The Hono router enforces UPT_MIGRATION_ALLOW_WRITES before invoking this
// module. Every invocation revalidates the signed user's separate, short-lived
// Maker session; database SECDEF RPCs retain their own Maker authorization.
import type {SupabaseClient} from "@supabase/supabase-js"
import {parseCookieHeader} from "@supabase/ssr"
import {z} from "zod"
import {godRequestJsonFailure,readGodRequestJson} from "../../../lib/god-request-json.ts"
import {evaluateReleaseEvidence,IncidentReleaseReadError,readIncidentDeploymentEvidence,verifiedIncidentNote,type ErrorReportEvidence}
 from "../../../lib/god-mode-resolution-evidence.ts"
import {makerGithubRead,makerPublicRepositoryReader} from "./native-maker-studio-reads.ts"
import {godRequestCrossSite} from "./native-maker-reads.ts"

type BusinessEnv=ManagedGodGitHubBindings&{SUPABASE_URL:string}
export type MakerBusinessMethod="automation"|"data"|"report"|"connect"|"disconnect"
const QA_URL="https://npbjrtiolqperdgljnhi.supabase.co"
const REPOSITORY="denkyaan/UpTillDawn-Crew"
const reply=(payload:unknown,status=200,headers:Record<string,string>={})=>Response.json(payload,{status,headers:{
 "Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...headers
}})
const generic="De actie kon niet worden voltooid. Vernieuw de status voordat je opnieuw opslaat."
class SourceError extends Error{
 status:number
 constructor(message:string,status=400){super(message);this.status=status}
}
async function authorized(db:SupabaseClient,request:Request,cookies:string,environment:string){
 if(environment!==QA_URL)throw new SourceError("Onbekende Maker-omgeving.",503)
 if(godRequestCrossSite(request))throw new SourceError("Ongeldige oorsprong.",403)
 const token=parseCookieHeader(cookies).find(c=>c.name==="uptilldawn-god-session")?.value
 if(!token)throw new SourceError("Meld opnieuw aan bij God Mode.",401)
 const state=await signedReadAccess(()=>db.rpc("upt_god_session_valid",{p_token:token}),request.signal)
 if(state==="unavailable")throw new SourceError(GOD_SESSION_UNAVAILABLE,503)
 if(state==="expired")throw new SourceError("God Mode sessie verlopen.",401)
 return token
}
async function makerBody(request:Request,max=32_768){
 try{return await readGodRequestJson(request,max)}
 catch(error){const failure=godRequestJsonFailure(error);throw new SourceError(failure.copy,failure.status)}
}
async function automation(db:SupabaseClient,request:Request){
 const owner=await signedReadAccess(()=>db.rpc("upt_current_is_owner"),request.signal)
 if(owner==="unavailable")throw new SourceError(SIGNED_ACCESS_UNAVAILABLE,503)
 if(owner!=="active")
  throw new SourceError("Alleen de maker kan automatiseringen beheren.",403)
 const body=parseGodAutomationRuleUpdate(await makerBody(request))
 if(!body)throw new SourceError("Ongeldige automatiseringsinstelling.",400)
 const signal=AbortSignal.any([request.signal,AbortSignal.timeout(7_500)])
 const readRule=()=>godAutomationRequest(()=>db.from("automation_rules")
  .select(godAutomationRuleFields)
  .eq("automation_key",body.automation_key).single(),signal)
 const current=await readRule()
 const args=!current||current.error?null:godAutomationRuleArgs(body,current.data)
 if(!args)throw new SourceError(automationReadUnavailable,503)
 const saved=await godAutomationRequest(()=>db.rpc("upt_save_automation_rule",args),signal)
 if(!saved)throw new SourceError(automationSaveUnconfirmed,503)
 if(saved.error)throw new SourceError(generic,500)
 const observed=await readRule()
 if(!observed||observed.error||!observedGodAutomationSave(args,observed.data))
  throw new SourceError(automationSaveUnconfirmed,503)
 return reply({ok:true})
}
const dataSchema=z.object({
 table:z.string().min(1).max(100),
 operation:z.enum(["insert","update","delete"]),
 key:z.record(z.string(),z.unknown()),
 before:z.record(z.string(),z.unknown()).nullable(),
 values:z.record(z.string(),z.unknown())
}).strict()
async function dataMutation(db:SupabaseClient,token:string,request:Request){
 let body:z.infer<typeof dataSchema>
 try{body=dataSchema.parse(await makerBody(request,2_000_000))}
 catch(error){if(error instanceof SourceError)throw error;throw new SourceError("Ongeldige gegevens.",400)}
 const confirmation=await confirmedGodDataMutation(body.operation,signal=>db.rpc("upt_god_data_mutate",{
  p_token:token,p_table:body.table,p_operation:body.operation,
  p_key:body.key,p_before:body.before,p_values:body.values
 }).retry(false).abortSignal(signal),request.signal)
 return reply(confirmation.body,confirmation.status)
}
const uuid=z.string().uuid()
const sha=z.string().regex(/^[a-f0-9]{40}$/i)
const reportSchema=z.discriminatedUnion("action",[
 z.object({action:z.literal("mark_working"),reportId:uuid}).strict(),
 z.object({action:z.literal("resolve"),reportId:uuid,
  note:z.string().trim().min(30).max(4000),sha}).strict()
])
async function errorReport(db:SupabaseClient,token:string,request:Request,env:BusinessEnv){
 let input:z.infer<typeof reportSchema>
 try{input=reportSchema.parse(await makerBody(request,10_240))}
 catch(error){if(error instanceof SourceError)throw error;throw new SourceError("Ongeldige aanvraag.",400)}
 if(input.action==="mark_working"){
  const scope={p_token:token,p_report:input.reportId}
  const receipt=await confirmMakerWorking(input.reportId,request.signal,
   ()=>db.rpc("upt_god_error_report_mark_working",scope),()=>db.rpc("upt_god_open_error_report",scope))
  if(receipt===503)throw new SourceError("De status van het foutrapport is niet bevestigd. Vernieuw de lijst.",503)
  if(receipt===409)throw new SourceError("Het foutrapport staat niet in behandeling. Vernieuw de lijst.",409)
  return reply({ok:true})
 }
 // Main candidate is permanently pinned to Main QA Auth. It can inspect but
 // cannot write to a different environment's God Mode or close production bugs.
 const data=await readMakerReport(()=>db.rpc("upt_god_open_error_report",{p_token:token,p_report:input.reportId}),request.signal)
 if(!validExactMakerReport(data,input.reportId))throw new SourceError("Foutrapporten zijn tijdelijk niet controleerbaar.",503)
 if(data===null)throw new SourceError("Foutrapport niet meer gevonden. Vernieuw de lijst.",409)
 const report=data as ErrorReportEvidence
 const resolved=await godEvidenceReadCredential(async()=>{
  const secret=await readMakerReport(()=>db.rpc("upt_god_repository_secret",{p_token:token}),request.signal)
  if(secret!==null&&typeof secret!=="string")throw new IncidentReleaseReadError()
  return typeof secret==="string"&&secret?secret:undefined
 },env,env.SUPABASE_URL)
 let reader:ReturnType<typeof makerPublicRepositoryReader>|undefined
 const release=await readIncidentDeploymentEvidence("main",(path,signal)=>{
  reader??=makerPublicRepositoryReader(resolved.credential,!resolved.managed,null,signal)
  return reader.read(path)
 },request.signal)
 const evidence=evaluateReleaseEvidence({
  environment:"main",sha:input.sha,report,...release
 })
 if(!evidence.ok)throw new SourceError(evidence.reason,409)
 const closure=await confirmMakerClosure(request.signal,()=>db.rpc("upt_god_error_report_resolve_verified",{
  p_token:token,p_report:input.reportId,p_note:verifiedIncidentNote(input.note,evidence),
  p_expected_last_reported_at:report.last_reported_at,p_expected_reported_count:report.reported_count,
 }))
 if(closure!==200)return reply({error:"Het foutrapport is intussen gewijzigd of de afsluiting is niet bevestigd. Vernieuw de status.",code:closure===409?"maker_report_changed":"maker_report_unconfirmed"},closure)
 return reply({ok:true,reportId:input.reportId,evidence:{sha:evidence.sha,runId:evidence.runId,environment:"main"}})
}
async function connection(db:SupabaseClient,token:string,request:Request,disconnect:boolean){
 const unconfirmed=()=>reply({
  error:"De GitHub-wijziging is niet bevestigd. Vernieuw eerst de status.",
  code:GOD_GITHUB_CONNECTION_UNCONFIRMED,
 },503)
 if(disconnect){
  const removed=await confirmGodGithubConnectionWrite(request.signal,signal=>db
   .rpc("upt_god_repository_disconnect",{p_token:token}).retry(false).abortSignal(signal))
  if(!removed)return unconfirmed()
  return reply({ok:true})
 }
 let credential:string
 try{credential=z.object({credential:z.string().trim().min(20).max(500)}).strict()
  .parse(await makerBody(request,2048)).credential}
 catch(error){if(error instanceof SourceError)throw error;throw new SourceError("Vul een geldige GitHub-sleutel in.",400)}
 const repo=await withRequestDeadline(18_000,signal=>makerGithubRead("",credential,signal),request.signal) as
  {full_name?:unknown;permissions?:{push?:unknown}}
 if(repo?.full_name!==REPOSITORY||repo.permissions?.push!==true)
  throw new SourceError("Deze sleutel heeft geen schrijftoegang tot UpTillDawn-Crew.",403)
 const saved=await confirmGodGithubConnectionWrite(request.signal,signal=>db
  .rpc("upt_god_repository_connect",{p_token:token,p_secret:credential}).retry(false).abortSignal(signal))
 if(!saved)return unconfirmed()
 return reply({ok:true})
}
export async function nativeMakerBusinessResponse(
 db:SupabaseClient,request:Request,cookies:string,env:BusinessEnv,method:MakerBusinessMethod
):Promise<Response>{
 try{
  const token=await authorized(db,request,cookies,env.SUPABASE_URL)
  if(method==="automation")return await automation(db,request)
  if(method==="data")return await dataMutation(db,token,request)
  if(method==="report")return await errorReport(db,token,request,env)
  return await connection(db,token,request,method==="disconnect")
 }catch(error){
  if(error instanceof IncidentReleaseReadError||error instanceof ManagedGodGitHubError)return reply({error:error.message},503)
  if(error instanceof SourceError||error instanceof GodGitHubError)return reply({error:error.message},error.status,githubRetryHeaders(error))
  // Never expose unknown provider response bodies or credentials.
  return reply({error:generic},500)
 }
}
