/** Blank optional time is null; malformed or timezone-less input is undefined. */
export function bookingPerformanceTime(raw:string):string|null|undefined{
 const value=raw.trim()
 if(!value)return null
 const match=/^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.(\d{1,6}))?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value)
 if(!match||match[1].startsWith('0000-'))return undefined
 const calendar=new Date(match[1]+'T00:00:00Z'),instant=new Date(value)
 if(!Number.isFinite(calendar.getTime())||calendar.toISOString().slice(0,10)!==match[1]||!Number.isFinite(instant.getTime()))return undefined
 if(instant.getUTCFullYear()<1||instant.getUTCFullYear()>9999)return undefined
 const iso=instant.toISOString()
 // ISO conversion sets UTC and whole milliseconds. Keep any additional
 // fractional digits from the exact booking value when an unchanged draft saves.
 return match[2]?.length>3?iso.slice(0,-1)+match[2].slice(3)+'Z':iso
}

/** An optional fee must be a decimal amount in whole cents, not a number syntax. */
export function bookingCreationFee(raw:FormDataEntryValue|null):number|null|undefined{
 if(raw===null)return null
 if(typeof raw!=='string')return undefined
 const amount=raw.trim()
 if(!amount)return null
 if(!/^\d{1,9}(?:\.\d{1,2})?$/.test(amount))return undefined
 const value=Number(amount)
 return value<=999999999?value:undefined
}

/** Details can be supplied only as one complete draft edit. Omission preserves old action clients. */
export function bookingDraftDetails(form:FormData){
 const names=['agency_contact_id','performance_at','fee_amount','booking_revision'] as const
 if(names.every(name=>!form.has(name)))return null
 if(names.some(name=>form.getAll(name).length!==1))return undefined
 const [agency,performance,fee,revision]=names.map(name=>form.get(name))
 if(typeof agency!=='string'||typeof performance!=='string'||typeof revision!=='string')return undefined
 const performanceAt=bookingPerformanceTime(performance)
 const amount=bookingCreationFee(fee)
 if(agency&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(agency)||
    performanceAt===undefined||amount===undefined||!bookingPerformanceTime(revision))return undefined
 return {revision,values:{agency_contact_id:agency.toLowerCase()||null,performance_at:performanceAt,fee_amount:amount}}
}

/** The existing follow-up field displays UTC to the minute. Do not rewrite an unchanged timestamp. */
export function bookingFollowUpUpdate(raw:FormDataEntryValue|null,current:string|null,now:number,closed:boolean):{follow_up_at?:string|null}|undefined{
 if(closed)return {follow_up_at:null}
 if(raw===null)return {}
 if(typeof raw!=='string')return undefined
 const value=raw.trim()
 if(!value)return current?{follow_up_at:null}:{}
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))return undefined
 const parsed=bookingPerformanceTime(value+'Z'), existing=current&&bookingPerformanceTime(current)
 if(!parsed)return undefined
 if(existing?.slice(0,16)===value)return {}
 return Date.parse(parsed)<now-60000?undefined:{follow_up_at:parsed}
}

/** Blank text clears a note; an omitted field leaves the saved note untouched. */
export function bookingNoteFields(form:FormData){
 const out:{rider_notes?:string|null;internal_notes?:string|null}={}
 for(const field of ['rider_notes','internal_notes'] as const){
  const values=form.getAll(field)
  if(values.length===0)continue
  if(values.length!==1||typeof values[0]!=='string')return null
  const value=values[0].trim()
  if(value.length>5000)return null
  out[field]=value||null
 }
 return out
}
