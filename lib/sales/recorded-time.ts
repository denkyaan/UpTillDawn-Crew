import {comparePostgresJsonTimestamps,postgresJsonTimestamp} from '../postgres-json-timestamp.ts'
const offsetFormat=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Brussels',timeZoneName:'longOffset'})
export const salesLocalTimeColumn='Datum/tijd (Brussel)'
export const salesUtcTimeColumn='Oorspronkelijk tijdstip (UTC)'

export function salesInstant(value:unknown):Date|null{
 const recorded=postgresJsonTimestamp(value)
 return recorded?new Date(recorded.instant):null
}

/** XLSX date cells have no timezone. Encode the Brussels wall clock as the
 * serial date and keep the original UTC timestamp in a separate text cell. */
export function salesExportTime(value:unknown):{wallClock:Date;utc:string}|null{
 const recorded=postgresJsonTimestamp(value)
 if(!recorded)return null
 const date=new Date(recorded.instant)
 const offset=offsetFormat.formatToParts(date).find(part=>part.type==='timeZoneName')?.value
 const parts=offset?.match(/^GMT([+-])(\d{2}):(\d{2})$/)
 if(!parts&&offset!=='GMT')return null
 const minutes=parts?(parts[1]==='-'?-1:1)*(Number(parts[2])*60+Number(parts[3])):0
 const iso=date.toISOString()
 const utc=recorded.subMillisecond?iso.slice(0,-1)+String(recorded.subMillisecond).padStart(3,'0')+'Z':iso
 return {wallClock:new Date(recorded.instant+minutes*60_000),utc}
}

// UTC text keeps the original precision, but timestamps with unequal
// fractional lengths cannot be ordered correctly as strings.
export function salesExportPeriod(startAt:unknown,endAt:unknown){
 const order=comparePostgresJsonTimestamps(startAt,endAt)
 if(order===null||order>0)return null
 const start=salesExportTime(startAt),end=salesExportTime(endAt)
 return start&&end?{start,end}:null
}
