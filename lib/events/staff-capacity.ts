export function confirmedStaffCapacity(requested:readonly string[],data:unknown):Map<string,number>{
 const capacity=new Map<string,number>()
 if(!Array.isArray(data))return capacity
 const allowed=new Set(requested),seen=new Set<string>()
 for(const row of data){
  if(!row||typeof row.event_id!=='string'||!allowed.has(row.event_id))continue
  if(seen.has(row.event_id)){capacity.delete(row.event_id);continue}
  seen.add(row.event_id)
  if(Number.isSafeInteger(row.confirmed)&&row.confirmed>=0)capacity.set(row.event_id,row.confirmed)
 }
 return capacity
}
