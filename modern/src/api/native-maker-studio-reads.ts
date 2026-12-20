import {withRequestDeadline} from "../../../lib/request-deadline.ts"
import {readGodProviderHistory} from '../../../lib/god-studio-history.ts'
import {readGodSourceFile} from '../../../lib/god-source-file.ts'
import {GOD_SESSION_UNAVAILABLE,godSessionState} from "../../../lib/god-session-check.ts"
import {readGodSourceWorkflowChecks} from "../../../lib/god-studio-workflow-checks.ts"
import {godSqlConnectionState,godSqlDiagnosticRequest,godSqlDiagnosticResult,godSqlMetadataRead} from '../../../lib/god-managed-sql.ts'
import {godEvidenceReadCredential,godPersonalWriteStatus,godProposalReadCredential,godGitHubConnectionStatus,type ManagedGodGitHubBindings} from '../../../lib/god-managed-github-read.ts'
import {ManagedGodGitHubError} from '../../../lib/god-github-installation.ts'
// Original read-only Maker Studio endpoints without an expensive Next/SSR hop.
// Never expose private GitHub or Supabase Management credentials to the browser.
// The signed QA session AND the separate short-lived God Mode cookie are needed.
import {parseCookieHeader} from "@supabase/ssr"
import {z} from "zod"
import {canReadPublicRepository,githubRetryHeaders,godGitHubRequest,GodGitHubError,godBoundedJson,publicGodRepositoryReader,validGodGitHubPath} from "../../../lib/god-github-read.ts"
import type {SupabaseClient} from "@supabase/supabase-js"
// Exact, dependency-free copy of the original Maker source path contract.
// Original lib/god-studio.ts imports Next-app dependency "zod" from the
// root package. Isolated modern deployments install ONLY modern/node_modules,
// so a transitive root source import would fail outside PR CI.
const STUDIO_REPOSITORY="denkyaan/UpTillDawn-Crew"
const MAX_SOURCE_BYTES=500_000
function editablePath(path: string) {
  if (!path || path.length > 240 || path.startsWith('/') || /[\\\x00-\x1f?#%]/.test(path)) return false
  const parts = path.split('/')
  if (parts.some(part => !part || part === '.' || part === '..' || part === '.git' || part === 'node_modules')) return false
  if (parts.some(part => /^\.env(?:\.|$)/.test(part) && !part.endsWith('.example'))) return false
  return /\.(tsx?|jsx?|mjs|cjs|jsonc?|css|scss|sql|md|ya?ml|html|txt|svg|toml)$/.test(path) || ['.gitignore', 'LICENSE', '.env.example', '.env.local.example'].includes(path)
}
const sourcePath=z.string().refine(editablePath,"Ongeldig of niet-bewerkbaar bronbestand.")
export {editablePath as makerEditablePath}
const shaSchema=z.string().regex(/^[a-f0-9]{40}$/)

import {nativeMakerOverviewResponse} from "./native-maker-overview.ts"

export type NativeMakerStudioPath="/api/god/source"|"/api/god/sql"|"/api/god/overview"
type Db=Pick<SupabaseClient,"rpc">
type Env={SUPABASE_URL:string}&ManagedGodGitHubBindings
const QA_DATABASE="https://npbjrtiolqperdgljnhi.supabase.co"
const reply=(data:unknown,status=200,headers:Record<string,string>={})=>Response.json(data,{status,headers:{
 "Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...headers
}})
class StudioError extends Error{
 readonly status:number
 constructor(message:string,status=400){super(message);this.status=status}
}
const generic="De actie kon niet worden voltooid. Vernieuw de status voordat je opnieuw opslaat."
function invalidOrigin(request:Request){
 const site=request.headers.get("sec-fetch-site")
 const origin=request.headers.get("origin")
 return site==="cross-site"||Boolean(origin&&origin!==new URL(request.url).origin)
}
async function godToken(db:Db,request:Request,cookies:string,env:Env){
 if(env.SUPABASE_URL!==QA_DATABASE)
  throw new StudioError("God Mode is not configured for a recognized environment.",503)
 if(invalidOrigin(request))throw new StudioError("Ongeldige oorsprong.",403)
 const token=parseCookieHeader(cookies).find(x=>x.name==="uptilldawn-god-session")?.value
 if(!token)throw new StudioError("Meld opnieuw aan bij God Mode.",401)
 const state=await godSessionState(()=>db.rpc("upt_god_session_valid",{p_token:token}),request.signal)
 if(state==="unavailable")throw new StudioError(GOD_SESSION_UNAVAILABLE,503)
 if(state==="expired")throw new StudioError("God Mode sessie verlopen.",401)
 return token
}
export async function makerBoundedJson(response:Response,limit=6_000_000):Promise<unknown>{
 const length=response.headers.get("content-length")
 if(length&&Number(length)>limit)throw new StudioError("GitHub-resultaat is te groot.",413)
 if(!response.body)throw new StudioError("GitHub gaf geen bruikbaar antwoord.",502)
 const chunks:Uint8Array[]=[];let size=0
 const reader=response.body.getReader()
 try{
  for(;;){
   const {done,value}=await reader.read()
   if(done)break
   size+=value.byteLength
   if(size>limit){await reader.cancel().catch(()=>{});throw new StudioError("GitHub-resultaat is te groot.",413)}
   chunks.push(value)
  }
 }finally{reader.releaseLock()}
 const bytes=new Uint8Array(size);let offset=0
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}
 try{return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes))}
 catch{throw new StudioError("GitHub gaf geen bruikbaar antwoord.",502)}
}
export async function makerGithubRead(path:string,credential?:string,parent?:AbortSignal){
 // The endpoint is a literal repository allowlist, never a user-supplied URL.
 if(!validGodGitHubPath(path))
  throw new StudioError("Ongeldig repositorypad.")
 try{
  return await withRequestDeadline(20_000,async signal=>{
   const response=await godGitHubRequest(credential,async()=>{
    const received=await fetch("https://api.github.com/repos/"+STUDIO_REPOSITORY+path,{
     headers:{
      Accept:"application/vnd.github+json",
      "X-GitHub-Api-Version":"2022-11-28",
      "User-Agent":"UpTillDawn-GodMode",
      ...(credential?{Authorization:"Bearer "+credential}:{})
     },
     cache:"no-store",redirect:"manual",signal
    })
    if(signal.aborted){
     void received.body?.cancel().catch(()=>{})
     throw signal.reason
    }
    return received
   },signal)
   return godBoundedJson(response,undefined,signal)
  },parent)
 }catch(error){
  if(parent?.aborted||(error instanceof Error&&error.name==="TimeoutError"))
   throw new GodGitHubError("GitHub is tijdelijk niet beschikbaar.",503,0)
  throw error
 }
}
/**
 * Optional public reads only, on the one configured public repository.
 * Never use this wrapper from mutation or connection-validation code.
 */
