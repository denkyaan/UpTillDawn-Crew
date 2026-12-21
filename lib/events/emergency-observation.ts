import type {Tables} from '../../types/crew-database'
import {postgresJsonTimestamp} from '../postgres-json-timestamp.ts'

type EmergencyRow=Pick<Tables<'event_emergency_information'>,
 'event_id'|'emergency_number'|'first_aid_contact'|'security_contact'|'assembly_point'|'procedure'|'updated_at'>

const id=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const contacts=['first_aid_contact','security_contact','assembly_point','procedure'] as const
const nullableText=(value:unknown)=>value===null||typeof value==='string'

function isEmergencyRow(value:unknown):value is EmergencyRow{
 if(!value||typeof value!=='object')return false
 const row=value as Record<string,unknown>
 return typeof row.event_id==='string'&&id.test(row.event_id)&&
  typeof row.emergency_number==='string'&&row.emergency_number.trim().length>=2&&
  postgresJsonTimestamp(row.updated_at)!==null&&
  contacts.every(field=>nullableText(row[field]))
}

export function observeEventEmergencyRead({data,error}:{data:unknown;error:unknown}){
 if(error!==null||!Array.isArray(data))return null
 const byEvent=new Map<string,EmergencyRow>()
 for(const row of data){
  if(!isEmergencyRow(row)||byEvent.has(row.event_id.toLowerCase()))return null
  byEvent.set(row.event_id.toLowerCase(),row)
 }
 return byEvent
}
