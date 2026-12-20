import {postgresJsonTimestamp} from '../postgres-json-timestamp.ts'
type ShiftReceipt={id:string;user_id:string;event_id:string;workplace_id:string}
type ExpectedShift={id:string;userId:string;eventId:string}

export function isExactActiveShift(value:unknown,expected:ExpectedShift):value is ShiftReceipt{
 if(!value||typeof value!=='object'||Array.isArray(value))return false
 const row=value as Partial<ShiftReceipt>&{status?:unknown}
 return row.id===expected.id&&row.user_id===expected.userId&&row.event_id===expected.eventId&&
  typeof row.workplace_id==='string'&&Boolean(row.workplace_id.trim())&&row.status!=='cancelled'
}

/** Multiple entries for the active ID are ambiguous even if one looks usable. */
export function findScheduledActiveShift<T extends {id:string}>(shifts:readonly T[],expected:ExpectedShift):T|null{
 const matching=shifts.filter(row=>row?.id===expected.id)
 return matching.length===1&&isExactActiveShift(matching[0],expected)?matching[0]:null
}

/** Only a confirmed empty read or this operator's open session can drive work controls. */
export function isOpenWorkSessionReceipt(value:unknown,userId:string):boolean{
 if(value===null)return true
 if(!value||typeof value!=='object'||Array.isArray(value))return false
 const row=value as Record<string,unknown>
 const nonempty=(part:unknown)=>typeof part==='string'&&Boolean(part.trim())
 return row.user_id===userId&&row.ended_at===null&&nonempty(row.id)&&nonempty(row.event_id)&&
  (row.shift_id===null||nonempty(row.shift_id))&&postgresJsonTimestamp(row.started_at)!==null
}
