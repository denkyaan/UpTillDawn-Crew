import {eventArtistId} from '../events/event-artist-workspace.ts'
import {postgresJsonTimestamp} from '../postgres-json-timestamp.ts'

export const bookingNoteHistoryLimit=10

/** History is optional, but never present malformed or out-of-scope rows as confirmed. */
export function confirmedBookingNoteHistory(data:unknown,bookingId:string){
 if(!Array.isArray(data)||data.length>bookingNoteHistoryLimit)return null
 const seen=new Set<string>()
 const rows=[]
 for(const value of data){
  if(!value||typeof value!=='object'||Array.isArray(value))return null
  const row:Record<string,unknown>=value
  const id=eventArtistId(row.id)
  if(!id||seen.has(id)||row.booking_id!==bookingId.toLowerCase())return null
  const actor=row.actor_id===null?null:eventArtistId(row.actor_id)
  if(row.actor_id!==null&&!actor)return null
  const when=postgresJsonTimestamp(row.changed_at)
  if(!when)return null
  const before=row.previous_length,after=row.new_length
  if(typeof before!=='number'||!Number.isSafeInteger(before)||before<0||
     typeof after!=='number'||!Number.isSafeInteger(after)||after<0)return null
  seen.add(id)
  rows.push({id,booking_id:bookingId.toLowerCase(),actor_id:actor,changed_at:when.value,previous_length:before,new_length:after})
 }
 return rows
}
