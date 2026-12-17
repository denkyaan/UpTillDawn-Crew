import {z} from 'zod'
import {godLogRpc,GodLogReadError,parseGodLogSections,requireGodLogCredential} from '@/lib/god-log-snapshot'
import {authorizeStudio,StudioError,studioFailure,studioResponse} from '@/lib/god-studio-server'
import {godBoundedJson} from '@/lib/god-github-read'
import {withRequestDeadline} from '@/lib/request-deadline'
import {GOD_ENVIRONMENTS,currentGodEnvironment} from '@/lib/god-mode-environments'

type Target='main'|'production'
const schema=z.object({
 limit:z.coerce.number().int().min(1).max(100).default(50),
 environment:z.enum(['main','production']).optional(),
})

async function queryManagement(credential:string,project:string,query:string,request:AbortSignal):Promise<unknown[]>{
 return withRequestDeadline(10000,async signal=>{
  const response=await fetch('https://api.supabase.com/v1/projects/'+project+'/database/query',{
   method:'POST',
   headers:{'Authorization':'Bearer '+credential,'Content-Type':'application/json'},
   body:JSON.stringify({query,read_only:true}),
   cache:'no-store',redirect:'manual',signal,
  })
  if(!response.ok)throw new StudioError('De geselecteerde omgeving kan haar logs niet delen. Controleer de Supabase Management-koppeling.',503)
  const payload=await godBoundedJson(response,1_000_000).catch(()=>null)
  if(!Array.isArray(payload))throw new StudioError('De externe logs hebben een onverwacht formaat.',502)
  return payload
 },request).catch(error=>{
  if(error instanceof StudioError)throw error
  throw new GodLogReadError('De logfunctie van deze omgeving is nog niet beschikbaar.',503)
 })
}

export async function GET(request:Request){
 try{
  const {client,token}=await withRequestDeadline(5000,()=>authorizeStudio(request),request.signal).catch(error=>{
   if(error instanceof StudioError)throw error
   throw new GodLogReadError('De logfunctie van deze omgeving is nog niet beschikbaar.',503)
  })
  const {limit,environment}=schema.parse(Object.fromEntries(new URL(request.url).searchParams))
  const own=currentGodEnvironment(process.env.NEXT_PUBLIC_SUPABASE_URL)
  if(!own)throw new StudioError('Onbekende God Mode-omgeving.',503)
  const target:Target=environment||own
  if(target===own){
   const {data,error}=await godLogRpc(request.signal,()=>client.rpc('upt_god_maker_log_snapshot',{p_token:token,p_limit:limit}))
   if(error!==null)throw new StudioError('De logfunctie van deze omgeving is nog niet beschikbaar.',503)
   const logs=parseGodLogSections(data,limit)
  if(!logs)throw new StudioError('Onvolledige logregistratie.',503)
  return studioResponse({logs,environment:target,source:'authenticated environment'})
  }
  // Cross-environment diagnostics require the Maker's existing private
  // Supabase Management connection. NEVER reuse the current project's JWT.
  const secret=requireGodLogCredential(await godLogRpc(request.signal,
   ()=>client.rpc('upt_god_database_secret',{p_token:token})))
  const project=GOD_ENVIRONMENTS[target].supabaseProject
  const queries=[
   'select id,error_name,error_message,route,status,ai_severity,maker_action_required,reported_count,created_at,updated_at from public.user_error_reports order by created_at desc limit '+limit,
   'select id,check_type,status,checked_at from public.recovery_checks order by checked_at desc limit '+limit,
   'select id,action,entity_type,created_at from public.upt_audit_logs order by created_at desc limit '+limit,
  ]
  const results=await Promise.allSettled(queries.map(query=>queryManagement(secret,project,query,request.signal)))
  const [errors,recovery,audit]=results.map(result=>result.status==='fulfilled'?result.value:null)
  const logs=parseGodLogSections({errors,recovery,audit},limit)
  if(!logs){
   const failure=results.find(result=>result.status==='rejected')
   if(failure?.status==='rejected')throw failure.reason
   throw new StudioError('Onvolledige logregistratie.',502)
  }
  return studioResponse({logs,environment:target,source:'management read-only'})
 }catch(error){
  if(error instanceof z.ZodError)return studioResponse({error:'Ongeldige logaanvraag.'},400)
  if(error instanceof GodLogReadError)return studioResponse({error:error.message},error.status)
  return studioFailure(error)
 }
}
