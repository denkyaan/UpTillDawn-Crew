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
