export type DriverRide={id:string;task_id:string|null;user_id:string;work_session_id:string;event_id:string;ended_at:string|null;started_at:string}
export type DriverTripScope={userId:string;workSessionId:string;eventId:string;taskId:string}
export type DriverRecovery='driving'|'completed'

export function driverMayStart(status:string):boolean{
 return status==='planned'||status==='departing'
}

/** Only an exact signed ride in this work session permits status recovery.
 * An absent ride is not evidence that an unconfirmed start/stop ran. */
export function driverRecoveryStatus(scope:DriverTripScope,ride:DriverRide|null,status:string):DriverRecovery|null{
 if(!ride||ride.task_id!==scope.taskId||ride.user_id!==scope.userId||ride.work_session_id!==scope.workSessionId||ride.event_id!==scope.eventId)return null
 if(ride.ended_at===null&&driverMayStart(status))return 'driving'
 if(ride.ended_at!==null&&(status==='returning'||status==='arrived_event'))return 'completed'
 return null
}
