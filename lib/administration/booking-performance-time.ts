/** Blank optional time is null; malformed or timezone-less input is undefined. */
export function bookingPerformanceTime(raw:string):string|null|undefined{
 const value=raw.trim()
 if(!value)return null
 const match=/^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value)
 if(!match)return undefined
 const calendar=new Date(match[1]+'T00:00:00Z'),instant=new Date(value)
 if(!Number.isFinite(calendar.getTime())||calendar.toISOString().slice(0,10)!==match[1]||!Number.isFinite(instant.getTime()))return undefined
 return instant.toISOString()
}

/** Details can be supplied only as one complete draft edit. Omission preserves old action clients. */
export function bookingDraftDetails(form:FormData){
 const names=['agency_contact_id','performance_at','fee_amount','booking_revision'] as const
 if(names.every(name=>!form.has(name)))return null
 const [agency,performance,fee,revision]=names.map(name=>form.get(name))
 if(typeof agency!=='string'||typeof performance!=='string'||typeof fee!=='string'||typeof revision!=='string')return undefined
 const performanceAt=bookingPerformanceTime(performance)
 const amount=fee.trim()
 if(agency&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(agency)||
    performanceAt===undefined||amount&&!/^\d{1,9}(?:\.\d{1,2})?$/.test(amount)||!bookingPerformanceTime(revision))return undefined
 return {revision,values:{agency_contact_id:agency||null,performance_at:performanceAt,fee_amount:amount?Number(amount):null}}
}
