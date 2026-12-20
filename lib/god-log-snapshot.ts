import {postgresJsonTimestamp} from './postgres-json-timestamp.ts'
import {withRequestDeadline} from './request-deadline.ts'

type LogRow=Record<string,unknown>
type ErrorLog=LogRow&{id:string;error_name?:string|null;error_message:string;route:string;status:string;created_at:string}
type RecoveryLog=LogRow&{id:string;check_type:string;status:string;checked_at:string}
type AuditLog=LogRow&{id:string;action:string;entity_type:string;created_at:string}
type LogSnapshot={errors:ErrorLog[];recovery:RecoveryLog[];audit:AuditLog[]}
export type GodLogSections={ [K in keyof LogSnapshot]:LogSnapshot[K]|null }

function record(value:unknown):value is LogRow{
 return value!==null&&typeof value==='object'&&!Array.isArray(value)
}

function rows(value:unknown,limit:number,fields:readonly string[],date:string):value is LogRow[]{
 return Array.isArray(value)&&value.length<=limit&&value.every(row=>record(row)&&
  fields.every(key=>typeof row[key]==='string')&&
  postgresJsonTimestamp(row[date])!==null)
}

// A valid empty source is evidence. Null means the source was not verified.
export function parseGodLogSections(value:unknown,limit:number):GodLogSections|null{
 if(!record(value))return null
 const errors=rows(value.errors,limit,['id','route','status','error_message'],'created_at')&&
  value.errors.every(row=>row.error_name===undefined||row.error_name===null||typeof row.error_name==='string')
  ?value.errors as ErrorLog[]:null
 const recovery=rows(value.recovery,limit,['id','check_type','status'],'checked_at')?value.recovery as RecoveryLog[]:null
 const audit=rows(value.audit,limit,['id','action','entity_type'],'created_at')?value.audit as AuditLog[]:null
 return errors||recovery||audit?{errors,recovery,audit}:null
}

// Diagnostics still require a complete snapshot.
export function isGodLogSnapshot(value:unknown,limit:number):value is LogSnapshot{
 const sections=parseGodLogSections(value,limit)
 return !!sections?.errors&&!!sections.recovery&&!!sections.audit
}

export class GodLogReadError extends Error{
 readonly status:number
 constructor(message:string,status:number){super(message);this.status=status}
}
type Reply={data?:unknown;error?:unknown}
type SignedLogQuery=PromiseLike<Reply>&{
 retry?:(enabled:boolean)=>SignedLogQuery
 abortSignal?:(signal:AbortSignal)=>PromiseLike<Reply>
}

/** Prefer aborting the actual signed PostgREST read. The separate deadline
 * still releases the route when a client ignores cancellation. */
export async function godLogRpc(
 request:AbortSignal,read:()=>SignedLogQuery,ms=5000,
){
 try{
  return await withRequestDeadline(ms,signal=>{
   const query=read(),once=query.retry?.(false)??query
   return once.abortSignal?.(signal)??once
  },request)
 }catch{throw new GodLogReadError('De logfunctie van deze omgeving is nog niet beschikbaar.',503)}
}
export function requireGodLogCredential(result:Reply){
 if(!result||result.error!==null)
  throw new GodLogReadError('De databasekoppeling kon niet worden gecontroleerd. Probeer opnieuw.',503)
 const secret=result.data
 if(typeof secret!=='string'||!secret.trim())
  throw new GodLogReadError('Koppel een Supabase Management-sleutel met leestoegang tot de andere omgeving.',428)
 return secret
}