export function makerPublicRepositoryReader(credential?:string,allowFallback=true,failure:unknown=null,signal?:AbortSignal){
 return publicGodRepositoryReader(credential,async (path,key)=>{
  if(failure)throw failure
  return makerGithubRead(path,key,signal)
 },
  error=>allowFallback&&canReadPublicRepository(error))
}
type Tree={sha:string;truncated?:boolean;tree:Array<{path:string;type:string;mode:string;sha:string;size?:number}>}
const shaValue=(input:unknown)=>shaSchema.parse(input)

async function sourceRead(db:Db,token:string,request:Request,env:Env){
 const params=new URL(request.url).searchParams
 const action=params.get("action")||"tree"
 const proposalRead=params.get("purpose")==="proposal"&&(action==="tree"||action==="file")
 const readPersonal=()=>withRequestDeadline(3800,signal=>{
  const query=db.rpc("upt_god_repository_secret",{p_token:token})
  const once=query.retry?.(false)??query
  return once.abortSignal?.(signal)??once
 },request.signal)
 const personalKey=async()=>{
  try{
   const {data,error}=await readPersonal()
   if(error===null&&data===null)return undefined
   if(error===null&&typeof data==="string"&&/^[^\s\p{Cc}]+$/u.test(data))return data
  }catch{/* An interrupted read cannot establish that the credential is absent. */}
  throw new StudioError("De GitHub-koppeling is tijdelijk niet controleerbaar. Probeer opnieuw.",503)
 }
 if(action==="connection-status"){
  return reply(await godGitHubConnectionStatus(readPersonal,env,env.SUPABASE_URL))
 }
 const sourceReader=async()=>{
  const resolved=proposalRead?await godProposalReadCredential(async()=>{
   const ownerKey=await personalKey()
   if(!ownerKey)throw new StudioError("Koppel eerst GitHub in God Mode.",428)
   return ownerKey
  },env,env.SUPABASE_URL):await godEvidenceReadCredential(personalKey,env,env.SUPABASE_URL)
  return {github:makerPublicRepositoryReader(resolved.credential,!proposalRead&&!resolved.managed,null,request.signal),...resolved}
 }
 if(action==="tree"){
  let pinned:string|null=null
  if(proposalRead&&params.has("ref")){
   try{pinned=shaValue(params.get("ref"))}catch{return reply({error:"Ongeldige bronversie."},400)}
  }
  const {github,managed,credential}=await sourceReader()
  const writeCheck=managed&&!proposalRead?godPersonalWriteStatus(readPersonal,(key,signal)=>makerGithubRead("",key,signal)):null
  let head=pinned
  if(!head){
   const ref=await github.read("/git/ref/heads/main") as {object?:{sha?:unknown}}|null
   const received=shaSchema.safeParse(ref?.object?.sha)
   if(!received.success)throw new StudioError("De repository kon niet worden geladen.",503)
   head=received.data
  }
  const tree=await github.read("/git/trees/"+head+"?recursive=1") as Tree
  if(!tree||!Array.isArray(tree.tree))throw new StudioError("De repository kon niet worden geladen.",503)
  if(tree.truncated)throw new StudioError("De repository is te groot om volledig te laden.",413)
  if(tree.tree.some(item=>item?.type==="blob"&&typeof item.path!=="string"))
   throw new StudioError("De repository kon niet worden geladen.",503)
  const write=await writeCheck
  const legacyKey=!managed&&!proposalRead&&Boolean(credential)
  return reply({head,connected:write?write==="verified":legacyKey&&!github.degraded,
   credentialStored:write?write==="unavailable"?null:write!=="none":legacyKey,
   ...(write?{personalWriteStatus:write}:{}),managedReadConnected:managed&&!github.degraded,repository:STUDIO_REPOSITORY,
   files:tree.tree.filter(item=>item?.type==="blob"&&editablePath(item.path))})
 }
 if(action==="file"){
  let path:string,ref:string
  try{path=sourcePath.parse(params.get("path"));ref=shaSchema.parse(params.get("ref"))}
  catch{return reply({error:"Ongeldige bestandsaanvraag."},400)}
  const {github}=await sourceReader()
  const data=await github.read("/contents/"+path.split("/").map(encodeURIComponent).join("/")+"?ref="+ref)
  const file=readGodSourceFile(data,path,MAX_SOURCE_BYTES)
  if(file.status==='unsupported')throw new StudioError('Dit bestand kan niet in de teksteditor worden geopend.',413)
  if(file.status==='unconfirmed')throw new StudioError('Het bronbestand kon niet volledig worden gelezen. Probeer opnieuw.',503)
  return reply({path:file.path,sha:file.sha,content:file.content})
 }
 if(action==="history"){
  const {github}=await sourceReader()
  const [commits,pulls]=await Promise.all([
   github.read("/commits?sha=main&per_page=30"),
   github.read("/pulls?state=open&per_page=100")
  ])
  const history=readGodProviderHistory(commits,pulls,STUDIO_REPOSITORY)
  if(!history)throw new StudioError("De versiegeschiedenis kon niet worden geladen.",503)
  return reply(history)
 }
 if(action==="checks"){
  let sha:string
  try{sha=shaValue(params.get("sha"))}
  catch{return reply({error:"Ongeldige bestandsaanvraag."},400)}
  const {github}=await sourceReader()
  const data=await github.read("/actions/runs?head_sha="+sha+"&per_page=100") as {workflow_runs?:unknown}
  if(!Array.isArray(data?.workflow_runs)||!readGodSourceWorkflowChecks(data.workflow_runs,sha))
   throw new StudioError("De CI-resultaten konden niet worden geladen.",503)
  const runs=data.workflow_runs.map((value:unknown)=>{
   const r=value as Record<string,unknown>
   return {id:r.id,name:r.name,path:r.path,head_sha:r.head_sha,status:r.status,
    conclusion:r.conclusion,html_url:r.html_url,run_attempt:r.run_attempt}
  })
  return reply({runs})
 }
 throw new StudioError("Onbekende actie.")
}
async function sqlRead(db:Db,token:string,request:Request){
 const selection=godSqlDiagnosticRequest(new URL(request.url).searchParams,"main")
 if(selection.kind==="invalid")throw new StudioError("Ongeldige databasecontrole.",400)
 if(selection.kind==="other-environment")throw new StudioError("Meld aan in de gekozen omgeving.",403)
 if(selection.kind==="diagnostic"){
  const received=await godSqlMetadataRead(()=>db.rpc("upt_god_sql_diagnostics",{p_token:token,p_check:selection.check}),request.signal)
  const diagnostic=received.confirmed?godSqlDiagnosticResult(received.data,selection.check):null
  if(!diagnostic)throw new StudioError("Databasecontrole tijdelijk niet beschikbaar.",503)
  return reply({environment:"main",diagnostic:{...diagnostic,mode:"managed-diagnostics",readOnly:true}})
 }
 const received=await godSqlMetadataRead(()=>db.rpc("upt_god_database_secret",{p_token:token}),request.signal)
 const status=received.confirmed?godSqlConnectionState(received.data):"unknown"
 if(status==="unknown")throw new StudioError("Databasekoppeling niet beschikbaar.",503)
 // Same original read DTO, no query execution and no private value in response.
 return reply({connected:status==="connected",environment:"main",environments:["main","production"]})
}
export async function nativeMakerStudioReadResponse(
 db:Db,request:Request,cookies:string,env:Env,path:NativeMakerStudioPath
):Promise<Response>{
 try{
  const token=await godToken(db,request,cookies,env)
  return path==="/api/god/sql"?await sqlRead(db,token,request):
   path==="/api/god/overview"?await nativeMakerOverviewResponse(db,token,request,env):
   await sourceRead(db,token,request,env)
 }catch(error){
  if(error instanceof ManagedGodGitHubError)return reply({error:error.message},503)
  return error instanceof z.ZodError?reply({error:"Ongeldige bestandsaanvraag."},400):
   (error instanceof StudioError || error instanceof GodGitHubError)?reply({error:error.message},error.status,githubRetryHeaders(error)):
   reply({error:generic},500)
 }
}
