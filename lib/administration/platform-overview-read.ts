import {withRequestDeadline} from '../request-deadline.ts'

type Read<T>=(signal:AbortSignal)=>PromiseLike<{data:T|null;error:unknown}>
function platformObject(value:unknown):value is Record<string,unknown>{
 return value!==null&&typeof value==='object'&&!Array.isArray(value)
}

export async function readPlatformRows<T>(read:Read<T[]>,ms=6500){
 try{
  const {data,error}=await withRequestDeadline(ms,read)
  if(error===null&&Array.isArray(data)&&data.every(platformObject))return {data,error:false}
 }catch{/* Leave the other workspace panels usable. */}
 return {data:null,error:true}
}

export async function readPlatformRecovery<T>(read:Read<T>){
 try{
  const {data,error}=await withRequestDeadline(6500,read)
  if(error===null&&platformObject(data)&&data.physicalRestoreProofRequired===true&&
   typeof data.physicalRestoreProof==='string'&&platformObject(data.objectives))return {data,error:false}
 }catch{/* Recovery data must be confirmed before display. */}
 return {data:null,error:true}
}

const counters=['active_sessions','active_breaks','open_incidents','pending_checkins','pending_checkouts','offline_pending','offline_failed','offline_stale'] as const
export function platformReleaseSnapshot<T extends {checked_at:string;latest_migration_version:string|null}&Record<typeof counters[number],number>>(data:readonly T[]|null){
 if(!data||data.length!==1)return null
 const [row]=data
 if(!platformObject(row)||typeof row.checked_at!=='string'||!Number.isFinite(Date.parse(row.checked_at))||
  typeof row.latest_migration_version!=='string'||!/^[0-9]{14}$/.test(row.latest_migration_version)||
  !counters.every(key=>Number.isSafeInteger(row[key])&&row[key]>=0))return null
 return row
}
