// An unknown read is not proof of no shift; let the authoritative Original
// screen run its own signed checks and same-page recovery.
type DecisionRead={data:unknown;error:unknown}
export function shouldRedirectIncident(events:DecisionRead,shifts:DecisionRead,context:DecisionRead){
 const ids=(read:DecisionRead,key:string,needsWorkplace=false):string[]|null=>{
  if(read.error||!Array.isArray(read.data))return null
  const valid=(id:unknown):id is string=>typeof id==='string'&&Boolean(id.trim())
  const out=[]
  for(const row of read.data){
   const id=row?.[key]
   if(!valid(id)||needsWorkplace&&!valid(row?.workplace_id))return null
   out.push(id)
  }
  return out
 }
 const active=ids(events,'id'),assigned=ids(shifts,'event_id'),current=ids(context,'event_id',true)
 return !!active&&!!assigned&&!!current&&(!active.length||!current.length&&!assigned.some(id=>active.includes(id)))
}
