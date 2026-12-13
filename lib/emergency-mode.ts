export interface EmergencyInformation {
  eventName: string
  eventAddress: string
  emergencyNumber: string
  firstAidContact?: string | null
  securityContact?: string | null
  responsibleContact?: string | null
  assemblyPoint?: string | null
  procedure?: string | null
  updatedAt: number
}

/** Return one unambiguous dial string, never join multiple contacts into one call. */
export function emergencyDialNumber(value:unknown):string|null {
  if(typeof value!=='string'||value.length>40)return null
  const raw=value.trim()
  if(/^\d{2,15}$/.test(raw))return raw
  // Formatted full numbers start with an international or domestic prefix.
  // Optional international trunk prefixes need correction, not silent removal.
  if(!/^(?:\+|0|\(0\d+\))[0-9 .()\-]+$/.test(raw)||/^\+.*\(0\)/.test(raw))return null
  const compact=raw.replace(/\((\d+)\)/g,'$1').replace(/[ .\-]/g,'')
  return /^(?:\+[1-9]\d{6,14}|0\d{6,14})$/.test(compact)?compact:null
}

export function emergencyInformationIsUsable(info: EmergencyInformation): boolean {
  return Boolean(info.eventName.trim() && info.eventAddress.trim() && emergencyDialNumber(info.emergencyNumber))
}

export function emergencyCacheKey(eventId: string): string {
  return `uptilldawn:emergency:${eventId}`
}
