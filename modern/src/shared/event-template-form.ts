import {z} from 'zod'

const eventId=z.string().uuid()
const text=z.string().trim().min(1).max(200)
const instant=z.string().datetime({offset:true})
const sections=['workplaces','briefing','tasks','checklists','inventory'] as const
const optional=(fd:FormData,key:string,max:number)=>String(fd.get(key)||'').trim().slice(0,max)||undefined
export type EventTemplateError='event_template_invalid'|'event_template_sections'|'event_template_dates'
export class EventTemplateFormError extends Error{
 constructor(code:EventTemplateError){super(code,{cause:code});this.code=code}
 readonly code:EventTemplateError
}

export function parseTemplateCapture(fd:FormData){
 const input=z.object({p_event:eventId,p_name:text}).safeParse({p_event:fd.get('event_id'),p_name:fd.get('template_name')})
 if(!input.success)throw new EventTemplateFormError('event_template_invalid')
 const selected=sections.filter(section=>fd.get('section_'+section)==='on')
 if(!selected.length)throw new EventTemplateFormError('event_template_sections')
 return {...input.data,p_sections:selected}
}
export function parseTemplateApply(fd:FormData){
 const input=z.object({p_template:eventId,p_name:text}).safeParse({p_template:fd.get('template_id'),p_name:fd.get('name')})
 if(!input.success)throw new EventTemplateFormError('event_template_invalid')
 const start=instant.safeParse(fd.get('start_at')),end=instant.safeParse(fd.get('end_at'))
 if(!start.success||!end.success||Date.parse(end.data)<=Date.parse(start.data))throw new EventTemplateFormError('event_template_dates')
 return {...input.data,p_start:start.data,p_end:end.data,p_venue:optional(fd,'venue',200),p_address:optional(fd,'address',500)}
}
