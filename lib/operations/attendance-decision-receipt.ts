import {samePostgresJsonTimestamp} from "../postgres-json-timestamp.ts"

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
