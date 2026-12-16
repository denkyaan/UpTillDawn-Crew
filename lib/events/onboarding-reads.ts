import {withRequestDeadline} from '../request-deadline.ts'
import {parseRequiredOnboardingStatus} from './onboarding-status.ts'

type Read={data:unknown;error?:unknown}
type Load<T extends Read=Read>=(signal:AbortSignal)=>PromiseLike<T>
type EventRow={id:string;name:string;start_at:string;end_at:string;status:string|null;onboarding_required:boolean|null}
const uuid=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)
function available(response:Read):response is Read&{data:unknown[]}{
 return Boolean(response)&&!response.error&&Array.isArray(response.data)
}
function assignedEventIds(results:unknown[][]):string[]|null{
 const ids=new Set<string>()
 for(const rows of results)for(const row of rows){
  if(!row||typeof row!=='object'||!('event_id' in row)||!uuid(row.event_id))return null
  ids.add(row.event_id)
 }
 return [...ids]
}
function eventRecord(value:unknown):value is EventRow{
 if(!value||typeof value!=='object'||Array.isArray(value))return false
 const row=value as Partial<EventRow>
 return uuid(row.id)&&typeof row.name==='string'&&typeof row.start_at==='string'&&typeof row.end_at==='string'&&
  (row.status===null||typeof row.status==='string')&&(row.onboarding_required===null||typeof row.onboarding_required==='boolean')
}

export async function readOnboardingEvents(memberships:Load,shifts:Load,
 events:(ids:string[],signal:AbortSignal)=>PromiseLike<Read>,timeoutMs=4_500) :Promise<{hasAssignments:boolean;rows:EventRow[]}|null>{
 try{
  return await withRequestDeadline(timeoutMs,async signal=>{
   const [memberRows,shiftRows]=await Promise.all([memberships(signal),shifts(signal)])
   if(signal.aborted||!available(memberRows)||!available(shiftRows))return null
   const ids=assignedEventIds([memberRows.data,shiftRows.data])
   if(!ids)return null
   if(!ids.length)return {hasAssignments:false,rows:[]}
   const result=await events(ids,signal)
   if(signal.aborted||!available(result))return null
   const assigned=new Set(ids),rows:EventRow[]=[]
   const seen=new Set<string>()
   for(const event of result.data){
    if(!eventRecord(event))return null
    if(!assigned.has(event.id)||event.status==='archived')continue
    if(seen.has(event.id))return null
    seen.add(event.id)
    rows.push(event)
   }
   return {hasAssignments:true,rows}
  })
 }catch{return null}
}

export async function readOnboardingProgress(status:Load,timeoutMs=4_000){
 try{
  return await withRequestDeadline(timeoutMs,async signal=>{
   const result=await status(signal)
   return !signal.aborted&&result&&!result.error?parseRequiredOnboardingStatus(result.data):null
  })
 }catch{return null}
}
