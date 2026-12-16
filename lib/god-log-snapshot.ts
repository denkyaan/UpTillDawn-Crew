import {withRequestDeadline} from './request-deadline.ts'

type LogRow=Record<string,unknown>
type LogSnapshot={errors:LogRow[];recovery:LogRow[];audit:LogRow[]}

function record(value:unknown):value is LogRow{
 return value!==null&&typeof value==='object'&&!Array.isArray(value)
}

function rows(value:unknown,limit:number,fields:readonly string[],date:string):value is LogRow[]{
 return Array.isArray(value)&&value.length<=limit&&value.every(row=>record(row)&&
  fields.every(key=>typeof row[key]==='string')&&
  typeof row[date]==='string'&&Number.isFinite(Date.parse(row[date])))
}

// Empty sources must be explicitly present. Never turn a partial result into an empty log.
export function isGodLogSnapshot(value:unknown,limit:number):value is LogSnapshot{
 return record(value)&&
  rows(value.errors,limit,['id','route','status','error_message'],'created_at')&&
  rows(value.recovery,limit,['id','check_type','status'],'checked_at')&&
  rows(value.audit,limit,['id','action','entity_type'],'created_at')
}

export class GodLogReadError extends Error{
 readonly status:number
 constructor(message:string,status:number){super(message);this.status=status}
}
type Reply={data?:unknown;error?:unknown}

/** Prefer aborting the actual signed PostgREST read. The separate deadline
 * still releases the route when a client ignores cancellation. */
export async function godLogRpc(
 request:AbortSignal,read:()=>PromiseLike<Reply>&{abortSignal?:(signal:AbortSignal)=>PromiseLike<Reply>},ms=5000,
){
 try{
  return await withRequestDeadline(ms,signal=>{
   const query=read()
   return typeof query.abortSignal==='function'?query.abortSignal(signal):query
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
