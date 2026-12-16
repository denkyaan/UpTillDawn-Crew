import {godOverviewProductionReportQuery,parseGodOverviewProductionReportRows,summarizeGodOverviewReports,GOD_OVERVIEW_REPORT_LIMIT} from '@/lib/god-overview-report-evidence'
import {godOverviewOptionalRead,godOverviewDatabaseCredential} from '@/lib/god-overview-optional-reads'
import {godOverviewReadCredential} from '@/lib/god-managed-github-read'
import {godBoundedJson} from '@/lib/god-github-read'
import {godSchemaBaselineQuery,parseGodSchemaBaseline} from '@/lib/god-schema-baseline'
import {inspectMainPublications} from '@/lib/main-publication-evidence'
import {authorizeStudio,studioFailure,studioManagedGitHubEnv,studioPublicRepositoryReader,studioResponse} from '@/lib/god-studio-server'

type Target='main'|'production'
type Run={
 id:number;name:string;event:string;head_sha:string;head_branch:string;
 status:string;conclusion:string|null;html_url:string;created_at:string
}
type OverviewRun={
 id:number;name:string;status:string;conclusion:string|null;url:string;
 current:boolean;sha:string;createdAt:string
}
const workflows={
 main:{ci:'fast-change-validation.yml',deploy:'deploy-main.yml',ciEvent:'push',deployEvent:'workflow_run'},
 production:{ci:'ci.yml',deploy:'deploy-cloudflare.yml',ciEvent:'workflow_dispatch',deployEvent:'workflow_dispatch'},
} as const
async function loadRuns(path:string,reader:ReturnType<typeof studioPublicRepositoryReader>){
 const result=await reader.read<{workflow_runs?:Run[]}>('/actions/workflows/'+path+'/runs?branch=main&per_page=40')
 return Array.isArray(result?.workflow_runs)?result.workflow_runs:null
}
function newest(runs:Run[]|null,event:string){
 return runs?.filter(run=>run.event===event&&run.head_branch==='main')
 .sort((a,b)=>b.id-a.id)[0]||null
}
function summary(run:Run|null,currentSha:string|null):OverviewRun|null{
 return run?{
  id:run.id,name:run.name,status:run.status,conclusion:run.conclusion,
  url:run.html_url,current:currentSha!==null&&run.head_sha===currentSha,
  sha:run.head_sha,createdAt:run.created_at,
 }:null
}
async function productionErrorCounts(credential:string){
 const response=await fetch('https://api.supabase.com/v1/projects/eakoavcieossazqzplke/database/query',{
  method:'POST',headers:{Authorization:'Bearer '+credential,'Content-Type':'application/json'},
  body:JSON.stringify({query:godOverviewProductionReportQuery,read_only:true}),cache:'no-store',redirect:'manual',
  signal:AbortSignal.timeout(15000),
 })
 if(!response.ok)return null
 return parseGodOverviewProductionReportRows(await godBoundedJson(response,120_000))
}
async function releaseSchemaReadiness(credential:string){
  const response=await fetch('https://api.supabase.com/v1/projects/eakoavcieossazqzplke/database/query',{
   method:'POST',headers:{Authorization:'Bearer '+credential,'Content-Type':'application/json'},
   body:JSON.stringify({query:godSchemaBaselineQuery,read_only:true}),cache:'no-store',redirect:'manual',signal:AbortSignal.timeout(15000),
  })
  if(!response.ok)return null
  return parseGodSchemaBaseline(await godBoundedJson(response,120_000))
}

