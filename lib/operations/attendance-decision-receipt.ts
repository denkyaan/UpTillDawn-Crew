import {postgresJsonTimestamp,samePostgresJsonTimestamp} from "../postgres-json-timestamp.ts"

type AttendanceScope={id:string;user_id:string;event_id:string;workplace_id:string|null;shift_id:string|null;requested_at:string}
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value)

export function operationalAttendanceStatus(result:unknown,expected:AttendanceScope):"pending"|"approved"|"rejected"|null{
 if(!record(result)||result.error!==null||!record(result.data))return null
 const {data}=result
 if(data.id!==expected.id||data.user_id!==expected.user_id||data.event_id!==expected.event_id||
    data.workplace_id!==expected.workplace_id||data.shift_id!==expected.shift_id||
    !samePostgresJsonTimestamp(data.requested_at,expected.requested_at))return null
 return data.status==="pending"||data.status==="approved"||data.status==="rejected"?data.status:null
}


/** An acknowledged list must still match the active event and operator. */
export function isPendingCheckoutList(value:unknown,session:{user_id:string;event_id:string}):boolean{
 if(!Array.isArray(value))return false
 const identities=new Set<string>()
 const present=(part:unknown)=>typeof part==='string'&&Boolean(part.trim())
 const optional=(part:unknown)=>part===null||present(part)
 for(const row of value){
  if(!record(row)||typeof row.id!=='string'||!row.id.trim()||identities.has(row.id)||
     row.user_id!==session.user_id||row.event_id!==session.event_id||row.status!=='pending'||
     !optional(row.shift_id)||!optional(row.work_session_id)||!optional(row.workplace_id)||
     postgresJsonTimestamp(row.requested_at)===null)return false
  identities.add(row.id)
 }
 return true
}
