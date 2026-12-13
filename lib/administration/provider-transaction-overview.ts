import type {RecordedEventPayCoverage} from './provider-transaction-report.ts'
import type {SalesReconciliationReport} from './sales-reconciliation-report.ts'

type Overview={report:SalesReconciliationReport;transactionCount:number;eventPayRecordedCoverage:RecordedEventPayCoverage[]}
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const categories=['tickets','merch','tokens','bar','topups'] as const
const exceptionLists=['conflicts','unmatched','duplicates','pending'] as const
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)
const id=(value:unknown)=>typeof value==='string'&&uuid.test(value)
const count=(value:unknown)=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0
const timestamp=(value:unknown)=>typeof value==='string'&&Number.isFinite(Date.parse(value))
function amountSet(value:unknown){
 return object(value)&&categories.every(key=>Number.isSafeInteger(value[key]))
  &&Number.isSafeInteger(categories.slice(0,4).reduce((sum,key)=>sum+(value[key] as number),0))
}
export function readProviderTransactionOverview(value:unknown):Overview{
 if(!object(value)||!count(value.transactionCount)||!object(value.report))throw Error('Invalid provider overview')
 const {events,totals,exceptions}=value.report
 if(!Array.isArray(events)||!amountSet(totals)||!object(exceptions)||
  !exceptionLists.every(key=>Array.isArray(exceptions[key])&&exceptions[key].every(entry=>typeof entry==='string')))
  throw Error('Invalid provider report totals or exceptions')
 if(events.some(event=>!object(event)||!id(event.eventId)||!amountSet(event.netCents)||
  !amountSet(event.paidCents)||!amountSet(event.refundedCents))||
  new Set(events.map(event=>event.eventId)).size!==events.length)
  throw Error('Invalid provider event totals')
 const coverage=value.eventPayRecordedCoverage
 if(!Array.isArray(coverage)||coverage.some(row=>!object(row)||!id(row.eventId)||
  !count(row.count)||row.count===0||!timestamp(row.lastTransactionAt)||
  (row.lastRecordedAt!==null&&!timestamp(row.lastRecordedAt)))||
  new Set(coverage.map(row=>row.eventId)).size!==coverage.length)
  throw Error('Invalid EventPay recording coverage')
 return value as Overview
}
