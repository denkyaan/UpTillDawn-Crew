import {confirmGodCredentialWrite} from '@/lib/god-credential-write'
import {withRequestDeadline} from '@/lib/request-deadline'
import {readStrictJson} from '@/lib/strict-json-body'
import {GOD_SQL_CREDENTIAL_UNCONFIRMED,confirmedGodSqlCredentialProbe,godSqlConnectionState,godSqlDiagnosticRequest,godSqlDiagnosticResult,godSqlMetadataRead} from '@/lib/god-managed-sql'
import {z} from 'zod'
import {authorizeStudio,studioBody,studioFailure,studioResponse,StudioError} from '@/lib/god-studio-server'
import {GOD_ENVIRONMENTS,requiredGodEnvironment} from '@/lib/god-mode-environments'

const environment=z.enum(['main','production'])
type Target=z.infer<typeof environment>
const unconfirmedCredential=()=>studioResponse({
 error:'De SQL-sleutelwijziging is niet bevestigd. Vernieuw eerst de status.',
 code:GOD_SQL_CREDENTIAL_UNCONFIRMED,
},503)
async function queryDatabase(credential:string,query:string,readOnly:boolean,target:Target,probeSignal?:AbortSignal){
 const project=GOD_ENVIRONMENTS[target].supabaseProject
 const response=await fetch(`https://api.supabase.com/v1/projects/${project}/database/query`,{
  method:'POST',headers:{Authorization:`Bearer ${credential}`,'Content-Type':'application/json'},
  body:JSON.stringify({query,read_only:readOnly}),cache:'no-store',redirect:'manual',signal:probeSignal??AbortSignal.timeout(30000),
 })
 if(!response.ok){
  if(probeSignal)throw new StudioError('De databasecontrole met deze sleutel kon niet worden bevestigd.',response.status===401||response.status===403?400:503)
  const data=await response.json().catch(()=>null)
  throw new StudioError(response.status===401||response.status===403
   ?'De Supabase-beheersleutel heeft geen databasebevoegdheid in deze omgeving.'
   :`SQL mislukt: ${String(data?.message||data?.error||response.status).slice(0,1200)}`,400)
 }
 try{return probeSignal?await readStrictJson(response,4096,{signal:probeSignal,timeoutMs:18_000}):await response.json() as unknown}
 catch{throw new StudioError('SQL-resultaat kon niet worden bevestigd.',502)}
}
export async function GET(request:Request){
 try{
  const project=requiredGodEnvironment(process.env.NEXT_PUBLIC_SUPABASE_URL)
  const {client,token}=await authorizeStudio(request)
  const selection=godSqlDiagnosticRequest(new URL(request.url).searchParams,project.id)
  if(selection.kind==='invalid')throw new StudioError('Ongeldige databasecontrole.',400)
  if(selection.kind==='other-environment')throw new StudioError('Meld aan in de gekozen omgeving.',403)
  if(selection.kind==='diagnostic'){
   const received=await godSqlMetadataRead(signal=>client.rpc('upt_god_sql_diagnostics',{p_token:token,p_check:selection.check}).retry(false).abortSignal(signal),request.signal)
   const diagnostic=received.confirmed?godSqlDiagnosticResult(received.data,selection.check):null
   if(!diagnostic)throw new StudioError('Databasecontrole tijdelijk niet beschikbaar.',503)
   return studioResponse({environment:project.id,diagnostic:{...diagnostic,mode:'managed-diagnostics',readOnly:true}})
  }
  const received=await godSqlMetadataRead(signal=>client.rpc('upt_god_database_secret',{p_token:token}).retry(false).abortSignal(signal),request.signal)
  const status=received.confirmed?godSqlConnectionState(received.data):'unknown'
  if(status==='unknown')throw new StudioError('Databasekoppeling niet beschikbaar.',503)
  return studioResponse({connected:status==='connected',environment:project.id,environments:['main','production']})
 }catch(error){return studioFailure(error)}
}
export async function POST(request:Request){
 try{
  const project=requiredGodEnvironment(process.env.NEXT_PUBLIC_SUPABASE_URL)
  const {client,token}=await authorizeStudio(request)
  const body=z.discriminatedUnion('action',[
   z.object({action:z.literal('connect'),credential:z.string().trim().min(20).max(500)}).strict(),
   z.object({action:z.literal('query'),query:z.string().trim().min(1).max(100000),
    write:z.boolean(),environment:environment.optional(),productionConfirmation:z.string().optional()}).strict(),
   z.object({action:z.literal('disconnect')}).strict(),
  ]).parse(await studioBody(request))
  if(body.action==='connect'){
   const probed=await withRequestDeadline(18_000,signal=>queryDatabase(
    body.credential,'select current_database() as database',true,project.id,signal,
   ),request.signal)
   if(!confirmedGodSqlCredentialProbe(probed))throw new StudioError('Databasecontrole niet bevestigd.',503)
   const saved=await confirmGodCredentialWrite(request.signal,signal=>client.rpc('upt_god_database_connect',{
    p_token:token,p_secret:body.credential,
   }).retry(false).abortSignal(signal))
   if(!saved)return unconfirmedCredential()
   return studioResponse({ok:true,environment:project.id})
  }
  if(body.action==='disconnect'){
   const removed=await confirmGodCredentialWrite(request.signal,signal=>client.rpc('upt_god_database_disconnect',{
    p_token:token,
   }).retry(false).abortSignal(signal))
   if(!removed)return unconfirmedCredential()
   return studioResponse({ok:true,environment:project.id})
  }
  const target=body.environment||project.id
  if(body.write&&target!==project.id)
   throw new StudioError('Schrijfopdrachten moeten vanuit de apart aangemelde omgeving zelf gebeuren.',403)
  if(body.write&&project.id==='production'&&body.productionConfirmation!=='PRODUCTION')
   throw new StudioError('Typ PRODUCTION om deze specifieke live wijziging expliciet te bevestigen.',403)
  if(body.write&&project.id==='production'&&target!=='production')
   throw new StudioError('Geen externe productiewijzigingen toegestaan.',403)
  const {data:credential,error}=await client.rpc('upt_god_database_secret',{p_token:token})
  if(error||!credential)throw new StudioError('Koppel een Supabase Management API-token in Koppelingen.',428)
  return studioResponse({
   environment:target,
   data:await queryDatabase(credential,body.query,!body.write,target),
  })
 }catch(error){
  if(error instanceof z.ZodError)return studioResponse({error:'Ongeldige SQL-aanvraag.'},400)
  return studioFailure(error)
 }
}
