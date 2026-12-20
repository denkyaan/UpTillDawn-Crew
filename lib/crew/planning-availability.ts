type PlanningAvailability={
 event_id:string
 user_id:string
 response:'can'|'cannot'
 setup_available:boolean|null
 breakdown_available:boolean|null
}

// A partial or contradictory result must not enable an assignment.
export function confirmedPlanningAvailability(result:{data:unknown;error:unknown}|null):PlanningAvailability[]|null {
 if(!result||result.error||!Array.isArray(result.data))return null
 const entries:PlanningAvailability[]=[]
 const seen=new Map<string,Set<string>>()
 for(const row of result.data){
  if(!row||typeof row.event_id!=='string'||!row.event_id||typeof row.user_id!=='string'||!row.user_id||
   (row.response!=='can'&&row.response!=='cannot')||(row.setup_available!==null&&typeof row.setup_available!=='boolean')||
   (row.breakdown_available!==null&&typeof row.breakdown_available!=='boolean')||
   (row.response==='cannot'&&row.setup_available!==true&&row.breakdown_available!==true))return null
  const eventUsers=seen.get(row.event_id)||new Set<string>()
  if(eventUsers.has(row.user_id))return null
  eventUsers.add(row.user_id)
  seen.set(row.event_id,eventUsers)
  entries.push(row)
 }
 return entries
}
