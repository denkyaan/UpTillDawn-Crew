import {postgresJsonTimestamp,samePostgresJsonTimestamp} from "../postgres-json-timestamp.ts"

type Scope={id:string;user_id:string;shift_id:string;work_session_id:string;requested_start:string;scheduled_start:string}
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value)

export function earlyReviewStatus(result:unknown,review:Scope):"pending"|"closed"|"unavailable"{
 if(!record(result)||result.error!==null||!record(result.data))return "unavailable"
 const {data}=result
 if(data.id!==review.id||data.user_id!==review.user_id||data.shift_id!==review.shift_id||
    data.work_session_id!==review.work_session_id||
    !samePostgresJsonTimestamp(data.requested_start,review.requested_start)||
    !samePostgresJsonTimestamp(data.scheduled_start,review.scheduled_start))return "unavailable"
 if(data.status==="pending"&&data.adjusted_start===null)return "pending"
 if((data.status==="approved"&&data.adjusted_start===null)||
    (data.status==="adjusted"&&postgresJsonTimestamp(data.adjusted_start)!==null))return "closed"
 return "unavailable"
}

export function earlyReviewWrite(result:unknown,expectedId:string):"confirmed"|"invalidRange"|"unconfirmed"{
 if(!record(result))return "unconfirmed"
 if(result.error===null&&result.data===expectedId)return "confirmed"
 const {error}=result
 if(record(error)&&error.code==="P0001"&&
    (error.message==="Ongeldige gecorrigeerde starttijd."||error.message==="Starttijd kan niet na de eindtijd liggen."))return "invalidRange"
 return "unconfirmed"
}
