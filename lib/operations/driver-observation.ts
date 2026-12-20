import {comparePostgresJsonTimestamps,postgresJsonTimestamp} from '../postgres-json-timestamp.ts'

type Read<T>={data:T|null;error:unknown}|null
import type {DriverRide} from './driver-trip-recovery.ts'
type Scope={user_id:string;id:string;event_id:string}
const hasText=(value:unknown):value is string=>typeof value==='string'&&value.trim().length>0
const statuses=new Set(['planned','departing','driving','at_passenger','returning','arrived_event','completed'])

function ownRide(ride:unknown,scope:Scope):ride is DriverRide&{task_id:string}{
 if(!ride||typeof ride!=='object'||Array.isArray(ride))return false
 const row=ride as Partial<DriverRide>
 return hasText(row.id)&&hasText(row.task_id)&&row.user_id===scope.user_id&&
  row.work_session_id===scope.id&&row.event_id===scope.event_id&&postgresJsonTimestamp(row.started_at)!==null
}

export function observeActiveDriverRide<T extends DriverRide>(read:Read<T>,scope:Scope){
 if(read?.error!==null)return {available:false,ride:null}
 if(read.data===null)return {available:true,ride:null}
 return ownRide(read.data,scope)&&read.data.ended_at===null?{available:true,ride:read.data}:{available:false,ride:null}
}

function observedDriverRows<T>(read:Read<readonly T[]>,key:(row:T)=>string,valid:(row:T)=>boolean){
 if(read?.error!==null||!Array.isArray(read.data))return null
 const ids=new Set<string>()
 for(const row of read.data){
  if(!row||typeof row!=='object'||Array.isArray(row)||!valid(row)||ids.has(key(row)))return null
  ids.add(key(row))
 }
 return read.data
}

export function observeDriverAssignments<T extends {task_id:string}>(read:Read<readonly T[]>){
 return observedDriverRows(read,row=>row.task_id,row=>hasText(row.task_id))
}

export function observeDriverTasks<T extends {task_id:string;status:string}>(read:Read<T[]>,assigned:ReadonlySet<string>){
 return observedDriverRows(read,row=>row.task_id,row=>assigned.has(row.task_id)&&statuses.has(row.status))
}

export function observeEndedDriverRides<T extends DriverRide>(read:Read<T[]>,scope:Scope,recoverable:ReadonlySet<string>){
 return observedDriverRows(read,row=>row.id,row=>{
  if(!ownRide(row,scope)||!recoverable.has(row.task_id))return false
  const order=comparePostgresJsonTimestamps(row.started_at,row.ended_at)
  return order!==null&&order<=0
 })
}
