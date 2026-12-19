import {postgresJsonTimestamp} from "../postgres-json-timestamp.ts"
import type {RecordedEventPayCoverage} from './provider-transaction-report.ts'
import type {SalesReconciliationReport} from './sales-reconciliation-report.ts'

type Overview={report:SalesReconciliationReport;transactionCount:number;eventPayRecordedCoverage:RecordedEventPayCoverage[]}
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const categories=['tickets','merch','tokens','bar','topups'] as const
const exceptionLists=['conflicts','unmatched','duplicates','pending'] as const
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)
const id=(value:unknown):value is string=>typeof value==='string'&&uuid.test(value)
const count=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0
type AmountSet=Record<(typeof categories)[number],number>
function amountSet(value:unknown):value is AmountSet{
 return object(value)&&categories.every(key=>Number.isSafeInteger(value[key]))
  &&Number.isSafeInteger(categories.slice(0,4).reduce((sum,key)=>sum+(value[key] as number),0))
}
export function readProviderTransactionOverview(value:unknown):Overview{
 if(!object(value)||!count(value.transactionCount)||!object(value.report))throw Error('Invalid provider overview')
 const {events,totals,exceptions,acceptedCount}=value.report
 if(!Array.isArray(events)||!amountSet(totals)||!object(exceptions)||!count(acceptedCount)||acceptedCount>value.transactionCount||
  !exceptionLists.every(key=>Array.isArray(exceptions[key])&&exceptions[key].every(entry=>typeof entry==='string')))
  throw Error('Invalid provider report totals or exceptions')
 // A valid HTTP response can still contain mismatched report parts. Do not
 // display an empty register or offer exports unless the same snapshot balances.
 const eventIds=new Set<string>()
 const eventTotals:AmountSet={tickets:0,merch:0,tokens:0,bar:0,topups:0}
 let accepted=0
 for(const event of events){
  if(!object(event)||!id(event.eventId)||eventIds.has(event.eventId.toLowerCase())||!amountSet(event.netCents)||
    !amountSet(event.paidCents)||!amountSet(event.refundedCents)||!count(event.acceptedTransactions)||
    event.acceptedTransactions===0)throw Error('Invalid provider event totals')
  eventIds.add(event.eventId.toLowerCase())
  accepted+=event.acceptedTransactions
  for(const category of categories){
   const net=event.netCents[category],paid=event.paidCents[category],refunded=event.refundedCents[category]
   eventTotals[category]+=net
   if(paid<0||refunded<0||net!==paid-refunded||!Number.isSafeInteger(eventTotals[category]))
    throw Error('Invalid provider event balance')
  }
 }
 if(accepted!==acceptedCount||categories.some(key=>totals[key]!==eventTotals[key])||
    value.transactionCount===0&&exceptionLists.some(key=>(exceptions[key] as unknown[]).length>0))
  throw Error('Invalid provider report balance')
 const coverage=value.eventPayRecordedCoverage
 if(!Array.isArray(coverage)||coverage.some(row=>!object(row)||!id(row.eventId)||
  !count(row.count)||row.count===0||!postgresJsonTimestamp(row.lastTransactionAt)||
  (row.lastRecordedAt!==null&&!postgresJsonTimestamp(row.lastRecordedAt)))||
  new Set(coverage.map(row=>row.eventId.toLowerCase())).size!==coverage.length||
  coverage.reduce((sum,row)=>sum+row.count,0)>value.transactionCount)
  throw Error('Invalid EventPay recording coverage')
 return value as Overview
}
