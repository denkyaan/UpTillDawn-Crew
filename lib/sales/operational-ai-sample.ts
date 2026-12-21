import {postgresJsonTimestamp} from '../postgres-json-timestamp.ts'
import {checkedLegacySale,validLegacyRegister} from './revenue-summary.ts'

// This limited, signed source is separate from the own-register, EventPay,
// and physical cash ledgers. It can never establish an event-wide total.
export const operationalSalesLimit=500
export const operationalRegisterLimit=100
export const operationalSalesFields='id,event_id,workplace_id,sale_category,quantity,unit_price_cents,total_cents,payment_method,transaction_type,created_at'
export const operationalRegisterFields='event_id,workplace_id,opening_cash_cents'

type Bucket={eventId:string;net:number;cash:number;card:number;merch:number;tokens:number}
type Opening={event_id:string;workplace_id:string;opening_cash_cents:number}
function record(value:unknown):value is Record<string,unknown>{
 return !!value&&typeof value==='object'&&!Array.isArray(value)
}

export function operationalSalesSample(data:unknown,error:unknown,eventId?:string):Bucket[]|null{
 if(error||!Array.isArray(data)||data.length>operationalSalesLimit)return null
 const ids=new Set<unknown>()
 const buckets=new Map<string,Bucket>()
 for(const row of data){
  if(!record(row)||typeof row.event_id!=='string'||!row.event_id||
     !postgresJsonTimestamp(row.created_at)||ids.has(row.id))return null
  const cents=checkedLegacySale(row,eventId??row.event_id,null,false)
  if(cents===null)return null
  ids.add(row.id)
  const bucket=buckets.get(row.event_id)??{eventId:row.event_id,net:0,cash:0,card:0,merch:0,tokens:0}
  const amount=row.transaction_type==='refund'?-cents:cents
  bucket.net+=amount
  bucket[row.payment_method==='cash'?'cash':'card']+=amount
  bucket[row.sale_category==='token'?'tokens':'merch']+=amount
  buckets.set(row.event_id,bucket)
 }
 return [...buckets.values()]
}

export function operationalRegisterSample(data:unknown,error:unknown,eventId?:string):Opening[]|null{
 if(error||!Array.isArray(data)||data.length>operationalRegisterLimit)return null
 const seen=new Set<string>(),rows:Opening[]=[]
 for(const row of data){
  if(!record(row)||typeof row.event_id!=='string'||!row.event_id||!validLegacyRegister(row,eventId??row.event_id))return null
  const key=JSON.stringify([row.event_id,row.workplace_id])
  if(seen.has(key))return null
  seen.add(key)
  rows.push({event_id:row.event_id,workplace_id:row.workplace_id as string,opening_cash_cents:row.opening_cash_cents as number})
 }
 return rows
}

export const operationalSalesClassification='Only legacy sales samples in EUR cents; tokens use the registered token category, refunds are negative. Excludes own-register, EventPay and physical cash counts. A null sample is unavailable, an empty sample is not a confirmed total.'
