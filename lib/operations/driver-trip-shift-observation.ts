const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const knownId=(value:unknown):value is string=>typeof value==='string'&&uuid.test(value)

/** Confirm the driving shift and all references before any route lookup or task write. */
export function confirmedDriverTripShift(shift:{id?:unknown;event_id?:unknown;workplace_id?:unknown;user_id?:unknown},expectedShift:string){
 return knownId(shift.id)&&shift.id.toLowerCase()===expectedShift.toLowerCase()&&
  knownId(shift.event_id)&&knownId(shift.workplace_id)&&knownId(shift.user_id)
}

/** Match the workplace rule used by the database when opening driver time. */
export function isDriverWorkplaceName(value:unknown){
 return typeof value==='string'&&value.toLowerCase()==='driver'
}

/** A decline leaves the shift lifecycle status scheduled. */
export function driverTripShiftState(status:unknown,response:unknown):'eligible'|'ineligible'|'unavailable'{
 if(status==='cancelled'||response==='declined')return 'ineligible'
 if(typeof status!=='string'||!['scheduled','confirmed','active','completed'].includes(status)||
    (response!=='pending'&&response!=='accepted'))return 'unavailable'
 return 'eligible'
}

export function driverTripShiftEligibility(
 shift:{id?:unknown;event_id?:unknown;workplace_id?:unknown;user_id?:unknown;status?:unknown;response_status?:unknown},
 expectedShift:string,
):'eligible'|'ineligible'|'unavailable'{
 if(!confirmedDriverTripShift(shift,expectedShift))return 'ineligible'
 return driverTripShiftState(shift.status,shift.response_status)
}