export async function GET(request:Request){
 try{
  const context=await authorizeStudio(request)
  const target:Target=new URL(request.url).searchParams.get('environment')==='production'?'production':'main'
  const database=godOverviewOptionalRead(()=>context.client.rpc('upt_god_database_secret',{p_token:context.token}))
   .then(godOverviewDatabaseCredential)
  const reportsRead=target==='main'
   ?godOverviewOptionalRead(()=>context.client.rpc('upt_god_error_reports',{p_token:context.token,p_limit:GOD_OVERVIEW_REPORT_LIMIT}))
   :database.then(credential=>credential?productionErrorCounts(credential):null).catch(()=>null)
  const schemaRead=target==='production'
   ?database.then(credential=>credential?releaseSchemaReadiness(credential):null).catch(()=>null):null
  const resolved=await godOverviewReadCredential(async()=>{
   const {data,error}=await context.client.rpc('upt_god_repository_secret',{p_token:context.token})
   return !error&&typeof data==='string'&&data?data:undefined
  },studioManagedGitHubEnv(),process.env.NEXT_PUBLIC_SUPABASE_URL)
  const config=workflows[target]
  const reader=studioPublicRepositoryReader(resolved.credential,!resolved.managed,resolved.failure)
  const outcomes=await Promise.allSettled([
   reader.read<{object?:{sha?:string}}>('/git/ref/heads/main'),
   loadRuns(config.ci,reader),
   loadRuns(config.deploy,reader),
   reportsRead,schemaRead,database,
  ])
  const dbCredential=outcomes[5].status==='fulfilled'?outcomes[5].value:undefined
  const rawHead=outcomes[0].status==='fulfilled'?outcomes[0].value?.object?.sha:null
  const mainHead=typeof rawHead==='string'&&/^[a-f0-9]{40}$/.test(rawHead)?rawHead:null
  const ciRuns=outcomes[1].status==='fulfilled'?outcomes[1].value:null
  const deployRuns=outcomes[2].status==='fulfilled'?outcomes[2].value:null
  const latestCi=newest(ciRuns,config.ciEvent)
  const actualMain=target==='main'?await inspectMainPublications(deployRuns,path=>reader.read(path)):null
  const latestDeploy=actualMain?actualMain.latest:newest(deployRuns,config.deployEvent)
  const lastSuccessfulDeploy=actualMain?actualMain.successful[0]??null:deployRuns?.filter(run=>run.event===config.deployEvent&&run.head_branch==='main'&&run.conclusion==='success').sort((a,b)=>b.id-a.id)[0]??null
  const relevantHead=target==='main'?mainHead:latestCi?.head_sha||lastSuccessfulDeploy?.head_sha||null
  let reports:{checked:number;open:number;needsMaker:number;failed:number}|null=null
  if(target==='main'){
   const raw=outcomes[3].status==='fulfilled'?outcomes[3].value:null
   if(raw&&'error' in raw&&!raw.error)reports=summarizeGodOverviewReports(raw.data)
  }else if(outcomes[3].status==='fulfilled')reports=outcomes[3].value as typeof reports
  return studioResponse({
   repository:'denkyaan/UpTillDawn-Crew',branch:'main',environment:target,
   githubConnected:Boolean(resolved.credential)&&!resolved.managed&&mainHead!==null&&!reader.degraded,githubRetryAt:reader.retryAt,databaseConnected:Boolean(dbCredential),githubAvailable:mainHead!==null,managedReadConnected:resolved.managed&&mainHead!==null,
   // A workflow_dispatch head_sha can differ from the explicitly pinned release_sha.
   // Never present it as the verified live production revision without deployment evidence.
   head:relevantHead,mainHead,deployedSha:target==='main'?lastSuccessfulDeploy?.head_sha||null:null,
   productionReleaseShaVerified:false,
   productionSchema:target==='production'&&outcomes[4].status==='fulfilled'?outcomes[4].value:null,
   ci:summary(latestCi,relevantHead),deploy:summary(latestDeploy,relevantHead),
   reports,checks:{code:mainHead!==null,ci:ciRuns!==null,deploy:actualMain?actualMain.available:deployRuns!==null,reports:reports!==null},
  })
 }catch(error){return studioFailure(error)}
}
