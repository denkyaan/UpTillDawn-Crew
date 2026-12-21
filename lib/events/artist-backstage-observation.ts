import {postgresJsonTimestamp} from '../postgres-json-timestamp.ts'

export type ArtistChecklistRow={
 guestlist_entry_id:string
 event_id:string
 drinks:string|null
 hospitality_notes:string|null
 drinks_ready:boolean
 artist_received:boolean
 drinks_ready_at:string|null
 artist_received_at:string|null
}
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const nullableText=(value:unknown)=>value===null||typeof value==='string'
// Realtime sends PostgreSQL timestamptz text; PostgREST sends ISO JSON.
const nullableTime=(value:unknown)=>value===null||(typeof value==='string'&&
 postgresJsonTimestamp(value.replace(' ','T').replace(/([+-]\d{2})$/,'$1:00'))!==null)

export function isArtistBackstageChecklistRow(value:unknown,eventId:string):value is ArtistChecklistRow{
 if(value===null||typeof value!=='object'||Array.isArray(value))return false
 const row=value as Record<string,unknown>
 return row.event_id===eventId&&typeof row.guestlist_entry_id==='string'&&uuid.test(row.guestlist_entry_id)&&
  typeof row.drinks_ready==='boolean'&&typeof row.artist_received==='boolean'&&
  nullableText(row.drinks)&&nullableText(row.hospitality_notes)&&
  nullableTime(row.drinks_ready_at)&&nullableTime(row.artist_received_at)
}

/** The first render and a later refresh must agree on what was actually checked. */
export function observeArtistBackstageChecklist(value:unknown,eventId:string):ArtistChecklistRow[]|null{
 if(!Array.isArray(value))return null
 const seen=new Set<string>(),rows:ArtistChecklistRow[]=[]
 for(const row of value){
  if(!isArtistBackstageChecklistRow(row,eventId))return null
  const key=row.guestlist_entry_id.toLowerCase()
  if(seen.has(key))return null
  seen.add(key)
  rows.push(row)
 }
 return rows
}
