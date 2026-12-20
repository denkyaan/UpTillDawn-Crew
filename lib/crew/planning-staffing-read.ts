import {requestQueryOnce,withRequestDeadline,type CancellableQuery} from '../request-deadline.ts'
import {confirmedOwnWorkplaceRows} from './own-workplace-read-state.ts'

const identifier=(value:unknown):value is string=>typeof value==='string'&&value.trim().length>0
const instant=(value:unknown):value is string=>typeof value==='string'&&Number.isFinite(Date.parse(value))
const rowRecord=(value:unknown):value is Record<string,unknown>=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value)

function confirmedRows<T>(data:T[]|null,error:unknown,keyOf:(row:unknown)=>string|null):T[]|null{
 if(error||!Array.isArray(data))return null
 const keys=new Set<string>()
 for(const row of data){
  const key=keyOf(row)
  if(key===null||keys.has(key))return null
  keys.add(key)
 }
 return data
}

export function confirmedPlanningShifts<T>(data:T[]|null,error:unknown,userId?:string):T[]|null{
 return confirmedRows(data,error,row=>{
  if(!rowRecord(row)||!identifier(row.id)||!identifier(row.event_id)||!identifier(row.workplace_id)||
   !identifier(row.user_id)||(userId!==undefined&&row.user_id!==userId)||
   typeof row.role_name!=='string'||!identifier(row.status)||
   typeof row.response_status!=='string'||!['pending','accepted','declined'].includes(row.response_status)||
   !instant(row.scheduled_start)||!instant(row.scheduled_end)||Date.parse(row.scheduled_end)<=Date.parse(row.scheduled_start)||
   (row.overlap_allowed!=null&&typeof row.overlap_allowed!=='boolean')||
   (row.response_reason!=null&&typeof row.response_reason!=='string')||
   (row.confirmed_at!=null&&!instant(row.confirmed_at)))return null
  return row.id
 })
}

export function confirmedPlanningResponsibilities<T>(data:T[]|null,error:unknown):T[]|null{
 return confirmedRows(data,error,row=>
  rowRecord(row)&&identifier(row.workplace_id)&&identifier(row.user_id)
   ?JSON.stringify([row.workplace_id,row.user_id]):null)
}

type CandidateReply<T>={data:T[]|null;error:unknown}
/** Preserve complete independent results even when a roster query stalls. */
export function observeWorkplacePlanningResult<T>(load:()=>CancellableQuery<T>,timeoutMs=3500){
 return withRequestDeadline(timeoutMs,signal=>requestQueryOnce(load(),signal))
  .catch((error:unknown)=>({data:null,error}))
}
/** An unconfirmed scope is not an empty set of assignments. Abort the
 * sibling read as soon as either independently authorized result cannot
 * confirm its scope, and do not load any dependent roster data. */
export async function observeOwnWorkplaceAssignments<S,R>(
  shifts:(signal:AbortSignal)=>PromiseLike<CandidateReply<S>>,
  responsibilities:(signal:AbortSignal)=>PromiseLike<CandidateReply<R>>,
  timeoutMs=3500,
){
 const controller=new AbortController()
 async function read<T>(signal:AbortSignal,load:(signal:AbortSignal)=>PromiseLike<CandidateReply<T>>,needsTimes:boolean){
  try{
   const reply=await load(signal)
   signal.throwIfAborted()
   const rows=confirmedOwnWorkplaceRows(reply,needsTimes)
   if(!rows)throw Error('workplace_scope_unavailable')
   return rows
  }catch(error){controller.abort(error);throw error}
 }
 try{
  return await withRequestDeadline(timeoutMs,signal=>Promise.all([
   read(signal,shifts,true),
   read(signal,responsibilities,false),
  ]),controller.signal).then(([ownShifts,ownResponsible])=>({ownShifts,ownResponsible}))
 }catch{return null}
}
const uuid=(value:unknown):value is string=>typeof value==='string'&&
 /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)&&value!=='00000000-0000-0000-0000-000000000000'
function observePlanningRows<T>(load:(signal:AbortSignal)=>PromiseLike<CandidateReply<T>>,
 keyOf:(row:unknown)=>string|null,timeoutMs:number){
 return withRequestDeadline(timeoutMs,load).then(r=>confirmedRows(r.data,r.error,keyOf)).catch(()=>null)
}

