import {ADMINISTRATION_TIMESHEET_STATUSES} from './timesheet-filters.ts'

export const reportTimesheetSampleSize=100
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const statuses=new Set<string>(ADMINISTRATION_TIMESHEET_STATUSES)

/** A repeated or incomplete receipt cannot establish a trusted sample count. */
export function confirmedReportTimesheetCount(reply:{data?:unknown;error?:unknown}|null){
 if(reply?.error!==null||!Array.isArray(reply.data)||reply.data.length>reportTimesheetSampleSize)return null
 const ids=new Set<string>()
 for(const row of reply.data){
  if(!row||typeof row.id!=='string'||!uuid.test(row.id)||typeof row.status!=='string'||!statuses.has(row.status))return null
  const id=row.id.toLowerCase()
  if(ids.has(id))return null
  ids.add(id)
 }
 return ids.size
}
