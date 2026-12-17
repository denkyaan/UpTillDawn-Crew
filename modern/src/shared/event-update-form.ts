import {z} from 'zod'

const instant=z.string().datetime({offset:true})
const optionalText=(form:FormData,key:string)=>String(form.get(key)??'').trim()
const coordinate=(max:number)=>z.coerce.number().min(-max).max(max)

export function parseEventUpdate(form:FormData){
 const max=optionalText(form,'max_joiners')
 const deadline=optionalText(form,'registration_deadline')
 const lat=optionalText(form,'latitude'),lon=optionalText(form,'longitude')
 const input=z.object({
  event:z.string().uuid(),
  name:z.string().trim().min(1).max(200),
  start:instant,end:instant,deadline:instant.nullable(),
  max:z.coerce.number().int().min(1).max(10000).nullable(),
  radius:z.coerce.number().int().min(10).max(10000),
  lat:coordinate(90).nullable(),lon:coordinate(180).nullable(),
 }).safeParse({
  event:form.get('event_id'),name:form.get('name'),
  start:form.get('start_at'),end:form.get('end_at'),deadline:deadline||null,
  max:max||null,radius:form.get('radius'),lat:lat||null,lon:lon||null,
 })
 if(!input.success||(input.data.lat===null)!==(input.data.lon===null))return {code:'event_edit_invalid'} as const
 const v=input.data
 if(Date.parse(v.end)<=Date.parse(v.start))return {code:'event_edit_dates'} as const
 if(v.deadline&&Date.parse(v.deadline)>Date.parse(v.start))return {code:'event_edit_deadline'} as const
 return {id:v.event,values:{
  name:v.name,venue:optionalText(form,'venue').slice(0,200),address:optionalText(form,'address').slice(0,500),
  latitude:v.lat,longitude:v.lon,start_at:v.start,end_at:v.end,start_date:v.start,end_date:v.end,
  registration_deadline:v.deadline??v.start,max_joiners:v.max,checkin_radius_m:v.radius,
 }}
}
