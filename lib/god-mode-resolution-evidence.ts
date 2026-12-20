import {postgresJsonTimestamp} from './postgres-json-timestamp.ts'
import {withRequestDeadline} from './request-deadline.ts'
import {GodGitHubError} from './god-github-read.ts'
import {inspectMainPublications} from './main-publication-evidence.ts'

/** A model recommendation or a green unit test is not a verified bug fix. */
export type ReleaseTarget='main'|'production'
export type ErrorReportEvidence={id:string;status:string;created_at:string;last_reported_at:string;reported_count:number}
export type DeployEvidence={id:number;head_sha:string;head_branch?:string;status:string;conclusion:string|null;event:string;created_at:string;updated_at:string;run_attempt?:number;published_sha?:string;rollout_started_at?:string}
export type VerifiedClosure={ok:true;runId:number;sha:string;environment:ReleaseTarget;runAttempt?:number}|{ok:false;reason:string}

const SHA=/^[a-f0-9]{40}$/i
const publishedStep=/^Record successfully verified production release ([a-f0-9]{40})$/
const evidenceObject=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)
const positive=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>0
const successfulStep=(step:Record<string,unknown>)=>step.status==='completed'&&step.conclusion==='success'
const timestamp=(value:unknown)=>postgresJsonTimestamp(value)?.instant??NaN

function productionProof(jobs:unknown[],run:DeployEvidence){
 const deploy=jobs.filter(job=>evidenceObject(job)&&job.name==='deploy')
 const job=deploy.length===1?deploy[0]:null
 if(!evidenceObject(job)||job.run_id!==run.id||job.run_attempt!==run.run_attempt||!successfulStep(job)||!Array.isArray(job.steps))return
 const steps=job.steps.filter(evidenceObject)
 const names=[(name:unknown)=>name==='Deploy production Worker',(name:unknown)=>name==='Deploy public Worker alias',
  (name:unknown)=>name==='Production public-surface smoke',
  (name:unknown)=>name==='Verify exact live Production marker',
  (name:unknown)=>name==='Retain verified Production rollout evidence',
  (name:unknown)=>typeof name==='string'&&publishedStep.test(name)]
 const startOfRun=timestamp(run.created_at), endOfRun=timestamp(run.updated_at)
 let previousEnd=startOfRun, previousNum=0
 let rollout_started_at:string|undefined, published_sha:string|undefined
 for(const [i,match] of names.entries()){
  const exact=steps.filter(step=>match(step.name))
  if(exact.length!==1)return
  const step=exact[0]
  if(!successfulStep(step)||!positive(step.number)||step.number<=previousNum)return
  const start=timestamp(step.started_at), end=timestamp(step.completed_at)
  if(!Number.isFinite(startOfRun)||!Number.isFinite(endOfRun)||!Number.isFinite(start)||!Number.isFinite(end)||
    start<previousEnd||end<start||end>endOfRun)return
  if(i===0)rollout_started_at=step.started_at as string
  if(i===names.length-1)published_sha=publishedStep.exec(step.name as string)?.[1]
  previousEnd=end
  previousNum=step.number
 }
 return {rollout_started_at,published_sha}
}

const unavailable='Deploymentbewijs is tijdelijk niet controleerbaar. Het foutrapport blijft open.'

export class IncidentReleaseReadError extends Error {
 constructor() { super(unavailable) }
}

/** Fixed public repository reads only. The caller authenticates the Maker and
 * constructs the read transport from that environment's connection. */
export async function readIncidentDeploymentEvidence(
 environment:ReleaseTarget,read:(path:string,signal:AbortSignal)=>Promise<unknown>,parent?:AbortSignal,
){
 try{return await withRequestDeadline(10_000,signal=>readDeployment(environment,read,signal),parent)}
 catch(error){
  if(error instanceof IncidentReleaseReadError||error instanceof GodGitHubError&&error.rateLimited)throw error
  throw new IncidentReleaseReadError()
 }
}

