import {comparePostgresJsonTimestamps,orderedPostgresJsonPeriod} from "../postgres-json-timestamp.ts"

/** Mirror the scheduled response window; authoritative actions still recheck current shift data. */
export function shiftResponseWindow(shift:{scheduledStart:string;scheduledEnd:string;status:string},now:string){
 if(shift.status==='cancelled'||!orderedPostgresJsonPeriod(shift.scheduledStart,shift.scheduledEnd))
  return {canConfirm:false,canChange:false}
 const fromStart=comparePostgresJsonTimestamps(now,shift.scheduledStart)
 const fromEnd=comparePostgresJsonTimestamps(now,shift.scheduledEnd)
 return {canConfirm:fromEnd!==null&&fromEnd<=0,canChange:fromStart!==null&&fromStart<0}
}
