import {makerReportListLimit,readMakerReport,confirmMakerWorking,confirmMakerClosure,validExactMakerReport,validMakerReportList} from '@/lib/god-mode-error-triage'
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
    const query=new URL(request.url).searchParams
    if(query.has('id')){
      const id=z.string().uuid().safeParse(query.get('id'))
      if(!id.success||query.getAll('id').length!==1)return studioResponse({error:'Ongeldig foutrapport.'},400)
      const data=await readMakerReport(()=>context.client.rpc('upt_god_open_error_report',{p_token:context.token,p_report:id.data}),request.signal)
      if(!validExactMakerReport(data,id.data))return studioResponse({error:'Foutrapport is tijdelijk niet controleerbaar.'},503)
      return studioResponse({report:data})
    }
    const limit=makerReportListLimit(query.get('limit'))
    const data=await readMakerReport(()=>context.client.rpc('upt_god_error_reports',{p_token:context.token,p_limit:limit}),request.signal)
    if(!validMakerReportList(data,limit))return studioResponse({error:'Foutrapporten zijn tijdelijk niet controleerbaar.'},503)
    return studioResponse({reports:data})
  }catch(error){
    return studioFailure(error)
  }
}

export async function POST(request:Request){
  try{
    const context=await authorizeStudio(request)
    const body=postSchema.parse(await studioBody(request))
    if(body.action==='mark_working'){
      const scope={p_token:context.token,p_report:body.reportId}
      const receipt=await confirmMakerWorking(body.reportId,request.signal,
        ()=>context.client.rpc('upt_god_error_report_mark_working',scope),
        ()=>context.client.rpc('upt_god_open_error_report',scope))
      if(receipt===503)throw new StudioError('De status van het foutrapport is niet bevestigd. Vernieuw de lijst.',503)
      if(receipt===409)throw new StudioError('Het foutrapport staat niet in behandeling. Vernieuw de lijst.',409)
      return studioResponse({ok:true})
    }
    // An AI-generated diagnosis is never enough to close an incident.
    // Require a newer, successful deployment of the CURRENT environment,
    // linked to the actual incident and a meaningful Maker verification note.
    const environment=currentGodEnvironment(process.env.NEXT_PUBLIC_SUPABASE_URL)
    if(!environment)throw new StudioError('Onbekende Maker-omgeving.',503)
    const data=await readMakerReport(()=>context.client.rpc('upt_god_open_error_report',{p_token:context.token,p_report:body.reportId}),request.signal)
    if(!validExactMakerReport(data,body.reportId))throw new StudioError('Foutrapporten zijn tijdelijk niet controleerbaar.',503)
    if(data===null)throw new StudioError('Foutrapport niet meer gevonden. Vernieuw de lijst.',409)
    const report=data as ErrorReportEvidence
    const resolved=await godEvidenceReadCredential(async()=>{
      const secret=await readMakerReport(()=>context.client.rpc('upt_god_repository_secret',{p_token:context.token}),request.signal)
      if(secret!==null&&typeof secret!=='string')throw new IncidentReleaseReadError()
      return typeof secret==='string'&&secret?secret:undefined
    },studioManagedGitHubEnv(),process.env.NEXT_PUBLIC_SUPABASE_URL)
    let reader:ReturnType<typeof studioPublicRepositoryReader>|undefined
    const release=await readIncidentDeploymentEvidence(environment,(path,signal)=>{
      reader??=studioPublicRepositoryReader(resolved.credential,!resolved.managed,null,signal)
      return reader.read(path)
    },request.signal)
    const evidence=evaluateReleaseEvidence({environment,sha:body.sha,report,...release})
    if(!evidence.ok)throw new StudioError(evidence.reason,409)
    const closure=await confirmMakerClosure(request.signal,()=>context.client.rpc('upt_god_error_report_resolve_verified',{
      p_token:context.token,
      p_report:body.reportId,
      p_note:verifiedIncidentNote(body.note,evidence),
      p_expected_last_reported_at:report.last_reported_at,
      p_expected_reported_count:report.reported_count,
    }))
    if(closure!==200)return studioResponse({error:'Het foutrapport is intussen gewijzigd of de afsluiting is niet bevestigd. Vernieuw de status.',code:closure===409?'maker_report_changed':'maker_report_unconfirmed'},closure)
    return studioResponse({ok:true,reportId:body.reportId,evidence:{sha:evidence.sha,runId:evidence.runId,environment,...(evidence.runAttempt?{runAttempt:evidence.runAttempt}:{})}})
  }catch(error){
    if(error instanceof IncidentReleaseReadError)return studioResponse({error:error.message},503)
    if(error instanceof z.ZodError)return studioResponse({error:error.issues[0]?.message||'Ongeldige aanvraag.'},400)
    return studioFailure(error)
  }
}
