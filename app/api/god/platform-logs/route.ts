import {readGodObservabilityReply,platformLogTimestamp} from '@/lib/god-observability-log-read'
import {godLogRpc,GodLogReadError} from '@/lib/god-log-snapshot'
import {z} from 'zod'
import {authorizeStudio,StudioError,studioFailure,studioResponse} from '@/lib/god-studio-server'
import {GOD_ENVIRONMENTS,currentGodEnvironment} from '@/lib/god-mode-environments'

const schema=z.object({
 environment:z.enum(['main','production']),
 limit:z.coerce.number().int().min(1).max(100).default(50),
})
type PlatformLog={timestamp:string;source:string;message:string}
const sources=new Set(['postgres_logs','edge_logs','auth_logs','postgrest_logs','realtime_logs','storage_logs','pgbouncer_logs','auth_audit_logs','function_edge_logs'])

export async function GET(request:Request){
 try{
  const {client,token}=await authorizeStudio(request)
  const input=schema.parse(Object.fromEntries(new URL(request.url).searchParams))
  const own=currentGodEnvironment(process.env.NEXT_PUBLIC_SUPABASE_URL)
  if(!own)throw new StudioError('De Maker-omgeving is niet herkend.',503)
  // Never forward an environment JWT to another Supabase project; only
  // the separately stored private Management API token can read platform logs.
  const {data:secret,error:secretError}=await godLogRpc(request.signal,
   ()=>client.rpc('upt_god_database_secret',{p_token:token}))
  if(secretError)throw new StudioError('De databasekoppeling kon niet worden gecontroleerd. Probeer opnieuw.',503)
  if(typeof secret!=='string'||!secret.trim())
   throw new StudioError('Koppel een Supabase Management API-token met analytics:read onder Koppelingen om platformlogs te bekijken.',428)

  const now=new Date()
  const from=new Date(now.getTime()-60*60*1000)
  const statement='select timestamp,source,event_message from logs order by timestamp desc limit '+input.limit
  const query=new URLSearchParams({
   sql:statement,iso_timestamp_start:from.toISOString(),iso_timestamp_end:now.toISOString(),
  })
  const project=GOD_ENVIRONMENTS[input.environment].supabaseProject
  const reply=await readGodObservabilityReply('https://api.supabase.com/v1/projects/'+project+'/analytics/endpoints/logs?'+query,{
   method:'GET',headers:{Authorization:'Bearer '+secret},
  },request.signal,20_000)
  if(reply.kind==='unavailable')throw new StudioError('Supabase-platformlogs zijn momenteel niet beschikbaar.',503)
  if(reply.kind==='invalid')throw new StudioError('De externe logs hebben een onverwacht formaat.',502)
  if(reply.kind==='http'){
   if(reply.status===401||reply.status===403)
    throw new StudioError('De Supabase Management API-token mist analytics:read of toegang tot dit project.',403)
   throw new StudioError('Supabase-platformlogs zijn momenteel niet beschikbaar ('+reply.status+').',503)
  }
  const payload=reply.data as {result?:unknown;error?:string}|null
  if(payload?.error||!Array.isArray(payload?.result))
   throw new StudioError('De platformlogzoekopdracht gaf geen geldige gegevens terug.',502)
  const logs:PlatformLog[]=payload.result.slice(0,input.limit).flatMap(value=>{
   if(!value||typeof value!=='object')return []
   const row=value as {timestamp?:unknown;source?:unknown;event_message?:unknown}
   if(!platformLogTimestamp(row.timestamp)||typeof row.source!=='string'||!sources.has(row.source))return []
   const message=typeof row.event_message==='string'?row.event_message.slice(0,1800):''
   return [{timestamp:row.timestamp,source:row.source,message}]
  })
  if(payload.result.length&&!logs.length)
   throw new StudioError('De platformlogzoekopdracht gaf geen geldige gegevens terug.',502)
  return studioResponse({environment:input.environment,source:'supabase-management',readOnly:true,windowMinutes:60,logs})
 }catch(error){
  if(error instanceof z.ZodError)return studioResponse({error:'Ongeldige platformlogaanvraag.'},400)
  if(error instanceof GodLogReadError)return studioResponse({error:error.message},error.status)
  return studioFailure(error)
 }
}
