import {z} from 'zod'
import {comparePostgresJsonTimestamps,orderedPostgresJsonPeriod} from '../../../lib/postgres-json-timestamp.ts'

export class EventCreateFormError extends Error{
 readonly code:'event_edit_invalid'|'event_edit_dates'|'event_edit_deadline'
 constructor(code:EventCreateFormError['code']){super(code);this.code=code}
}

const timestamp=z.string().datetime({offset:true})
function optionalTime(fd:FormData,key:string){
 const value=String(fd.get(key)||'').trim()
 return value?timestamp.parse(value):null
}
function ordered(start:string|null,end:string|null){
 if(!start||!end||!orderedPostgresJsonPeriod(start,end))throw new EventCreateFormError('event_edit_dates')
 return [start,end] as const
}
const nameSchema=z.string().trim().min(1).max(200)

export function parseEventCreate(fd:FormData,actor:string,
 imported:{name?:string|null;venue?:string|null;address?:string|null;startAt?:string|null;endAt?:string|null;sourceUrl?:string|null;imageUrl?:string|null}|null,
 facebookUrl:string){
 try{
  const name=nameSchema.parse(imported?.name||fd.get('name'))
  const [start_at,end_at]=ordered(imported?.startAt||optionalTime(fd,'start_at'),imported?.endAt||optionalTime(fd,'end_at'))
  const registration_deadline=optionalTime(fd,'registration_deadline')||start_at
  const deadlineOrder=comparePostgresJsonTimestamps(registration_deadline,start_at)
  if(deadlineOrder===null)throw new EventCreateFormError('event_edit_invalid')
  if(deadlineOrder>0)throw new EventCreateFormError('event_edit_deadline')
  const capacity=String(fd.get('max_joiners')||'').trim()
  const coord=(key:string,limit:number)=>{
   const raw=imported?.address||imported?.venue?'':String(fd.get(key)||'').trim()
   return raw?z.coerce.number().min(-limit).max(limit).parse(raw):null
  }
  const latitude=coord('latitude',90),longitude=coord('longitude',180)
  if((latitude===null)!==(longitude===null))throw new EventCreateFormError('event_edit_invalid')
  return {
   name,venue:String(imported?.venue||fd.get('venue')||'').trim().slice(0,200),
   address:String(imported?.address||fd.get('address')||'').trim().slice(0,500),
   latitude,longitude,start_at,end_at,start_date:start_at,end_date:end_at,registration_deadline,
   max_joiners:capacity?z.coerce.number().int().min(1).max(10000).parse(capacity):null,
   facebook_event_url:facebookUrl?(imported?.sourceUrl||facebookUrl):null,image_url:imported?.imageUrl||null,
   checkin_radius_m:z.coerce.number().int().min(10).max(10000).parse(fd.get('radius')||100),created_by:actor,
  }
 }catch(error){if(error instanceof z.ZodError)throw new EventCreateFormError('event_edit_invalid');throw error}
}

export function parseEventDuplicate(fd:FormData){
 try{
  const [p_start,p_end]=ordered(optionalTime(fd,'start_at'),optionalTime(fd,'end_at'))
  return {p_event:z.string().uuid().parse(fd.get('event_id')),p_name:nameSchema.parse(fd.get('name')),p_start,p_end}
 }catch(error){if(error instanceof z.ZodError)throw new EventCreateFormError('event_edit_invalid');throw error}
}

export function eventRowReceipt({data,error}:{data?:{id?:unknown}|null;error:unknown}){
 return {data:data?.id,error}
}
