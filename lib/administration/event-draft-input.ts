const timestamp=/^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/

function validInstant(value:string):boolean{
 const date=timestamp.exec(value)?.[1]
 if(!date)return false
 const day=new Date(date)
 return Number.isFinite(day.getTime())&&day.toISOString().slice(0,10)===date
}
const eventId=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The date control submits an instant, not a server-local date or time. */
export function administrationDraftFields(form:FormData){
 const invalid=()=>new Error('Controleer de evenementnaam, locatie, start- en eindtijd.')
 const field=(key:string)=>{
  const [value,...duplicate]=form.getAll(key)
  if(value===undefined)return ''
  if(duplicate.length||typeof value!=='string')throw invalid()
  return value.trim()
 }
 const name=field('name'),venue=field('venue'),id=field('event_id')
 const rawStart=field('start_at'),rawEnd=field('end_at')
 if(name.length<3||name.length>200||venue.length>200||
  (id&&!eventId.test(id))||!validInstant(rawStart)||!validInstant(rawEnd))
  throw invalid()
 const start=new Date(rawStart),end=new Date(rawEnd)
 if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<=start)throw invalid()
 return {
  p_event_id:id||null,p_name:name,p_start_at:start.toISOString(),
  p_end_at:end.toISOString(),p_venue:venue||null,
 }
}
