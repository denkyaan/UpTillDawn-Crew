import type {SupportedUiLocale} from '../locale-preferences'

const regional={nl:'nl-BE',fr:'fr-BE',en:'en-GB',de:'de-DE'} as const
const formats=new Map<SupportedUiLocale,Intl.DateTimeFormat>()

/** Event and shift schedules refer to the Belgian venue clock, not the viewer's device. */
export function operationalClock(value:string|number|Date,locale:SupportedUiLocale):string {
 const instant=value instanceof Date?value.getTime():typeof value==='number'?value:Date.parse(value)
 if(!Number.isFinite(instant))return '—'
 let format=formats.get(locale)
 if(!format){
  format=new Intl.DateTimeFormat(regional[locale],{dateStyle:'short',timeStyle:'medium',timeZone:'Europe/Brussels'})
  formats.set(locale,format)
 }
 return format.format(instant)
}
