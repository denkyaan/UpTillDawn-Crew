import {withRequestDeadline} from '../request-deadline.ts'

export const ticketMappingFields='id,provider,external_event_id,event_id,enabled'
type Scope={mappingId:string;provider:string;externalEventId:string;eventId:string}
type Result={data:unknown;error:unknown}
const sameId=(value:unknown,expected:string)=>typeof value==='string'&&value.toLowerCase()===expected.toLowerCase()

/** Treat a malformed read as unconfirmed before opening the write path. */
export async function observeTicketMapping(scope:Scope,read:(signal:AbortSignal)=>PromiseLike<Result>,parent?:AbortSignal){
 let response:Result
 try{response=await withRequestDeadline(5_000,read,parent)}
 catch{return 'mapping_unavailable'}
 if(response?.error!==null)return 'mapping_unavailable'
 const mapping=response.data
 if(!mapping||typeof mapping!=='object'||Array.isArray(mapping))return 'mapping_inactive_or_mismatch'
 const row=mapping as Record<string,unknown>
 if(row.enabled!==true||!sameId(row.id,scope.mappingId)||!sameId(row.event_id,scope.eventId)||
  row.provider!==scope.provider||row.external_event_id!==scope.externalEventId)return 'mapping_inactive_or_mismatch'
 return 'confirmed'
}
