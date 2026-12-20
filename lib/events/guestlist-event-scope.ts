import {comparePostgresJsonTimestamps} from '../postgres-json-timestamp.ts'

const eventId=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const validId=(value:unknown):value is string=>typeof value==='string'&&eventId.test(value)
const row=(value:unknown):value is Record<string,unknown>=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value)
const nonReversedPeriod=(start:string,end:string)=>{
 const order=comparePostgresJsonTimestamps(start,end)
 return order!==null&&order<=0
}
type Result={data:unknown;error:unknown}|null
type Assignment={event_id:string}
type Shift=Assignment&{scheduled_start:string;scheduled_end:string;status:string;response_status:string}
type GuestlistEvent={id:string;name:string;status:string;start_at:string;end_at:string}

export function guestlistRequestedEvent(value:unknown){
 return validId(value)?value.toLowerCase():null
}

function completeList<T>(result:Result,parse:(value:unknown)=>T|null):T[]|null{
 if(result?.error!==null||!Array.isArray(result.data))return null
 const items:T[]=[]
 for(const raw of result.data){
  const item=parse(raw)
  if(item===null)return null
  items.push(item)
 }
 return items
}

export function observeGuestlistAssignments(result:Result):Assignment[]|null{
 return completeList(result,value=>row(value)&&validId(value.event_id)?{event_id:value.event_id.toLowerCase()}:null)
}

export function observeGuestlistShifts(result:Result):Shift[]|null{
 return completeList(result,value=>{
  if(!row(value)||!validId(value.event_id)||typeof value.scheduled_start!=='string'||typeof value.scheduled_end!=='string'||
    !nonReversedPeriod(value.scheduled_start,value.scheduled_end)||typeof value.status!=='string'||!value.status||
    typeof value.response_status!=='string'||!value.response_status)return null
  return {event_id:value.event_id.toLowerCase(),scheduled_start:value.scheduled_start,scheduled_end:value.scheduled_end,
   status:value.status,response_status:value.response_status}
 })
}

export function observeGuestlistEvents(result:Result,allowed?:ReadonlySet<string>):GuestlistEvent[]|null{
 const seen=new Set<string>()
 return completeList(result,value=>{
  if(!row(value)||!validId(value.id)||typeof value.name!=='string'||!value.name.trim()||
   typeof value.status!=='string'||!value.status.trim()||value.status==='archived'||
   typeof value.start_at!=='string'||typeof value.end_at!=='string'||!nonReversedPeriod(value.start_at,value.end_at))return null
  const id=value.id.toLowerCase()
  if(seen.has(id)||(allowed&&!allowed.has(id)))return null
  seen.add(id)
  return {id,name:value.name,status:value.status,start_at:value.start_at,end_at:value.end_at}
 })
}

export function observeGuestlistWorkplaces(result:Result):{id:string;name:string}[]|null{
 const seen=new Set<string>()
 return completeList(result,value=>{
  if(!row(value)||!validId(value.id)||typeof value.name!=='string'||!value.name.trim())return null
  const id=value.id.toLowerCase()
  if(seen.has(id))return null
  seen.add(id)
  return {id,name:value.name}
 })
}

export function observeGuestlistBackstageSetting(result:Result):{workplaceId:string|null}|null{
 if(result?.error!==null)return null
 const data=result.data
 if(data===null)return {workplaceId:null}
 if(!row(data))return null
 const id=data.backstage_workplace_id
 if(id===null)return {workplaceId:null}
 return validId(id)?{workplaceId:id.toLowerCase()}:null
}
