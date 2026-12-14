import {parseBrusselsRosterTime,type BrusselsClockOccurrence} from './roster-local-time.ts'

const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Brussels',year:'numeric',month:'2-digit',
 day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})

export function assetMaintenanceFields(stored:string|null):{value:string;occurrence:BrusselsClockOccurrence|''}{
 const instant=stored?Date.parse(stored):NaN
 if(!Number.isFinite(instant))return {value:'',occurrence:''}
 const parts=Object.fromEntries(clock.formatToParts(instant).map(x=>[x.type,x.value]))
 const value=`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`
 try{
  const earlier=parseBrusselsRosterTime(value,'earlier').getTime()
  const later=parseBrusselsRosterTime(value,'later').getTime()
  return {value,occurrence:earlier===later?'':instant<later?'earlier':'later'}
 }catch{return {value,occurrence:''}}
}

export function assetMaintenanceTimestamp(value:FormDataEntryValue|null,occurrence:FormDataEntryValue|null):string|undefined{
 if(value===null||value==='')return undefined
 if(typeof value!=='string'||(occurrence!==null&&occurrence!==''&&occurrence!=='earlier'&&occurrence!=='later'))throw new Error('Invalid maintenance time')
 return parseBrusselsRosterTime(value,occurrence==='earlier'||occurrence==='later'?occurrence:undefined).toISOString()
}
