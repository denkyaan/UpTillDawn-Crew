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

// A missing count is not zero stock. Suppress the material panel until its
// scoped read is complete; independent workplace and document reads stay up.
type MaterialRow={
 id:string;workplace_id:string|null;name:string;item_kind:string
 total_quantity:number;available_quantity:number;issued_quantity:number;damaged_quantity:number;missing_quantity:number
}
export function confirmInventoryMaterialRows(value:unknown,workplaceIds:readonly string[]):MaterialRow[]|null{
 if(!Array.isArray(value))return null
 const scope=new Set(workplaceIds),ids=new Set<string>()
 for(const row of value){
  if(!row||typeof row.id!=='string'||!row.id||ids.has(row.id)||typeof row.workplace_id!=='string'||!scope.has(row.workplace_id)||
   typeof row.name!=='string'||(row.item_kind!=='asset'&&row.item_kind!=='consumable')||
   ![row.total_quantity,row.available_quantity,row.issued_quantity,row.damaged_quantity,row.missing_quantity]
    .every(quantity=>Number.isSafeInteger(quantity)&&quantity>=0)||
   row.total_quantity!==row.available_quantity+row.issued_quantity+row.damaged_quantity+row.missing_quantity)return null
  ids.add(row.id)
 }
 return value
}
