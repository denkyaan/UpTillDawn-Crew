import type {Tables} from '../../types/crew-database'

type Review=Tables<'time_review_requests'>

/** A successful response is not a confirmed empty list unless it contains []. */
export function confirmedEarlyStartReviews(value:unknown):Review[]|null{
 if(!Array.isArray(value))return null
 const found=new Set<string>()
 for(const item of value){
  if(!item||typeof item!=='object'||Array.isArray(item))return null
  const row=item as Partial<Review>
  if(typeof row.id!=='string'||!row.id.trim()||found.has(row.id)||
     typeof row.user_id!=='string'||!row.user_id.trim()||
     typeof row.shift_id!=='string'||!row.shift_id.trim()||
     typeof row.work_session_id!=='string'||!row.work_session_id.trim()||
     row.status!=='pending'||row.adjusted_start!==null||typeof row.reason!=='string'||
     typeof row.requested_start!=='string'||!Number.isFinite(Date.parse(row.requested_start))||
     typeof row.scheduled_start!=='string'||!Number.isFinite(Date.parse(row.scheduled_start)))return null
  found.add(row.id)
 }
 return value as Review[]
}
