/** A confirmed workplace can outlive a temporarily incomplete event read.
 * Keep matches, but don't report a missing join as an empty inventory. */
export function joinInventoryWorkplaceEvents<W extends {event_id:string},E extends {id:string;name:string;status:string}>(
 workplaces:W[],events:E[],
){
 const eventsById=new Map<string,E>()
 const ambiguous=new Set<string>()
 for(const event of events){
  if(!event||typeof event.id!=='string'||typeof event.name!=='string'||typeof event.status!=='string')continue
  if(eventsById.has(event.id)){ambiguous.add(event.id);continue}
  eventsById.set(event.id,event)
 }
 let incomplete=false
 const rows=workplaces.map(row=>{
  const event=ambiguous.has(row.event_id)?null:eventsById.get(row.event_id)??null
  if(!event)incomplete=true
  return {...row,events:event}
 })
 return {rows,incomplete}
}
