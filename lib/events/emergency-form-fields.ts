const controls=['event_id','emergency_number','first_aid_contact','security_contact','assembly_point','procedure'] as const

/** An ambiguous form must not overwrite previously confirmed emergency contacts. */
export function parseEmergencyForm(form:FormData){
 const fields=new Map<string,string>()
 for(const name of controls){
  const values=form.getAll(name)
  if(values.length===0)continue
  if(values.length!==1||typeof values[0]!=='string')return null
  fields.set(name,name==='event_id'?values[0]:values[0].trim())
 }
 const event=fields.get('event_id')??'',phone=fields.get('emergency_number')??''
 const optional=(key:string,max:number)=>fields.get(key)?.slice(0,max)||undefined
 return {
  p_event:event,p_emergency_number:phone,
  p_first_aid_contact:optional('first_aid_contact',300),
  p_security_contact:optional('security_contact',300),
  p_assembly_point:optional('assembly_point',500),
  p_procedure:optional('procedure',5000),
 }
}
