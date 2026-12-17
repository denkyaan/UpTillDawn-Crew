type IncidentActionOutcome='confirmed'|'rejected'|'unconfirmed'
const explicitRejection=new Set(['P0001','42501','22P02'])
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)

/** Both incident RPCs return void. Malformed results and transport errors
 * leave the committed state unknown and must not unlock an automatic retry. */
export function incidentActionOutcome(result:unknown):IncidentActionOutcome{
 if(!record(result)||typeof result.status!=='number'||!Number.isInteger(result.status))return 'unconfirmed'
 const {status,error,data}=result
 if(status>=200&&status<300&&error===null&&data===null)return 'confirmed'
 if(status>=400&&status<500&&status!==408&&record(error)&&typeof error.code==='string'&&explicitRejection.has(error.code))return 'rejected'
 return 'unconfirmed'
}