/** A workplace with an unavailable member list must not block other workplaces. */
export function observeResponsibleWorkplaceMembers<T>(
 load:(signal:AbortSignal)=>PromiseLike<CandidateReply<T>>,timeoutMs=3500,
){
 return observePlanningRows(load,row=>rowRecord(row)&&uuid(row.id)&&
  (row.full_name===null||typeof row.full_name==='string')?row.id.toLowerCase():null,timeoutMs)
}

const orderedInstants=(start:unknown,end:unknown)=>instant(start)&&instant(end)&&Date.parse(start)<Date.parse(end)
const nullableText=(value:unknown)=>value==null||typeof value==='string'
const nullableUuid=(value:unknown)=>value==null||uuid(value)
export async function observeShiftChangeLists<R,S>(
 requests:(signal:AbortSignal)=>PromiseLike<CandidateReply<R>>,
 claims:(signal:AbortSignal)=>PromiseLike<CandidateReply<S>>,
 timeoutMs=3500,
){
 const [requestRows,claimRows]=await Promise.all([
  observePlanningRows(requests,row=>rowRecord(row)&&uuid(row.id)&&uuid(row.shift_id)&&uuid(row.requester_id)&&
   (row.type==='replacement'||row.type==='swap'||row.type==='claim-open-shift')&&
   (row.status==='pending'||row.status==='approved'||row.status==='rejected'||row.status==='cancelled')&&
   (row.replacement_response==='pending'||row.replacement_response==='accepted'||row.replacement_response==='declined'||row.replacement_response==='not-required')&&
   orderedInstants(row.source_scheduled_start,row.source_scheduled_end)&&
   typeof row.source_role_name==='string'&&typeof row.source_workplace_name==='string'&&
   typeof row.reason==='string'&&typeof row.is_stale==='boolean'&&nullableUuid(row.target_shift_id)&&nullableUuid(row.replacement_user_id)&&
   nullableText(row.requester_name)&&nullableText(row.replacement_name)&&nullableText(row.decision_reason)&&
   nullableText(row.target_role_name)&&nullableText(row.target_workplace_name)&&
   (row.target_scheduled_start==null&&row.target_scheduled_end==null||orderedInstants(row.target_scheduled_start,row.target_scheduled_end))
    ?row.id.toLowerCase():null,timeoutMs),
  observePlanningRows(claims,row=>rowRecord(row)&&uuid(row.shift_id)&&identifier(row.event_name)&&
   identifier(row.workplace_name)&&typeof row.role_name==='string'&&
   (row.shift_kind==='setup'||row.shift_kind==='event'||row.shift_kind==='breakdown')&&
   orderedInstants(row.scheduled_start,row.scheduled_end)?row.shift_id.toLowerCase():null,timeoutMs),
 ])
 return {requestRows,claimRows}
}

const byCandidate=(row:unknown,actor:string):row is Record<string,unknown>&{user_id:string}=>
 rowRecord(row)&&uuid(row.user_id)&&row.user_id!==actor&&(row.full_name===null||typeof row.full_name==='string')

export async function observeShiftCandidates<R,S>(sourceId:string,actor:string,
 replacement:(signal:AbortSignal)=>PromiseLike<CandidateReply<R>>,
 swap:(signal:AbortSignal)=>PromiseLike<CandidateReply<S>>,
){
 function read<T>(load:(signal:AbortSignal)=>PromiseLike<CandidateReply<T>>,keyOf:(row:unknown)=>string|null){
  return withRequestDeadline(3500,load).then(r=>confirmedRows(r.data,r.error,keyOf)).catch(()=>null)
 }
 const [replacementRows,swapRows]=await Promise.all([
  read(replacement,row=>byCandidate(row,actor)?row.user_id:null),
  read(swap,row=>byCandidate(row,actor)&&uuid(row.target_shift_id)&&row.target_shift_id!==sourceId&&
   identifier(row.workplace_name)&&typeof row.role_name==='string'&&instant(row.scheduled_start)&&
   instant(row.scheduled_end)&&Date.parse(row.scheduled_start)<Date.parse(row.scheduled_end)?row.target_shift_id:null),
 ])
 return {replacementRows,swapRows}
}
