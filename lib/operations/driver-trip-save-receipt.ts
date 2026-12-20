import {samePostgresJsonTimestamp} from '../postgres-json-timestamp.ts'
import {withRequestDeadline} from '../request-deadline.ts'

export type DriverTripProof={
 task_id:string;direction:'pickup'|'dropoff';guestlist_entry_id:string|null
 scheduled_at:string;notify_at:string;estimated_drive_minutes:number;expected_km:number
}
type Result={data?:unknown;error?:unknown}
const rejectedCodes=new Set(['P0001','22023','23503','23514','42501'])
function explicitlyRejected(value:unknown){
 return !!value&&typeof value==='object'&&'code' in value&&typeof value.code==='string'&&rejectedCodes.has(value.code)
}
function matchesDriverTripProof(value:unknown,expected:DriverTripProof){
 if(!value||typeof value!=='object'||Array.isArray(value))return false
 const row=value as Record<string,unknown>
 return row.task_id===expected.task_id&&row.direction===expected.direction&&row.guestlist_entry_id===expected.guestlist_entry_id&&
  samePostgresJsonTimestamp(row.scheduled_at,expected.scheduled_at)&&
  samePostgresJsonTimestamp(row.notify_at,expected.notify_at)&&
  row.estimated_drive_minutes===expected.estimated_drive_minutes&&
  (typeof row.expected_km==='number'||typeof row.expected_km==='string'&&row.expected_km.trim()!=='')&&
  Number(row.expected_km)===expected.expected_km
}

export const driverTripSaveCopy={
 nl:'Opslag niet bevestigd. Controleer Taken vóór je opnieuw probeert.',
 fr:'Enregistrement non confirmé. Vérifiez les tâches avant de réessayer.',
 en:'Save unconfirmed. Check Tasks before retrying.',
 de:'Speichern nicht bestätigt. Prüfe die Aufgaben vor einem neuen Versuch.',
} as const

/** One write, then one bounded read on ambiguity. A transport failure never
 * proves the details were not saved, so callers may only clean up on rejection. */
export async function confirmDriverTripSave(
 expected:DriverTripProof,write:(signal:AbortSignal)=>PromiseLike<Result>,read:(signal:AbortSignal)=>PromiseLike<Result>,
 writeMs=8_000,readMs=6_000,parent?:AbortSignal,
):Promise<'saved'|'rejected'|'unconfirmed'>{
 try{
  const result=await withRequestDeadline(writeMs,write,parent)
  if(result?.error===null&&result.data===null)return 'saved'
  if(explicitlyRejected(result?.error))return 'rejected'
 }catch{/* The completed write may have lost its response. */}
 try{
  const result=await withRequestDeadline(readMs,read,parent)
  if(result?.error===null&&matchesDriverTripProof(result.data,expected))return 'saved'
 }catch{/* Leave the task intact when the check is unavailable. */}
 return 'unconfirmed'
}
