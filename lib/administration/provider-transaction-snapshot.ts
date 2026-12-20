import {postgresJsonTimestamp} from '../postgres-json-timestamp.ts'
import {withRequestDeadline} from '../request-deadline.ts'
import type {StoredProviderTransaction} from './provider-transaction-report.ts'

const limit=5000
const pageSize=500
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const fields='id,event_id,provider,transaction_id,category,sale_reference,status,amount_cents,currency,occurred_at,imported_at'
type SnapshotPage={
 data:ReadonlyArray<{id:unknown;occurred_at?:unknown}>|null
 error:unknown
 count:number|null
}
type SnapshotRead<T>=PromiseLike<T>&{
 retry?:(enabled:false)=>SnapshotRead<T>
 abortSignal?:(signal:AbortSignal)=>PromiseLike<T>
}
type SnapshotOrder={
 order(column:'occurred_at'|'id',options:{ascending:false}):SnapshotOrder
 range(from:number,to:number):SnapshotRead<SnapshotPage>
}
// Shared between runtimes. Their adapters retain their own Supabase dependency.
type SnapshotClient={
 from(table:'admin_provider_transactions'):{
  select(selection:typeof fields,options:{count:'exact'}):SnapshotOrder
 }
}

/**
 * The signed PostgREST API can cap individual responses below our report
 * ceiling. Check the visible count on every bounded page and reject partial
 * or drifting results rather than producing a misleading finance export.
 * Provider transactions are append-only for signed users.
 */
export async function readProviderTransactionSnapshot(db:SnapshotClient,options:{signal?:AbortSignal;timeoutMs?:number}={}):Promise<StoredProviderTransaction[]|null>{
 try{return await withRequestDeadline(options.timeoutMs??6000,signal=>readSnapshot(db,signal),options.signal)}
 catch{return null}
}

async function readSnapshot(db:SnapshotClient,signal:AbortSignal):Promise<StoredProviderTransaction[]|null>{
 const rows:StoredProviderTransaction[]=[]
 const ids=new Set<string>()
 let previous:{id:string;time:ReturnType<typeof postgresJsonTimestamp>}|null=null
 let expected:number|null=null
 let offset=0
 do{
  signal.throwIfAborted()
  const query=db.from('admin_provider_transactions')
   .select(fields,{count:'exact'})
   .order('occurred_at',{ascending:false}).order('id',{ascending:false})
   .range(offset,offset+pageSize-1)
  const once=query.retry?.(false)??query
  const {data,error,count}=await (once.abortSignal?.(signal)??once)
  signal.throwIfAborted()
  if(error||!Array.isArray(data)||count===null||!Number.isSafeInteger(count)||count<0||count>limit)return null
  if(expected===null)expected=count
  if(count!==expected||data.length!==Math.min(pageSize,expected-offset))return null
  for(const row of data){
   if(typeof row?.id!=='string'||!uuid.test(row.id))return null
   const id=row.id.toLowerCase()
   if(ids.has(id))return null
   const time=postgresJsonTimestamp(row.occurred_at)
   // PostgREST sorts by timestamp then UUID. A same-count receipt can still
   // mix pages from different views; do not export an observed order reversal.
   // The report decoder remains responsible for invalid timestamp errors.
   if(previous?.time&&time){
    const comparison=time.instant-previous.time.instant||time.subMillisecond-previous.time.subMillisecond
    if(comparison>0||(comparison===0&&id>previous.id))return null
   }
   previous={id,time}
   ids.add(id)
   rows.push(row as StoredProviderTransaction)
  }
  offset+=pageSize
 }while(offset<expected)
 return rows
}
