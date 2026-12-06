import {GodGitHubError} from './god-github-read.ts'
import {inspectMainPublications} from './main-publication-evidence.ts'

/** A model recommendation or a green unit test is not a verified bug fix. */
export type ReleaseTarget='main'|'production'
export type ErrorReportEvidence={id:string;status:string;created_at:string}
export type DeployEvidence={id:number;head_sha:string;head_branch?:string;status:string;conclusion:string|null;event:string;created_at:string;updated_at:string;published_sha?:string}
export type VerifiedClosure={ok:true;runId:number;sha:string;environment:ReleaseTarget}|{ok:false;reason:string}

const SHA=/^[a-f0-9]{40}$/i
const publishedStep=/^Record successfully verified production release ([a-f0-9]{40})$/
const evidenceObject=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)

const unavailable='Deploymentbewijs is tijdelijk niet controleerbaar. Het foutrapport blijft open.'

export class IncidentReleaseReadError extends Error {
 constructor() { super(unavailable) }
}

/** Fixed public repository reads only. The caller authenticates the Maker and
 * constructs the read transport from that environment's connection. */
export async function readIncidentDeploymentEvidence(environment:ReleaseTarget,read:(path:string)=>Promise<unknown>){
 const request=async (path:string)=>{
  try{return await read(path)}catch(error){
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
  const jobBody=await request('/actions/runs/'+latest.id+'/jobs?per_page=30') as {jobs?:unknown}|null
  if(!Array.isArray(jobBody?.jobs))throw new IncidentReleaseReadError()
  const jobs=(jobBody.jobs as unknown[]).filter((job):job is Record<string,unknown>=>
   evidenceObject(job)&&job.name==='deploy'&&job.run_id===latest.id&&job.status==='completed'&&job.conclusion==='success')
  const steps:unknown[]=jobs.length===1&&Array.isArray(jobs[0].steps)?jobs[0].steps:[]
  const markers=steps.filter((step):step is Record<string,unknown>&{name:string}=>
   evidenceObject(step)&&typeof step.name==='string'&&publishedStep.test(step.name))
  const step=markers.length===1&&markers[0].status==='completed'&&markers[0].conclusion==='success'?markers[0]:null
  const published_sha=step?publishedStep.exec(step.name)?.[1]:undefined
  // The dispatch SHA can differ from the actual checked-out release. Do not
  // fall back to it, and do not infer a publication from the mutable tag alone.
  return {runs:[{...latest,published_sha}],productionCurrentSha:sha}
 }
 let rate:GodGitHubError|undefined
 const publication=await inspectMainPublications(candidates,async path=>{
  try{return await request(path)}catch(error){
   if(error instanceof GodGitHubError&&error.rateLimited&&(!rate||(error.retryAt??0)>(rate.retryAt??0)))rate=error
   throw error
  }
 })
 if(!publication.available)throw rate??new IncidentReleaseReadError()
 return {runs:publication.successful,productionCurrentSha:null}
}

function validDeployRun(value:unknown){
 if(!value||typeof value!=='object')return false
 const run=value as Partial<DeployEvidence>
 return typeof run.id==='number'&&Number.isSafeInteger(run.id)&&run.id>0&&
  typeof run.head_sha==='string'&&SHA.test(run.head_sha)&&typeof run.head_branch==='string'&&
  typeof run.event==='string'&&typeof run.status==='string'&&
  (run.conclusion===null||typeof run.conclusion==='string')&&
  typeof run.created_at==='string'&&Number.isFinite(Date.parse(run.created_at))&&
  typeof run.updated_at==='string'&&Number.isFinite(Date.parse(run.updated_at))
}

/** Only a completed, current deployment strictly after the observed error can close it. */
export function evaluateReleaseEvidence(input:{
 environment:ReleaseTarget
 sha:string
 report:ErrorReportEvidence
 runs:DeployEvidence[]
 productionCurrentSha?:string|null
}):VerifiedClosure{
 const {environment,sha,report,runs,productionCurrentSha}=input
 if(!SHA.test(sha))return {ok:false,reason:'Gebruik de volledige commit-SHA van 40 tekens.'}
 if(report.status==='resolved'||report.status==='auto_resolved')
  return {ok:false,reason:'Het foutrapport is al afgesloten.'}
 const reported=Date.parse(report.created_at)
 if(!Number.isFinite(reported))
  return {ok:false,reason:'De oorspronkelijke foutdatum is niet betrouwbaar vastgelegd.'}
 if(environment==='production'&&productionCurrentSha!==sha)
  return {ok:false,reason:'Deze versie is niet bevestigd als de actuele productierelease.'}
 const successful=runs
  .filter(run=>run.status==='completed'&&run.conclusion==='success'&&SHA.test(run.head_sha)&&
    (environment==='main'?run.event==='workflow_run':run.event==='workflow_dispatch'))
  .sort((a,b)=>Date.parse(b.updated_at)-Date.parse(a.updated_at))
 if(!successful.length)
  return {ok:false,reason:'Er is geen succesvol deploymentbewijs beschikbaar.'}
 const deployed=successful[0]
 if((environment==='production'?deployed.published_sha:deployed.head_sha)!==sha)
  return {ok:false,reason:'De opgegeven SHA is niet de laatst succesvol gedeployde versie.'}
 const deployedAt=Date.parse(deployed.updated_at)
 if(!Number.isFinite(deployedAt)||deployedAt<=reported)
  return {ok:false,reason:'De deployment is niet aantoonbaar nieuwer dan het foutrapport.'}
 return {ok:true,runId:deployed.id,sha,environment}
}
