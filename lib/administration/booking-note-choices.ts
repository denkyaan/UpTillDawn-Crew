import {isBookingNotesStatus} from './booking-notes-status.ts'

export const bookingNoteChoicesPageSize=25
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export type BookingNoteChoice={id:string;artist_name:string;status:string}

export function normalizeBookingNoteId(value:unknown){
 return typeof value==='string'&&uuid.test(value)?value.toLowerCase():null
}

/** The selector sends one decimal page and one optional literal search term. */
export function readBookingNoteSearch(params:URLSearchParams){
 if(params.getAll('page').length>1||params.getAll('search').length>1)return null
 const rawPage=params.get('page')??'0'
 if(!/^\d{1,4}$/.test(rawPage))return null
 const page=Number(rawPage),search=(params.get('search')??'').trim()
 if(page>1000||search.length>80)return null
 const term=search.replace(/[%,_*\\]/g,'').trim()
 return search&&!term?null:{page,term}
}

/** Do not expose a partial or internally contradictory page in the booking selector. */
export function readBookingNoteChoiceRows(value:unknown,limit:number):BookingNoteChoice[]|null{
 if(!Array.isArray(value)||value.length>limit)return null
 const rows:BookingNoteChoice[]=[]
 const ids=new Set<string>()
 for(const entry of value){
  if(!entry||typeof entry!=='object'||Array.isArray(entry))return null
  const {id,artist_name,status}=entry as Record<string,unknown>
  const key=normalizeBookingNoteId(id)
  if(!key||typeof artist_name!=='string'||!artist_name.trim()||
   !isBookingNotesStatus(status)||status==='cancelled')return null
  if(ids.has(key))return null
  ids.add(key)
  rows.push({id:key,artist_name,status})
 }
 return rows
}

export function readBookingNoteChoices(value:unknown,expectedPage:number){
 if(!value||typeof value!=='object'||Array.isArray(value))return null
 const {bookings,hasMore,page}=value as Record<string,unknown>
 if(page!==expectedPage||typeof hasMore!=='boolean')return null
 const rows=readBookingNoteChoiceRows(bookings,bookingNoteChoicesPageSize)
 return rows&&(!hasMore||rows.length===bookingNoteChoicesPageSize)?{rows,hasMore}:null
}
