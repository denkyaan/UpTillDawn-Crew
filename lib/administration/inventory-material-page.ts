type InventoryMaterial={
 id:string
 name:string
 event_id:string|null
 missing_quantity:number
 damaged_quantity:number
}
const quantity=(value:unknown):value is number=>
 typeof value==="number"&&Number.isSafeInteger(value)&&value>=0

/** Confirm a scoped page before showing quantities or a next page. */
export function confirmInventoryMaterialPage(value:unknown,eventId:string|null,limit:number):InventoryMaterial[]|null{
 if(!Array.isArray(value)||value.length>limit)return null
 const rows:InventoryMaterial[]=[],seen=new Set<string>()
 for(const item of value as unknown[]){
  if(!item||typeof item!=="object"||Array.isArray(item))return null
  const {id,name,event_id,missing_quantity,damaged_quantity}=item as Record<string,unknown>
  if(typeof id!=="string"||!id.trim()||seen.has(id)||typeof name!=="string"||!name.trim()||
     (event_id!==null&&(typeof event_id!=="string"||!event_id.trim()))||
     (eventId!==null&&event_id!==eventId)||!quantity(missing_quantity)||!quantity(damaged_quantity))return null
  rows.push({id,name,event_id,missing_quantity,damaged_quantity})
  seen.add(id)
 }
 return rows
}

/** The material page includes one lookahead; require the full requested window. */
export function confirmInventoryMaterialWindow(
 result:{data:unknown;error:unknown;count:number|null},eventId:string|null,offset:number,pageSize:number,
){
 const {data,error,count}=result
 if(error!==null||typeof count!=="number"||!Number.isSafeInteger(count)||count<0||
    !Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(pageSize)||pageSize<1)return null
 const rows=confirmInventoryMaterialPage(data,eventId,pageSize+1)
 const expected=Math.min(pageSize+1,Math.max(0,count-offset))
 return rows?.length===expected?{rows,count}:null
}

/** Supplemental names cannot replace confirmed labels with malformed or unrelated rows. */
export function confirmInventoryEventLabels(value:unknown,ids:readonly string[]):Array<{id:string;name:string}>|null{
 if(!Array.isArray(value)||value.length>ids.length)return null
 const expected=new Set(ids),rows:Array<{id:string;name:string}>=[]
 for(const item of value as unknown[]){
  if(!item||typeof item!=="object"||Array.isArray(item))return null
  const {id,name}=item as Record<string,unknown>
  if(typeof id!=="string"||!expected.delete(id)||typeof name!=="string"||!name.trim())return null
  rows.push({id,name})
 }
 return rows
}
