export type GuestlistEntry={
 id:string;event_id:string;name:string;entry_type:'artist'|'guest'
 spots_total:number;spots_checked_in:number;notes:string|null;source:string
 source_document_name:string|null;last_checked_in_at:string|null;arrival_notified_at:string|null
}
const guestlistTypeCopy={
 nl:{artist:'Artiest',guest:'Gast'},
 en:{artist:'Artist',guest:'Guest'},
 fr:{artist:'Artiste',guest:'Invité'},
 de:{artist:'Künstler',guest:'Gast'},
} as const
export function guestlistTypeLabel(type:GuestlistEntry['entry_type'],locale:keyof typeof guestlistTypeCopy){
 return guestlistTypeCopy[locale][type]
}
const searchKey=(value:string)=>value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim()
export function guestlistMatchesQuery(entry:Pick<GuestlistEntry,'name'|'notes'|'entry_type'>,query:string,locale:keyof typeof guestlistTypeCopy){
 const needle=searchKey(query)
 return !needle||[entry.name,entry.notes??'',guestlistTypeLabel(entry.entry_type,locale),entry.entry_type==='artist'?'artiest':'guest']
  .some(value=>searchKey(value).includes(needle))
}
export type GuestlistFilter='all'|'artist'|'guest'|'open'|'complete'
export function guestlistDisplayRows(entries:GuestlistEntry[],editors:ReadonlySet<string>,filter:GuestlistFilter,query:string,locale:keyof typeof guestlistTypeCopy){
 return entries.flatMap(entry=>{
  const complete=entry.spots_checked_in>=entry.spots_total
  const matches=(filter==='all'||filter===entry.entry_type||filter===(complete?'complete':'open'))
   &&guestlistMatchesQuery(entry,query,locale)
  return matches||editors.has(entry.id)?[{entry,complete,matches}]:[]
 }).sort((a,b)=>Number(a.complete)-Number(b.complete)||
  Number(a.entry.entry_type==='guest')-Number(b.entry.entry_type==='guest')||
  a.entry.name.localeCompare(b.entry.name,locale))
}
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export function guestlistCounts(checked:unknown,total:unknown){
 return typeof checked==='number'&&typeof total==='number'&&Number.isInteger(checked)&&Number.isInteger(total)&&
   total>=1&&total<=100&&checked>=0&&checked<=total?{checked,total}:null
}
const textOrNull=(value:unknown):value is string|null=>typeof value==='string'||value===null

export function guestlistEntryObservation(value:unknown,eventId:string):GuestlistEntry|null{
 if(!value||typeof value!=='object')return null
 const {id,event_id,name,entry_type,spots_total,spots_checked_in,notes,source,source_document_name,
  last_checked_in_at,arrival_notified_at,is_active}=value as Record<string,unknown>
 if(typeof id!=='string'||!uuid.test(id)||event_id!==eventId||typeof name!=='string'||!name.trim()||
  (entry_type!=='artist'&&entry_type!=='guest')||typeof source!=='string'||
  !textOrNull(notes)||!textOrNull(source_document_name)||!textOrNull(last_checked_in_at)||!textOrNull(arrival_notified_at)||
  is_active===false)return null
 const count=guestlistCounts(spots_checked_in,spots_total)
 if(!count)return null
 return {id,event_id:eventId,name,entry_type,spots_total:count.total,spots_checked_in:count.checked,
  notes,source,source_document_name,last_checked_in_at,arrival_notified_at}
}

export function guestlistEntryList(value:unknown,eventId:string):GuestlistEntry[]|null{
 if(!Array.isArray(value))return null
 const entries:GuestlistEntry[]=[],ids=new Set<string>()
 for(const item of value){
  const entry=guestlistEntryObservation(item,eventId)
  if(!entry||ids.has(entry.id.toLowerCase()))return null
  ids.add(entry.id.toLowerCase())
  entries.push(entry)
 }
 return entries
}

/** An exact response count distinguishes a complete list from truncated rows. */
export function guestlistSnapshot(data:unknown,eventId:string,count:unknown){
 const entries=guestlistEntryList(data,eventId)
 return entries&&entries.length===count?entries:null
}
