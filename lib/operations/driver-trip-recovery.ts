export type DriverRide={id:string;task_id:string|null;user_id:string;work_session_id:string;event_id:string;ended_at:string|null;started_at:string}
export type DriverTripScope={userId:string;workSessionId:string;eventId:string;taskId:string}
export type DriverRecovery='driving'|'completed'

export function driverMayStart(status:string):boolean{
 return status==='planned'||status==='departing'
}

/** Incomplete or contradictory ride data does not prove either phase. */
export function driverRidePhase(scope:DriverTripScope,ride:DriverRide|null):'active'|'closed'|null{
 if(!ride||ride.task_id!==scope.taskId||ride.user_id!==scope.userId||ride.work_session_id!==scope.workSessionId||ride.event_id!==scope.eventId)return null
 const started=typeof ride.started_at==='string'?Date.parse(ride.started_at):NaN
 if(!Number.isFinite(started))return null
 if(ride.ended_at===null)return 'active'
 const ended=typeof ride.ended_at==='string'?Date.parse(ride.ended_at):NaN
 return Number.isFinite(ended)&&ended>=started?'closed':null
}

/** Only an exact signed ride in this work session permits status recovery. */
export function driverRecoveryStatus(scope:DriverTripScope,ride:DriverRide|null,status:string):DriverRecovery|null{
 const phase=driverRidePhase(scope,ride)
 if(phase==='active'&&driverMayStart(status))return 'driving'
 if(phase==='closed'&&(status==='returning'||status==='arrived_event'))return 'completed'
 return null
}
