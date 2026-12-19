import {readGodWorkflowRows,type GodWorkflowRun as Run} from '../../../lib/god-workflow-rows.ts'
import {godOverviewProductionReportQuery,parseGodOverviewProductionReportRows,summarizeGodOverviewReports,GOD_OVERVIEW_REPORT_LIMIT} from '../../../lib/god-overview-report-evidence.ts'
import {godOverviewOptionalRead,godOverviewDatabaseCredential} from '../../../lib/god-overview-optional-reads.ts'
import {godOverviewSavedGitHubRead,godOverviewReadCredential,type ManagedGodGitHubBindings} from '../../../lib/god-managed-github-read.ts'
import {godSchemaBaselineQuery,parseGodSchemaBaseline} from '../../../lib/god-schema-baseline.ts'
import {inspectMainPublications} from '../../../lib/main-publication-evidence.ts'
// Native read-only original Maker overview. The current original Main app
// stays untouched; this candidate authenticates using both signed QA SSR and
// private Maker session before accessing GitHub or Management APIs.
import type {SupabaseClient} from "@supabase/supabase-js"
import {makerPublicRepositoryReader,makerBoundedJson} from "./native-maker-studio-reads.ts"

type Db=Pick<SupabaseClient,"rpc">
type Target="main"|"production"
const repository="denkyaan/UpTillDawn-Crew"
const project="eakoavcieossazqzplke" // exact production project; never browser-controlled
const workflows={
 main:{ci:"fast-change-validation.yml",deploy:"deploy-main.yml",ciEvent:"push",deployEvent:"workflow_run"},
 production:{ci:"ci.yml",deploy:"deploy-cloudflare.yml",ciEvent:"workflow_dispatch",deployEvent:"workflow_dispatch"}
} as const
function newest(runs:Run[]|null,event:string){
 return runs?.filter(x=>x.event===event&&x.head_branch==="main")
  .sort((a,b)=>b.id-a.id)[0]||null
}
function summary(run:Run|null,currentSha:string|null){
 return run?{
  id:run.id,name:run.name,status:run.status,conclusion:run.conclusion,
  url:run.html_url,current:currentSha!==null&&run.head_sha===currentSha,
  sha:run.head_sha,createdAt:run.created_at
 }:null
}
async function loadRuns(filename:string,github:ReturnType<typeof makerPublicRepositoryReader>){
 return readGodWorkflowRows(await github.read("/actions/workflows/"+filename+"/runs?branch=main&per_page=40"))
}
async function management(secret:string,sql:string):Promise<unknown|null>{
 try{
  const response=await fetch("https://api.supabase.com/v1/projects/"+project+"/database/query",{
   method:"POST",headers:{Authorization:"Bearer "+secret,"Content-Type":"application/json"},
   body:JSON.stringify({query:sql,read_only:true}),cache:"no-store",redirect:"manual",
   signal:AbortSignal.timeout(15_000)
  })
  if(!response.ok)return null
  return await makerBoundedJson(response,120_000)
 }catch{return null}
}
async function prodErrors(secret:string){
 return parseGodOverviewProductionReportRows(await management(secret,godOverviewProductionReportQuery))
}
async function prodSchema(secret:string){
 return parseGodSchemaBaseline(await management(secret,godSchemaBaselineQuery))
}

export async function nativeMakerOverviewResponse(
 db:Db,token:string,request:Request,env:ManagedGodGitHubBindings&{SUPABASE_URL:string}
):Promise<Response>{
 const target:Target=new URL(request.url).searchParams.get("environment")==="production"?"production":"main"
 const cancelled=()=>Response.json({error:"Overzicht tijdelijk niet beschikbaar."},{status:503,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}})
 const signal=request.signal
 const database=godOverviewOptionalRead(()=>{
  const query=db.rpc("upt_god_database_secret",{p_token:token})
  return query.retry?.(false)??query
 },4500,signal).then(godOverviewDatabaseCredential)
 const reportsRead=target==="main"
  ?godOverviewOptionalRead(()=>{
   const query=db.rpc("upt_god_error_reports",{p_token:token,p_limit:GOD_OVERVIEW_REPORT_LIMIT})
   return query.retry?.(false)??query
  },4500,signal)
  :database.then(credential=>credential?prodErrors(credential):null).catch(()=>null)
 const schemaRead=target==="production"
  ?database.then(credential=>credential?prodSchema(credential):null).catch(()=>null):null
 const resolved=await godOverviewReadCredential(()=>godOverviewSavedGitHubRead(
  ()=>db.rpc("upt_god_repository_secret",{p_token:token}),request.signal
 ),env,env.SUPABASE_URL)
 if(signal.aborted)return cancelled()
 const config=workflows[target]
 const github=makerPublicRepositoryReader(resolved.credential,!resolved.managed,resolved.failure,signal)
 const [headResult,ciResult,deployResult,reportResult,schemaResult,databaseResult]=await Promise.allSettled([
  github.read("/git/ref/heads/main"),
  loadRuns(config.ci,github),
  loadRuns(config.deploy,github),
  reportsRead,schemaRead,database,
 ])
 if(signal.aborted)return cancelled()
 const dbCredential=databaseResult.status==="fulfilled"?databaseResult.value:undefined
 const candidate=headResult.status==="fulfilled"?headResult.value as {object?:{sha?:string}}:null
 const mainHead=typeof candidate?.object?.sha==="string"&&/^[0-9a-f]{40}$/.test(candidate.object.sha)?candidate.object.sha:null
 const ciRuns=ciResult.status==="fulfilled"?ciResult.value:null
 const deployRuns=deployResult.status==="fulfilled"?deployResult.value:null
 const latestCi=newest(ciRuns,config.ciEvent)
 const actualMain=target==="main"?await inspectMainPublications(deployRuns,path=>github.read(path)):null
 if(signal.aborted)return cancelled()
 const latestDeploy=actualMain?actualMain.latest:newest(deployRuns,config.deployEvent)
 const lastSuccessfulDeploy=actualMain?actualMain.successful[0]??null:deployRuns?.filter(run=>run.event===config.deployEvent&&run.head_branch==='main'&&run.conclusion==='success').sort((a,b)=>b.id-a.id)[0]??null
 const relevantHead=target==="main"?mainHead:latestCi?.head_sha||lastSuccessfulDeploy?.head_sha||null
 let reports:{checked:number;open:number;needsMaker:number;failed:number}|null=null
 if(target==="main"&&reportResult.status==="fulfilled"){
  const result=reportResult.value as {data?:unknown;error?:unknown}|null
  if(result&&!result.error)reports=summarizeGodOverviewReports(result.data)
 }else if(target==="production"&&reportResult.status==="fulfilled"){
  reports=reportResult.value as typeof reports
 }
 return Response.json({
  repository,branch:"main",environment:target,
  githubConnected:Boolean(resolved.credential)&&!resolved.managed&&mainHead!==null&&!github.degraded,githubRetryAt:github.retryAt,databaseConnected:Boolean(dbCredential),
  githubAvailable:mainHead!==null,managedReadConnected:resolved.managed&&mainHead!==null,head:relevantHead,mainHead,
  deployedSha:target==="main"?lastSuccessfulDeploy?.head_sha||null:null,
  productionReleaseShaVerified:false,
  productionSchema:target==="production"&&schemaResult.status==="fulfilled"?schemaResult.value:null,
  ci:summary(latestCi,relevantHead),deploy:summary(latestDeploy,relevantHead),
  reports,checks:{code:mainHead!==null,ci:ciRuns!==null,deploy:actualMain?actualMain.available:deployRuns!==null,reports:reports!==null}
 },{headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}})
}
