export function confirmPromotionReviewRows<T extends object>(
 data:unknown,error:unknown,
 identity:(row:Partial<T>)=>string|null|undefined,
):T[]|null{
 if(error||!Array.isArray(data))return null
 const ids=new Set<string>()
 for(const row of data){
  if(!row||typeof row!=='object'||Array.isArray(row))return null
  const id=identity(row)
  if(typeof id!=='string'||!id.trim()||ids.has(id))return null
  ids.add(id)
 }
 return data
}
