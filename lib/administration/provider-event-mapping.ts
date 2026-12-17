/** Pure validation for Eventix, SumUp and EventPay event mapping. No provider credentials are stored here. */
export type Provider='eventix'|'sumup'|'eventpay'
export type ProviderEventMapping={provider:Provider;externalEventId:string;eventId:string;enabled:boolean}
export type MappingResult={mappings:ProviderEventMapping[];errors:string[]}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const external=/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,159}$/
export type ProviderMappingRow={id:string;provider:Provider;external_event_id:string;event_id:string;enabled:boolean}

function isProviderMappingRow(value:unknown):value is ProviderMappingRow{
 if(!value||typeof value!=='object'||Array.isArray(value))return false
 const row=value as Record<string,unknown>
 return typeof row.id==='string'&&uuid.test(row.id)&&
  (row.provider==='eventix'||row.provider==='sumup'||row.provider==='eventpay')&&
  typeof row.external_event_id==='string'&&external.test(row.external_event_id)&&
  typeof row.event_id==='string'&&uuid.test(row.event_id)&&typeof row.enabled==='boolean'
}

export function readProviderMappingRows(value:unknown):ProviderMappingRow[]|null{
 if(!Array.isArray(value))return null
 const rows:ProviderMappingRow[]=[],seen=new Set<string>()
 for(const row of value){
  if(!isProviderMappingRow(row))return null
  const id=row.id.toLowerCase()
  if(seen.has(id))return null
  seen.add(id)
  rows.push(row)
 }
 return rows
}

/** Reject ambiguous mappings; never guess an internal event from a name or date. */
export function validateProviderEventMappings(input:readonly ProviderEventMapping[]):MappingResult{
 const mappings:ProviderEventMapping[]=[],errors:string[]=[]
 const seen=new Map<string,string>()
 for(let i=0;i<input.length;i++){
  const m=input[i]
  if(!m||!['eventix','sumup','eventpay'].includes(m.provider)||typeof m.externalEventId!=='string'||!external.test(m.externalEventId)||typeof m.eventId!=='string'||!uuid.test(m.eventId)||typeof m.enabled!=='boolean'){
   errors.push('Invalid provider event mapping at row '+(i+1));continue
  }
  const key=JSON.stringify([m.provider,m.externalEventId])
  if(seen.has(key)){
   errors.push('Duplicate provider event mapping at row '+(i+1));continue
  }
  seen.set(key,m.eventId)
  mappings.push({...m})
 }
 return {mappings:errors.length?[]:mappings,errors}
}
/** Unmapped or disabled external events must never be silently imported. */
export function resolveProviderEvent(provider:Provider,externalEventId:string,mappings:readonly ProviderEventMapping[]):string|null{
 const matches=mappings.filter(m=>m.enabled&&m.provider===provider&&m.externalEventId===externalEventId&&uuid.test(m.eventId))
 return matches.length===1?matches[0].eventId:null
}

export function confirmsProviderMappingCreation(value:unknown,expected:ProviderEventMapping):boolean{
 if(!value||typeof value!=='object'||Array.isArray(value))return false
 const row=value as Record<string,unknown>
 return typeof row.id==='string'&&uuid.test(row.id)&&row.provider===expected.provider&&
  row.external_event_id===expected.externalEventId&&typeof row.event_id==='string'&&
  row.event_id.toLowerCase()===expected.eventId.toLowerCase()&&row.enabled===false
}
export function confirmsProviderMappingUpdate(value:unknown,id:string,enabled:boolean):boolean{
 if(!value||typeof value!=='object'||Array.isArray(value))return false
 const row=value as Record<string,unknown>
 return typeof row.id==='string'&&uuid.test(row.id)&&row.id.toLowerCase()===id.toLowerCase()&&row.enabled===enabled
}
