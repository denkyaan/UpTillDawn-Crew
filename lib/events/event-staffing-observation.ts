import {orderedPostgresJsonPeriod,postgresJsonTimestamp} from "../postgres-json-timestamp.ts"

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
type Pair={event_id:string;user_id:string}
type Availability=Pair&{response:string;setup_available:boolean|null;breakdown_available:boolean|null;queue_joined_at:string|null}
type Read<T>={data:T[]|null;error:unknown}

function observePairs<T extends Pair>({data,error}:Read<T>,valid?:(row:T)=>boolean):T[]|null{
 if(error!==null||!Array.isArray(data))return null
 const seen=new Set<string>()
 for(const row of data){
  if(!row||typeof row.event_id!=='string'||typeof row.user_id!=='string'||!uuid.test(row.event_id)||!uuid.test(row.user_id)||
    (valid&&!valid(row)))return null
  const key=row.event_id.toLowerCase()+':'+row.user_id.toLowerCase()
  if(seen.has(key))return null
  seen.add(key)
 }
 return data
}

export function observeEventMembership<T extends Pair>(read:Read<T>){
 return observePairs(read)
}
export function observeEventAvailability<T extends Availability>(read:Read<T>,expectedUser?:string){
 return observePairs(read,row=>
  (!expectedUser||row.user_id===expectedUser)&&(row.response==='can'||row.response==='cannot')&&
  (row.setup_available===null||typeof row.setup_available==='boolean')&&
  (row.breakdown_available===null||typeof row.breakdown_available==='boolean')&&
  (row.queue_joined_at===null||postgresJsonTimestamp(row.queue_joined_at)!==null))
}

const validId=(value:unknown):value is string=>typeof value==='string'&&uuid.test(value)
function exactIdentities<T extends {id:string}>({data,error}:Read<T>,valid:(row:T)=>boolean):T[]|null{
 if(error!==null||!Array.isArray(data))return null
 const ids=new Set<string>()
 for(const row of data){
  if(!row||!validId(row.id)||!valid(row))return null
  const key=row.id.toLowerCase()
  if(ids.has(key))return null
  ids.add(key)
 }
 return data
}

export function observeEventStaffingRoster<T extends {id:string;full_name:string|null;preferred_workplace_id:string|null}>(read:Read<T>){
 return exactIdentities(read,row=>
  (row.full_name===null||typeof row.full_name==='string')&&
  (row.preferred_workplace_id===null||validId(row.preferred_workplace_id)))
}

export function observeEventStaffingShifts<T extends Pair&{id:string;workplace_id:string;scheduled_start:string;scheduled_end:string;role_name:string;status:string;shift_kind:string|null;response_status:string}>(read:Read<T>){
 return exactIdentities(read,row=>
  validId(row.event_id)&&validId(row.user_id)&&validId(row.workplace_id)&&
  orderedPostgresJsonPeriod(row.scheduled_start,row.scheduled_end)&&
  typeof row.role_name==='string'&&typeof row.status==='string'&&
  ['pending','accepted','declined'].includes(row.response_status)&&
  (row.shift_kind===null||['event','setup','breakdown'].includes(row.shift_kind)))
}
