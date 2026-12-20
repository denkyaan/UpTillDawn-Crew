const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
type Read<T>={data:T[]|null;error:unknown}
const checkedTime=(value:unknown)=>typeof value==='string'?Date.parse(value):NaN

function observe<T>({data,error}:Read<T>,valid?:(row:Record<string,unknown>)=>boolean):T[]|null{
 if(error!==null||!Array.isArray(data))return null
 const seen=new Set<string>()
 for(const item of data){
  if(!item||typeof item!=='object'||Array.isArray(item))return null
  const row=item as Record<string,unknown>
  if(typeof row.id!=='string'||!uuid.test(row.id)||typeof row.name!=='string'||!row.name.trim()||
   (valid&&!valid(row)))return null
  const key=row.id.toLowerCase()
  if(seen.has(key))return null
  seen.add(key)
 }
 return data
}

export function observeManagerEventList<T>(read:Read<T>){
 return observe(read,row=>{
  const start=checkedTime(row.start_at),end=checkedTime(row.end_at)
  return typeof row.status==='string'&&row.status.trim().length>0&&Number.isFinite(start)&&Number.isFinite(end)&&end>start
 })
}
export function observeManagerTemplateList<T>(read:Read<T>){
 return observe(read)
}

export function observeManagerWorkplaceList<T>(read:Read<T>){
 return observe(read,row=>
  typeof row.event_id==='string'&&uuid.test(row.event_id)&&typeof row.is_active==='boolean'&&
  (row.catalog_workplace_id===null||(typeof row.catalog_workplace_id==='string'&&uuid.test(row.catalog_workplace_id))))
}
