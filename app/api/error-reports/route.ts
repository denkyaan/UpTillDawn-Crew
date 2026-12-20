import {SIGNED_ACCESS_UNAVAILABLE,signedReadAccess} from '@/lib/god-session-check'
import {boundedErrorReportBody,confirmedErrorReportWrite,startErrorReportAnalysis} from '../../../lib/error-report-ingest-receipt.ts'
import {errorReportStatusReceipt} from '../../../lib/error-report-status-receipt.ts'
import {confirmedErrorReportRead,ERROR_REPORT_READ_UNAVAILABLE} from '../../../lib/error-report-storage-read.ts'
import {errorReportPath} from '@/lib/error-ai-diagnostic-context'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import { z } from 'zod'
import { createConfirmedRequestClient } from '@/lib/supabase/crew-server'
import { qrSignedSession } from '@/lib/qr-entry-read'
import { withRequestDeadline } from '@/lib/request-deadline'
import { processErrorReport, type ErrorAiBinding } from '@/lib/error-report-ai'
import type { Json } from '@/types/crew-database'

export const runtime='nodejs'
export const dynamic='force-dynamic'

const reportSchema=z.object({
  route:z.string().trim().min(1).max(500),
  errorName:z.string().trim().max(200).optional().default(''),
  errorMessage:z.string().trim().min(1).max(4000),
  stackTrace:z.string().max(12000).optional().default(''),
  source:z.enum(['boundary','runtime','promise','manual','api']).default('manual'),
  clientContext:z.record(z.string(),z.unknown()).optional().default({}),
}).strict()

function crossSite(request:Request){
  const site=request.headers.get('sec-fetch-site')
  const origin=request.headers.get('origin')
  return site==='cross-site'||Boolean(origin&&origin!==new URL(request.url).origin)
}

function signedAccount(parent:AbortSignal){
  return withRequestDeadline(4500,async signal=>{
    const {supabase:s,confirm}=await createConfirmedRequestClient(signal)
    const account=qrSignedSession(await s.auth.getUser())
    signal.throwIfAborted()
    if(account.status==='ready')confirm()
    return {s,status:account.status}
  },parent).catch(()=>null)
}

const privateStatus=(error:string,status:number)=>Response.json({error},{status,headers:{'Cache-Control':'no-store'}})

export async function GET(request:Request){
  if(crossSite(request))return Response.json({error:'Ongeldige oorsprong.'},{status:403})
  const session=await signedAccount(request.signal)
  if(!session||session.status==='unavailable')return privateStatus(SIGNED_ACCESS_UNAVAILABLE,503)
  if(session.status!=='ready')return privateStatus('Aanmelden vereist.',401)
  const {s}=session
  const approved=await signedReadAccess(()=>s.rpc('upt_is_approved'),request.signal)
  if(approved==='unavailable')return privateStatus(SIGNED_ACCESS_UNAVAILABLE,503)
  if(approved!=='active')return privateStatus('Aanmelden vereist.',401)
  const selectedIds=new URL(request.url).searchParams.getAll('id')
  const [id]=selectedIds
  if(selectedIds.length!==1||id==='00000000-0000-0000-0000-000000000000'||!z.string().uuid().safeParse(id).success){
    return privateStatus('Ongeldig foutrapport.',400)
  }

  const lookup=await confirmedErrorReportRead(signal=>{
    const query=s.from('user_error_reports')
      .select('id,status,ai_category,ai_severity,ai_summary,ai_user_message,auto_action,maker_action_required,updated_at,resolved_at')
      .eq('id',id)
    const once=query.retry?.(false)??query
    return (once.abortSignal?.(signal)??once).maybeSingle()
  },request.signal)
  if(!lookup)return privateStatus(ERROR_REPORT_READ_UNAVAILABLE,503)
  const {data}=lookup
  if(data===null)return privateStatus('Foutrapport niet gevonden.',404)
  if(!errorReportStatusReceipt(data,id.toLowerCase()))return privateStatus(ERROR_REPORT_READ_UNAVAILABLE,503)
  return Response.json({report:data},{headers:{'Cache-Control':'no-store'}})
}

export async function POST(request:Request){
  if(crossSite(request))return Response.json({error:'Ongeldige oorsprong.'},{status:403})
  const session=await signedAccount(request.signal)
  if(!session||session.status==='unavailable')return privateStatus(SIGNED_ACCESS_UNAVAILABLE,503)
  if(session.status!=='ready')return privateStatus('Aanmelden vereist.',401)
  const {s}=session
  const approval=await signedReadAccess(()=>s.rpc('upt_is_approved'),request.signal)
  if(approval==='unavailable')return privateStatus(SIGNED_ACCESS_UNAVAILABLE,503)
  if(approval!=='active')return privateStatus('Aanmelden vereist.',401)

  const body=await boundedErrorReportBody(request)
  if('failure' in body)return body.failure
  const parsed=reportSchema.safeParse(body.payload)
  if(!parsed.success)return Response.json({error:'Ongeldig foutrapport.'},{status:400})

  const input=parsed.data
  const saved=await confirmedErrorReportWrite(()=>s.rpc('upt_report_client_error',{
    p_route:errorReportPath(input.route),
    p_error_name:input.errorName,
    p_error_message:input.errorMessage,
    p_stack_trace:input.stackTrace||undefined,
    p_source:input.source,
    p_client_context:input.clientContext as Json,
  }),request.signal)
  if('failure' in saved)return saved.failure
  const {id,deduplicated}=saved

  let ai:ErrorAiBinding|undefined
  let waitUntil:((promise:Promise<unknown>)=>void)|undefined
  try{
    const cf=getCloudflareContext() as unknown as {
      env?:{AI?:ErrorAiBinding}
      ctx?:{waitUntil?:(promise:Promise<unknown>)=>void}
    }
    ai=cf.env?.AI
    waitUntil=cf.ctx?.waitUntil?.bind(cf.ctx)
  }catch{
    // Local/non-Workers execution still processes the report, only without a binding.
  }

  startErrorReportAnalysis(()=>processErrorReport(s,id,ai),waitUntil)

  return Response.json({
    ok:true,
    id,
    deduplicated,
    message:'Fout gemeld. Je kunt de opvolging hier bekijken.',
  },{status:202,headers:{'Cache-Control':'no-store'}})
}
