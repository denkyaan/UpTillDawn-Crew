import {postgresJsonTimestamp} from './postgres-json-timestamp.ts'

export type TimeSession={id:string;user_id:string;event_id:string;started_at:string;ended_at:string|null;workplace_id:string|null}
export type TimeBreak={work_session_id:string;started_at:string;ended_at:string|null}
export type Transition={work_session_id:string;to_workplace_id:string;confirmed_at:string}
export type TimeSegment={sessionId:string;userId:string;eventId:string;workplaceId:string|null;start:number;end:number;grossSeconds:number;regularBreakSeconds:number;excessBreakSeconds:number;netSeconds:number}
export function allocateTime(sessions:TimeSession[],breaks:TimeBreak[],transitions:Transition[],now:number):TimeSegment[]{
 if(!Number.isFinite(now)||now<0)throw new Error('Invalid allocation clock')
 const rows:TimeSegment[]=[];const allowance=new Map<string,number>(),previousEnd=new Map<string,number>()
 const sessionBounds=new Map<string,{start:number;end:number}>()
 const breakRanges=new Map<string,[number,number][]>(),points=new Map<string,{at:number;workplace:string}[]>()
 // Keep exact comparisons with integer microseconds relative to the
 // allocation clock; public segment timestamps still use epoch milliseconds.
 const origin=Math.trunc(now)
 const date=(value:string)=>{
  if(typeof value!=='string')return NaN
  const withSeconds=value.replace(/^(\d{4}-\d\d-\d\dT\d\d:\d\d)(Z|[+-]\d\d:\d\d)$/,'$1:00$2')
  const persisted=postgresJsonTimestamp(withSeconds)
  if(!persisted)return NaN
  const instant=(persisted.instant-origin)*1000+persisted.subMillisecond
  return Number.isSafeInteger(instant)?instant:NaN
 }
 const endTime=(value:string|null)=>value===null?Math.round((now-origin)*1000):date(value)
 for(const session of sessions){
  if(!session.id?.trim()||!session.user_id?.trim()||!session.event_id?.trim()||sessionBounds.has(session.id))throw new Error('Invalid or duplicate work session identity')
  const start=date(session.started_at),end=endTime(session.ended_at)
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<start)throw new Error('Invalid work interval')
  sessionBounds.set(session.id,{start,end})
 }
 for(const entry of breaks){
  const id=entry.work_session_id,begin=date(entry.started_at),finish=endTime(entry.ended_at)
  const bounds=sessionBounds.get(id)
  if(!bounds||!Number.isFinite(begin)||!Number.isFinite(finish)||finish<=begin||begin<bounds.start||finish>bounds.end)throw new Error('Invalid break interval')
  const ranges=breakRanges.get(id)
  if(ranges)ranges.push([begin,finish]);else breakRanges.set(id,[[begin,finish]])
 }
 const transitionTimes=new Set<string>()
 for(const entry of transitions){
  const id=entry.work_session_id,bounds=sessionBounds.get(id),at=date(entry.confirmed_at),workplace=entry.to_workplace_id
  if(!bounds||!workplace?.trim()||!Number.isFinite(at)||at<bounds.start||at>=bounds.end)throw new Error('Invalid workplace transition')
  const transitionKey=JSON.stringify([id,at])
  if(transitionTimes.has(transitionKey))throw new Error('Conflicting workplace transitions at the same instant')
  transitionTimes.add(transitionKey)
  const changes=points.get(id)
  if(changes)changes.push({at,workplace});else points.set(id,[{at,workplace}])
 }
 const chronological=sessions.map(s=>({s,...sessionBounds.get(s.id)!})).sort((a,b)=>a.start-b.start||a.s.id.localeCompare(b.s.id))
 for(const {s,start,end} of chronological){
 const key=JSON.stringify([s.user_id,s.event_id]),prior=previousEnd.get(s.user_id)
 if(prior!==undefined&&prior>start)throw new Error('Overlapping work sessions require correction')
 previousEnd.set(s.user_id,end)
 let available=allowance.get(key)??3600,workplace=s.workplace_id
 const ranges=(breakRanges.get(s.id)??[]).sort((a,b)=>a[0]-b[0])
 const merged:number[][]=[];for(const range of ranges){const last=merged.at(-1);if(last&&range[0]<=last[1])last[1]=Math.max(last[1],range[1]);else merged.push([...range])}
 const changes=(points.get(s.id)??[]).sort((a,b)=>a.at-b.at)
 let cursor=start
 for(const point of [...changes,{at:end,workplace:null}]){
 if(point.at>cursor){const duration=(point.at-cursor)/1e6;const pause=merged.reduce((n,[a,b])=>n+Math.max(0,Math.min(b,point.at)-Math.max(a,cursor)),0)/1e6;const regular=Math.min(available,pause);available-=regular;const excess=pause-regular
 rows.push({sessionId:s.id,userId:s.user_id,eventId:s.event_id,workplaceId:workplace,start:origin+cursor/1000,end:origin+point.at/1000,grossSeconds:duration,regularBreakSeconds:regular,excessBreakSeconds:excess,netSeconds:Math.max(0,duration-excess)})}
 cursor=point.at;workplace=point.workplace
 }
 allowance.set(key,available)
 }
 return rows
}
