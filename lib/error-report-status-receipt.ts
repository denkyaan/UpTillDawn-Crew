import {postgresJsonTimestamp} from './postgres-json-timestamp.ts'

const statuses=['reported','processing','auto_resolved','needs_maker','maker_working','resolved','failed','dismissed'] as const
type Status=typeof statuses[number]
const reportUuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const row=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)
function timestamp(value:unknown):number|null{
 const parsed=postgresJsonTimestamp(value)
 if(!parsed)return null
 // Preserve PostgreSQL microsecond order even within a single JS millisecond.
 const micros=parsed.instant*1000+parsed.subMillisecond
 return Number.isSafeInteger(micros)?micros:null
}
export function acceptedErrorReportId(httpStatus:number,payload:unknown):string|null{
 return httpStatus===202&&row(payload)&&payload.ok===true&&
  typeof payload.id==='string'&&reportUuid.test(payload.id)?payload.id.toLowerCase():null
}
export function errorReportStatusReceipt(value:unknown,expectedId:string){
 if(!row(value)||typeof value.id!=='string'||value.id.toLowerCase()!==expectedId)return null
 if(!statuses.includes(value.status as Status))return null
 const status=value.status as Status
 const updatedAt=timestamp(value.updated_at)
 if(updatedAt===null)return null
 if(status==='resolved'||status==='auto_resolved'){
  const resolvedAt=timestamp(value.resolved_at)
  if(resolvedAt===null||resolvedAt>updatedAt||value.maker_action_required===true)return null
 }
 return {
  status,updatedAt,outcome:status==='resolved'||status==='auto_resolved'?'resolved' as const:
   status==='dismissed'?'dismissed' as const:status==='failed'||status==='needs_maker'?'unresolved' as const:null,
  reload:status==='failed'&&value.auto_action==='reload',
  manual:value.maker_action_required===true,
 }
}
