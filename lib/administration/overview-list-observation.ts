function row(value:unknown):value is Record<string,unknown>{
 return Boolean(value)&&typeof value==='object'&&!Array.isArray(value)
}
function text(value:unknown):value is string{
 return typeof value==='string'&&value.trim().length>0
}
function date(value:unknown):value is string{
 return typeof value==='string'&&Number.isFinite(Date.parse(value))
}

export type OverviewEvent={id:string;name:string;start_at:string;status:string}
export type OverviewAutomation={completed_at:string;error_code:string|null}
export type OverviewLabel={user_id:string;crew_name:string|null;event_id:string;event_name:string|null}

export function confirmOverviewEvents(value:unknown,error:unknown):OverviewEvent[]|null{
 if(error||!Array.isArray(value))return null
 const ids=new Set<string>()
 for(const entry of value){
  if(!row(entry)||!text(entry.id)||!text(entry.name)||!date(entry.start_at)||!text(entry.status)||ids.has(entry.id))return null
  ids.add(entry.id)
 }
 return value
}
export function confirmOverviewAutomations(value:unknown,error:unknown):OverviewAutomation[]|null{
 if(error||!Array.isArray(value)||value.length>1)return null
 if(value.some(entry=>!row(entry)||!date(entry.completed_at)||(entry.error_code!==null&&!text(entry.error_code))))return null
 return value
}
export function confirmOverviewLabels(value:unknown,error:unknown):OverviewLabel[]|null{
 if(error||!Array.isArray(value)||value.some(entry=>!row(entry)||!text(entry.user_id)||!text(entry.event_id)||(entry.crew_name!==null&&typeof entry.crew_name!=='string')||(entry.event_name!==null&&typeof entry.event_name!=='string')))return null
 return value
}
