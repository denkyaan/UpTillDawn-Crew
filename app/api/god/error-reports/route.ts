import { z } from 'zod'
import { authorizeStudio, StudioError, studioBody, studioFailure, studioManagedGitHubEnv, studioPublicRepositoryReader, studioResponse } from '@/lib/god-studio-server'
import {godEvidenceReadCredential} from '@/lib/god-managed-github-read'
import {currentGodEnvironment} from '@/lib/god-mode-environments'
import {evaluateReleaseEvidence,IncidentReleaseReadError,readIncidentDeploymentEvidence,verifiedIncidentNote,type ErrorReportEvidence} from '@/lib/god-mode-resolution-evidence'

const postSchema=z.discriminatedUnion('action',[
  z.object({action:z.literal('mark_working'),reportId:z.string().uuid()}).strict(),
  z.object({action:z.literal('resolve'),reportId:z.string().uuid(),note:z.string().trim().min(30).max(4000),sha:z.string().regex(/^[a-f0-9]{40}$/i)}).strict(),
])

export async function GET(request:Request){
  try{
    const context=await authorizeStudio(request)
    const limitRaw=new URL(request.url).searchParams.get('limit')
    const limit=Math.min(100,Math.max(1,Number(limitRaw||50)||50))
    const {data,error}=await context.client.rpc('upt_god_error_reports',{p_token:context.token,p_limit:limit})
    if(error)throw error
    return studioResponse({reports:Array.isArray(data)?data:[]})
  }catch(error){
    return studioFailure(error)
  }
}

export async function POST(request:Request){
  try{
    const context=await authorizeStudio(request)
    const body=postSchema.parse(await studioBody(request))
    if(body.action==='mark_working'){
      const {error}=await context.client.rpc('upt_god_error_report_mark_working',{p_token:context.token,p_report:body.reportId})
      if(error)throw error
      return studioResponse({ok:true})
    }
    // An AI-generated diagnosis is never enough to close an incident.
    // Require a newer, successful deployment of the CURRENT environment,
    // linked to the actual incident and a meaningful Maker verification note.
    const environment=currentGodEnvironment(process.env.NEXT_PUBLIC_SUPABASE_URL)
    if(!environment)throw new StudioError('Onbekende Maker-omgeving.',503)
    const {data:items,error:readError}=await context.client.rpc('upt_god_error_reports',{p_token:context.token,p_limit:100})
    if(readError)throw new StudioError('Foutrapporten zijn tijdelijk niet controleerbaar.',503)
    const report=(Array.isArray(items)?items:[]).find((value:unknown)=>{
      return Boolean(value&&typeof value==='object'&&'id' in value&&(value as {id:unknown}).id===body.reportId)
    }) as ErrorReportEvidence|undefined
    if(!report)throw new StudioError('Foutrapport niet meer gevonden. Vernieuw de lijst.',409)
    const resolved=await godEvidenceReadCredential(async()=>{
      const {data:secret,error:secretError}=await context.client.rpc('upt_god_repository_secret',{p_token:context.token})
      if(secretError)throw new IncidentReleaseReadError()
      return typeof secret==='string'&&secret?secret:undefined
    },studioManagedGitHubEnv(),process.env.NEXT_PUBLIC_SUPABASE_URL)
    const reader=studioPublicRepositoryReader(resolved.credential,!resolved.managed)
    const release=await readIncidentDeploymentEvidence(environment,path=>reader.read(path))
    const evidence=evaluateReleaseEvidence({environment,sha:body.sha,report,...release})
    if(!evidence.ok)throw new StudioError(evidence.reason,409)
    const {data:closed,error}=await context.client.rpc('upt_god_error_report_resolve_verified',{
      p_token:context.token,
      p_report:body.reportId,
      p_note:verifiedIncidentNote(body.note,evidence),
      p_expected_last_reported_at:report.last_reported_at,
      p_expected_reported_count:report.reported_count,
    })
    if(error||closed!==true)return studioResponse({error:'Het foutrapport is intussen gewijzigd of de afsluiting is niet bevestigd. Vernieuw de status.',code:'maker_report_changed'},409)
    return studioResponse({ok:true,reportId:body.reportId,evidence:{sha:evidence.sha,runId:evidence.runId,environment,...(evidence.runAttempt?{runAttempt:evidence.runAttempt}:{})}})
  }catch(error){
    if(error instanceof IncidentReleaseReadError)return studioResponse({error:error.message},503)
    if(error instanceof z.ZodError)return studioResponse({error:error.issues[0]?.message||'Ongeldige aanvraag.'},400)
    return studioFailure(error)
  }
}
