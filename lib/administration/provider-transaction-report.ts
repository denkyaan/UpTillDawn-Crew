import {comparePostgresJsonTimestamps,postgresJsonTimestamp} from '../postgres-json-timestamp.ts'
import {buildSalesReconciliationReport} from './sales-reconciliation-report.ts'
import type {ExternalPayment} from './sales-channel-reconciliation.ts'

export type StoredProviderTransaction={
 id:string;event_id:string;provider:string;transaction_id:string;
 category:string;sale_reference:string|null;status:string;amount_cents:number|string;
 currency:string;occurred_at:string;imported_at?:string
}
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const external=/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/
function cents(value:unknown):number{
 const raw=typeof value==='number'?String(value):value
 if(typeof raw!=='string'||!/^[1-9]\d{0,10}$/.test(raw))throw Error('Invalid transaction amount')
 const number=Number(raw)
 if(!Number.isSafeInteger(number)||number>99_999_999_999)throw Error('Unsafe transaction amount')
 return number
}
/** Database outputs are untrusted until the entire result set passes validation. */
export function decodeProviderTransactions(value:unknown):ExternalPayment[]{
 if(!Array.isArray(value)||value.length>5000)throw Error('Invalid provider report size')
 const seen=new Set<string>(),ids=new Set<string>()
 return value.map((item:unknown)=>{
  if(!item||typeof item!=='object'||Array.isArray(item))throw Error('Invalid provider report row')
  const row=item as Record<string,unknown>
  if(typeof row.id!=='string'||!uuid.test(row.id)||typeof row.event_id!=='string'||!uuid.test(row.event_id)
   ||(row.provider!=='eventix'&&row.provider!=='sumup'&&row.provider!=='eventpay')
   ||typeof row.transaction_id!=='string'||!external.test(row.transaction_id)
   ||typeof row.category!=='string'||!(row.provider==='eventpay'
     ? ['bar','merch','topups'].includes(row.category)
     : ['tickets','merch','tokens'].includes(row.category))
   ||(row.sale_reference!==null&&(typeof row.sale_reference!=='string'||!external.test(row.sale_reference)))
   ||typeof row.status!=='string'||!['paid','pending','refunded'].includes(row.status)||row.currency!=='EUR'
   ||!postgresJsonTimestamp(row.occurred_at))
   throw Error('Invalid provider transaction shape')
  const key=JSON.stringify([row.provider,row.transaction_id,row.status])
  const id=row.id.toLowerCase()
  if(seen.has(key)||ids.has(id))throw Error('Duplicate provider transaction snapshot')
  seen.add(key)
  ids.add(id)
  return {
   provider:row.provider as ExternalPayment['provider'],
   transactionId:row.transaction_id,
   eventId:row.event_id.toLowerCase(),
   category:row.category as ExternalPayment['category'],
   saleReference:row.sale_reference as string|null,
   status:row.status as ExternalPayment['status'],
   amountCents:cents(row.amount_cents),
   currency:'EUR' as const
  }
 })
}
export function reportProviderTransactions(value:unknown){
 return buildSalesReconciliationReport(decodeProviderTransactions(value))
}


// Derived only from the same authorized, complete transaction snapshot.
// Neither a recent import nor refreshing the page proves a live terminal link.
export type RecordedEventPayCoverage={
 eventId:string;count:number;lastTransactionAt:string;lastRecordedAt:string|null
}
function recordedTimestamp(value:unknown){
 const timestamp=postgresJsonTimestamp(value)
 if(!timestamp)return null
 const iso=new Date(timestamp.instant).toISOString()
 return timestamp.subMillisecond?iso.slice(0,-1)+String(timestamp.subMillisecond).padStart(3,'0')+'Z':iso
}
function latestRecordedTimestamp(previous:string|null|undefined,next:string|null){
 if(!previous||!next)return previous??next
 const order=comparePostgresJsonTimestamps(previous,next)
 return order!==null&&order>0?previous:next
}
export function eventPayRecordedCoverage(rows:readonly StoredProviderTransaction[]):RecordedEventPayCoverage[]{
 const byEvent=new Map<string,RecordedEventPayCoverage>()
 const incomplete=new Set<string>()
 for(const row of rows){
  if(row.provider!=='eventpay')continue
  const at=recordedTimestamp(row.occurred_at)
  if(!at||!uuid.test(row.event_id))throw Error('Invalid EventPay transaction timestamp or event')
  const eventId=row.event_id.toLowerCase()
  const recorded=recordedTimestamp(row.imported_at)
  if(!recorded)incomplete.add(eventId)
  const existing=byEvent.get(eventId)
  const lastTransactionAt=latestRecordedTimestamp(existing?.lastTransactionAt,at)??at
  const lastRecordedAt=latestRecordedTimestamp(existing?.lastRecordedAt,recorded)
  byEvent.set(eventId,{eventId,count:(existing?.count??0)+1,lastTransactionAt,lastRecordedAt})
 }
 return [...byEvent.values()].map(row=>incomplete.has(row.eventId)?{...row,lastRecordedAt:null}:row)
  .sort((a,b)=>a.eventId.localeCompare(b.eventId))
}
