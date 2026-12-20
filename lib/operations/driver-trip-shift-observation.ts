const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const knownId=(value:unknown):value is string=>typeof value==='string'&&uuid.test(value)

/** Confirm the driving shift and all references before any route lookup or task write. */
export function confirmedDriverTripShift(shift:{id?:unknown;event_id?:unknown;workplace_id?:unknown;user_id?:unknown},expectedShift:string){
 return knownId(shift.id)&&shift.id.toLowerCase()===expectedShift.toLowerCase()&&
  knownId(shift.event_id)&&knownId(shift.workplace_id)&&knownId(shift.user_id)
}
