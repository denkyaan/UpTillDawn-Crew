const explicitOffset=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/
const offsetFormat=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Brussels',timeZoneName:'longOffset'})
export const salesLocalTimeColumn='Datum/tijd (Brussel)'
export const salesUtcTimeColumn='Oorspronkelijk tijdstip (UTC)'

export function salesInstant(value:unknown):Date|null{
 if(typeof value!=='string'||!explicitOffset.test(value))return null
 const dt=new Date(value)
 return Number.isFinite(dt.getTime())?dt:null
}

/** XLSX date cells have no timezone. Encode the Brussels wall clock as the
 * serial date and keep the original UTC timestamp in a separate text cell. */
export function salesExportTime(value:unknown):{wallClock:Date;utc:string}|null{
 const date=salesInstant(value)
 if(!date)return null
 const offset=offsetFormat.formatToParts(date).find(part=>part.type==='timeZoneName')?.value
 const parts=offset?.match(/^GMT([+-])(\d{2}):(\d{2})$/)
 if(!parts&&offset!=='GMT')return null
 const minutes=parts?(parts[1]==='-'?-1:1)*(Number(parts[2])*60+Number(parts[3])):0
 return {wallClock:new Date(date.getTime()+minutes*60_000),utc:date.toISOString()}
}
