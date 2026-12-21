import {orderedPostgresJsonPeriod} from "../postgres-json-timestamp.ts"

type RosterProposal = {
 id:string; event_id:string; title:string; status:'draft'|'submitted'|'approved'|'rejected'
 proposed_start:string; proposed_end:string; created_by?:string|null
 details?:string|null; review_note?:string|null; target_shift_id?:string|null; applied_at?:string|null
 plan_kind?:'update'|'create'|null; planned_user_id?:string|null; planned_workplace_id?:string|null
 planned_role_name?:string|null; planned_shift_kind?:'event'|'setup'|'breakdown'|null
 planned_overlap_allowed?:boolean|null; created_shift_id?:string|null
}
type RosterShift={id:string; event_id:string; scheduled_start:string; scheduled_end:string}
type RosterStaff={user_id:string; event_id:string; full_name:string}
type RosterWorkplace={workplace_id:string; event_id:string; name:string}

function record(value:unknown):value is Record<string,unknown>{
 return typeof value==='object'&&value!==null&&!Array.isArray(value)
}
function presentText(value:unknown):value is string{
 return typeof value==='string'&&value.trim().length>0
}
function optionalText(value:unknown):boolean{
 return value==null||typeof value==='string'
}
export function rosterProposalRow(row:unknown):row is RosterProposal{
 return record(row)&&presentText(row.id)&&presentText(row.event_id)&&presentText(row.title)
  &&['draft','submitted','approved','rejected'].some(status=>status===row.status)
  &&orderedPostgresJsonPeriod(row.proposed_start,row.proposed_end)
  &&[row.details,row.review_note,row.target_shift_id,row.planned_user_id,row.planned_workplace_id,
   row.planned_role_name,row.created_shift_id,row.created_by,row.applied_at].every(optionalText)
  &&(row.status!=='submitted'||presentText(row.created_by))
  &&(row.plan_kind==null||row.plan_kind==='update'||row.plan_kind==='create')
  &&(row.planned_shift_kind==null||['event','setup','breakdown'].some(kind=>kind===row.planned_shift_kind))
  &&(row.planned_overlap_allowed==null||typeof row.planned_overlap_allowed==='boolean')
}

export function rosterShiftRow(row:unknown):row is RosterShift{
 return record(row)&&presentText(row.id)&&presentText(row.event_id)
  &&orderedPostgresJsonPeriod(row.scheduled_start,row.scheduled_end)
}
export function rosterStaffRow(row:unknown):row is RosterStaff{
 return record(row)&&presentText(row.user_id)&&presentText(row.event_id)&&typeof row.full_name==='string'
}
export function rosterWorkplaceRow(row:unknown):row is RosterWorkplace{
 return record(row)&&presentText(row.workplace_id)&&presentText(row.event_id)&&typeof row.name==='string'
}

export function confirmedRosterRows<T>(
 {data,error}:{data:unknown;error:unknown},
 accepts:(row:unknown)=>row is T,
 identify?:(row:T)=>string,
):T[]|null{
 // An incomplete batch cannot safely stand in for "no shift" or "no candidate".
 if(error!==null||!Array.isArray(data)||!data.every(accepts))return null
 return identify&&new Set(data.map(identify)).size!==data.length?null:data
}

/** A short or duplicate response must not be presented as an empty roster page. */
export function confirmedRosterProposalPage(
 response:{data:unknown;error:unknown;count:number|null},offset:number,pageSize:number,
){
 const {count}=response
 if(typeof count!=="number"||!Number.isSafeInteger(count)||count<0)return null
 const rows=confirmedRosterRows(response,rosterProposalRow)
 if(!rows||rows.length!==Math.min(pageSize,Math.max(0,count-offset))||
    new Set(rows.map(row=>row.id)).size!==rows.length)return null
 return {rows,count}
}