async function readDeployment(environment:ReleaseTarget,read:(path:string,signal:AbortSignal)=>Promise<unknown>,signal:AbortSignal){
 const request=async (path:string)=>{
  try{
   signal.throwIfAborted()
   const result=await read(path,signal)
   signal.throwIfAborted()
   return result
  }catch(error){
   if(error instanceof GodGitHubError&&error.rateLimited)throw error
   throw new IncidentReleaseReadError()
  }
 }
 const workflow=environment==='main'?'deploy-main.yml':'deploy-cloudflare.yml'
 const listing=await request(`/actions/workflows/${workflow}/runs?per_page=50`) as {workflow_runs?:unknown}|null
 const raw=listing?.workflow_runs
 if(!Array.isArray(raw)||raw.some(run=>!validDeployRun(run)))throw new IncidentReleaseReadError()
 const candidates=raw as DeployEvidence[]
 if(environment==='production'){
  const attempts=candidates.filter(r=>r.head_branch==='main'&&r.event==='workflow_dispatch')
  const latest=attempts.sort((a,b)=>Date.parse(b.updated_at)-Date.parse(a.updated_at)||b.id-a.id)[0]
  // Production publishes the Worker before its smoke test and tag update.
  // A later failure or an unsettled rollout can leave the old tag in place
  // even when that version is no longer serving. Never fall back to it.
  if(!latest||attempts.some(r=>r.status!=='completed')||latest.conclusion!=='success')
   return {runs:[],productionCurrentSha:null}
  const tag=await request('/git/ref/tags/production-current') as {object?:{sha?:unknown}}|null
  const sha=tag?.object?.sha
  if(typeof sha!=='string'||!SHA.test(sha))throw new IncidentReleaseReadError()
  if(!positive(latest.run_attempt))throw new IncidentReleaseReadError()
  const jobBody=await request('/actions/runs/'+latest.id+'/attempts/'+latest.run_attempt+'/jobs?per_page=30') as {jobs?:unknown;total_count?:unknown}|null
  if(!Array.isArray(jobBody?.jobs)||jobBody.total_count!==jobBody.jobs.length||jobBody.jobs.length>30)throw new IncidentReleaseReadError()
  const proof=productionProof(jobBody.jobs,latest)
  // Never reuse a previous retry, infer a publication from the mutable tag,
  // or use the finishing time of logging and post-job cleanup.
  return {runs:proof?[{...latest,...proof}]:[],productionCurrentSha:sha}
 }
 let rate:GodGitHubError|undefined
 const publication=await inspectMainPublications(candidates,async path=>{
  try{return await request(path)}catch(error){
   if(error instanceof GodGitHubError&&error.rateLimited&&(!rate||(error.retryAt??0)>(rate.retryAt??0)))rate=error
   throw error
  }
 })
 if(!publication.available)throw rate??new IncidentReleaseReadError()
 // A newer failed or unfinished publication can leave older evidence
 // visible without that older deployment being the current app anymore.
 return {runs:publication.successful.filter(run=>run.id===publication.latest?.id),productionCurrentSha:null}
}

function validDeployRun(value:unknown){
 if(!value||typeof value!=='object')return false
 const run=value as Partial<DeployEvidence>
 return typeof run.id==='number'&&Number.isSafeInteger(run.id)&&run.id>0&&
  typeof run.head_sha==='string'&&SHA.test(run.head_sha)&&typeof run.head_branch==='string'&&
  typeof run.event==='string'&&typeof run.status==='string'&&
  (run.conclusion===null||typeof run.conclusion==='string')&&
  Number.isFinite(timestamp(run.created_at))&&Number.isFinite(timestamp(run.updated_at))
}

/** Only a completed, current deployment strictly after the observed error can close it. */
export function evaluateReleaseEvidence(input:{
 environment:ReleaseTarget
 sha:string
 report:ErrorReportEvidence
 runs:DeployEvidence[]
 productionCurrentSha?:string|null
}):VerifiedClosure{
 const {environment,report,runs,productionCurrentSha}=input
 if(!SHA.test(input.sha))return {ok:false,reason:'Gebruik de volledige commit-SHA van 40 tekens.'}
 const sha=input.sha.toLowerCase()
 if(!['reported','processing','needs_maker','maker_working','failed'].includes(report.status))
  return {ok:false,reason:'Het foutrapport is al afgesloten.'}
 const first=timestamp(report.created_at),reported=timestamp(report.last_reported_at)
 if(!Number.isFinite(first)||!Number.isFinite(reported)||reported<first||
  !positive(report.reported_count)||report.reported_count>1_000_000)
  return {ok:false,reason:'De laatste foutmelding is niet betrouwbaar vastgelegd.'}
 if(environment==='production'&&productionCurrentSha!==sha)
  return {ok:false,reason:'Deze versie is niet bevestigd als de actuele productierelease.'}
 const successful=runs
  .filter(run=>run.status==='completed'&&run.conclusion==='success'&&SHA.test(run.head_sha)&&
    (environment==='main'?run.event==='workflow_run':run.event==='workflow_dispatch'))
 if(successful.some(run=>!Number.isFinite(timestamp(run.created_at))||!Number.isFinite(timestamp(run.updated_at))))
  return {ok:false,reason:unavailable}
 successful.sort((a,b)=>timestamp(b.updated_at)-timestamp(a.updated_at))
 if(!successful.length)
  return {ok:false,reason:'Er is geen succesvol deploymentbewijs beschikbaar.'}
 const deployed=successful[0]
 if((environment==='production'&&(!positive(deployed.run_attempt)||deployed.published_sha!==sha))||
    (environment==='main'&&deployed.head_sha!==sha))
  return {ok:false,reason:'De opgegeven SHA is niet de laatst succesvol gedeployde versie.'}
 const start=timestamp(deployed.created_at),end=timestamp(deployed.updated_at)
 const deployedAt=environment==='production'?timestamp(deployed.rollout_started_at):start
 if(!Number.isFinite(deployedAt)||deployedAt<=reported||
    !(start<=deployedAt&&deployedAt<=end))
  return {ok:false,reason:'De uitrol is niet aantoonbaar gestart na de laatste foutmelding.'}
 return {ok:true,runId:deployed.id,sha,environment,...(environment==='production'?{runAttempt:deployed.run_attempt}:{})}
}


export function verifiedIncidentNote(note:string,evidence:Extract<VerifiedClosure,{ok:true}>){
 const proof=' | '+evidence.environment+' deployment verified: '+evidence.sha+' / GitHub Actions #'+evidence.runId+
  (evidence.runAttempt?' / attempt '+evidence.runAttempt:'')
 // Preserve the full audited SHA and attempt even with long verification notes.
 return Array.from(note).slice(0,4000-proof.length).join('')+proof
}
