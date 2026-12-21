import {ADMINISTRATION_TIMESHEET_STATUSES} from '../administration/timesheet-filters.ts'
import {postgresJsonTimestamp} from '../postgres-json-timestamp.ts'

type Sheet={id:string;event_id:string;user_id:string;status:string;rejection_reason:string|null;updated_at:string}
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const isId=(value:unknown):value is string=>typeof value==='string'&&uuid.test(value)
const statuses=new Set<string>(ADMINISTRATION_TIMESHEET_STATUSES)

/** Present or mutate a timesheet only from a confirmed, single-event read. */
export function observeEventTimesheets<T extends Sheet>(rows:T[]|null,eventId:string,ownUserId?:string):T[]|null{
 if(!Array.isArray(rows))return null
 const members=new Set<string>(),ids=new Set<string>()
 const observed=[]
 for(const row of rows){
  if(!isId(row?.id)||!isId(row.user_id)||row.event_id!==eventId||
     (ownUserId!==undefined&&row.user_id!==ownUserId)||!statuses.has(row.status)||
     (row.rejection_reason!==null&&typeof row.rejection_reason!=='string'))return null
  const member=row.user_id.toLowerCase(),id=row.id.toLowerCase()
  if(members.has(member)||ids.has(id))return null
  const timestamp=postgresJsonTimestamp(row.updated_at)
  if(!timestamp)return null
  members.add(member)
  ids.add(id)
  observed.push({row,timestamp})
 }
 return observed.sort((a,b)=>b.timestamp.instant-a.timestamp.instant||
  b.timestamp.subMillisecond-a.timestamp.subMillisecond||a.row.id.localeCompare(b.row.id,'en')).map(({row})=>row)
}
