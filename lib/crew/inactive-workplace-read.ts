import {workplaceCapacityIsValid} from '../workplace-capacity.ts'

type WorkplaceEvent={name:string;start_at:string;end_at:string}
type InactiveWorkplace={
 id:string;event_id:string;name:string;description:string|null;sort_order:number;is_active:false
 minimum_staff:number;target_staff:number;maximum_staff:number|null
 default_shift_start:string|null;default_shift_end:string|null;events:WorkplaceEvent
}
const nullableDate=(value:unknown)=>value===null||(typeof value==='string'&&Number.isFinite(Date.parse(value)))

// Do not render editors from unverified or out-of-context rows. A failed
// optional maintenance read must not break the confirmed active planner.
export function confirmedInactiveWorkplaces(result:{data:unknown;error:unknown}|null,events:ReadonlyMap<string,WorkplaceEvent>):InactiveWorkplace[]|null {
 if(!result||result.error||!Array.isArray(result.data))return null
 const entries:InactiveWorkplace[]=[]
 const ids=new Set<string>()
 for(const row of result.data){
  if(!row||typeof row.id!=='string'||!row.id.trim()||typeof row.event_id!=='string'||!row.event_id||
   typeof row.name!=='string'||!row.name.trim()||row.is_active!==false||ids.has(row.id)||
   (row.description!==null&&typeof row.description!=='string')||!Number.isSafeInteger(row.sort_order)||
   row.maximum_staff===undefined||!workplaceCapacityIsValid({workplaceId:row.id,minimumStaff:row.minimum_staff,targetStaff:row.target_staff,maximumStaff:row.maximum_staff})||
   !nullableDate(row.default_shift_start)||!nullableDate(row.default_shift_end))return null
  ids.add(row.id)
  const event=events.get(row.event_id)
  if(!event)continue // Existing archived and out-of-scope events are never editable.
  entries.push({
   id:row.id,event_id:row.event_id,name:row.name,description:row.description,sort_order:row.sort_order,is_active:false,
   minimum_staff:row.minimum_staff,target_staff:row.target_staff,maximum_staff:row.maximum_staff,
   default_shift_start:row.default_shift_start,default_shift_end:row.default_shift_end,events:event,
  })
 }
 return entries
}
