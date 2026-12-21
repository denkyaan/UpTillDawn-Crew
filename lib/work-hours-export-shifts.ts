import type {TimeSegment} from './crew-time.ts'

type Session={id?:unknown;shift_id?:unknown;user_id?:unknown;event_id?:unknown}
type Shift={id?:unknown;user_id?:unknown;event_id?:unknown;workplace_id?:unknown;status?:unknown;response_status?:unknown;scheduled_start?:unknown;scheduled_end?:unknown}
function interval(shift:Shift){
 const start=Date.parse(String(shift.scheduled_start??'')),end=Date.parse(String(shift.scheduled_end??''))
 return Number.isFinite(start)&&Number.isFinite(end)&&end>start?{start,end}:null
}
const key=(user:unknown,event:unknown,place:unknown)=>JSON.stringify([user,event,place])

/** Use a work session's own assignment, even when it started early or late.
 * After a workplace transfer there is no direct shift reference for that part
 * of the session. Use only a unique active roster match for that segment. */
export function workHoursExportShifts<S extends Shift>(sessions:readonly Session[],shifts:readonly S[]){
 const byId=new Map<unknown,S>(),byWorkplace=new Map<string,Array<{shift:S;start:number;end:number}>>()
 for(const shift of shifts){
  if(typeof shift.id==='string'&&shift.id)byId.set(shift.id,shift)
  // A declined invitation leaves its lifecycle status scheduled. It is not
  // evidence for a segment that is not directly linked to the invitation.
  if(shift.status==='cancelled'||shift.response_status==='declined')continue
  const slot=interval(shift)
  if(!slot)continue
  const scope=key(shift.user_id,shift.event_id,shift.workplace_id??null)
  const list=byWorkplace.get(scope)
  if(list)list.push({shift,...slot})
  else byWorkplace.set(scope,[{shift,...slot}])
 }
 const sessionsById=new Map(sessions.map(s=>[s.id,s]))
 const direct=(session:Session|undefined)=>{
  const shift=byId.get(session?.shift_id)
  return session&&shift?.user_id===session.user_id&&shift?.event_id===session.event_id?shift:undefined
 }
 return {
  startingWorkplace(session:Session){const id=direct(session)?.workplace_id;return typeof id==='string'?id:null},
  forSegment(row:Pick<TimeSegment,'sessionId'|'userId'|'eventId'|'workplaceId'|'start'>):S|undefined{
   const linked=direct(sessionsById.get(row.sessionId))
   if(linked&&linked.user_id===row.userId&&linked.event_id===row.eventId&&(linked.workplace_id??null)===row.workplaceId&&interval(linked))return linked
   const candidates=(byWorkplace.get(key(row.userId,row.eventId,row.workplaceId))??[]).filter(s=>s.start<=row.start&&s.end>row.start)
   return candidates.length===1?candidates[0].shift:undefined
  },
 }
}
