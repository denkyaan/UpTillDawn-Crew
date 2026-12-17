import {SIGNED_ACCESS_UNAVAILABLE,signedReadAccess} from '../../../lib/god-session-check.ts'
import {boundedErrorReportBody,confirmedErrorReportWrite,startErrorReportAnalysis} from '../../../lib/error-report-ingest-receipt.ts'
import {errorReportPath} from '../../../lib/error-ai-diagnostic-context.ts'
// Native source-equivalent client error ingestion with AI diagnosis.
// Caller MUST check signed sourceReadSession and QA mutation gate BEFORE RPC.
// Original calibrated AI never claims automatic repair or resolves reports.
import {z} from "zod"
import type {SupabaseClient} from "@supabase/supabase-js"
import {processErrorReport,type ErrorAiBinding} from "./native-error-ai.ts"
import {rejectCrossSite} from "./native-push-translation.ts"

const reportSchema=z.object({
 route:z.string().trim().min(1).max(500),
 errorName:z.string().trim().max(200).optional().default(""),
 errorMessage:z.string().trim().min(1).max(4000),
 stackTrace:z.string().max(12000).optional().default(""),
 source:z.enum(["boundary","runtime","promise","manual","api"]).default("manual"),
 clientContext:z.record(z.string(),z.unknown()).optional().default({})
}).strict()

export async function nativeUserErrorReportPost(
 db:SupabaseClient,request:Request,ai:ErrorAiBinding|undefined,
 waitUntil?:((promise:Promise<unknown>)=>void)
):Promise<Response>{
 if(rejectCrossSite(request))
  return Response.json({error:"Ongeldige oorsprong."},{status:403})
 const approval=await signedReadAccess(()=>db.rpc("upt_is_approved"),request.signal)
 const accessFailure=(error:string,status:number)=>Response.json({error},{status,headers:{"Cache-Control":"no-store"}})
 if(approval==="unavailable")return accessFailure(SIGNED_ACCESS_UNAVAILABLE,503)
 if(approval!=="active")return accessFailure("Aanmelden vereist.",401)
 const body=await boundedErrorReportBody(request)
 if('failure' in body)return body.failure
 const parsed=reportSchema.safeParse(body.payload)
 if(!parsed.success)return Response.json({error:"Ongeldig foutrapport."},{status:400})
 const input=parsed.data
 const saved=await confirmedErrorReportWrite(()=>db.rpc("upt_report_client_error",{
  p_route:errorReportPath(input.route),p_error_name:input.errorName,
  p_error_message:input.errorMessage,
  p_stack_trace:input.stackTrace||undefined,
  p_source:input.source,p_client_context:input.clientContext
 }),request.signal)
 if('failure' in saved)return saved.failure
 const {id,deduplicated}=saved
 startErrorReportAnalysis(()=>processErrorReport(db,id,ai),waitUntil)
 return Response.json({
  ok:true,id,deduplicated,
  message:"Fout gemeld. Je kunt de opvolging hier bekijken."
 },{status:202,headers:{"Cache-Control":"no-store"}})
}
