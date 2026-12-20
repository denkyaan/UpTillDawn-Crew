const conditions=['returned','damaged','missing'] as const
export type InventoryReturnReview={id:string;workplace_id:string;condition:typeof conditions[number];quantity:number;notes:string|null;item:string}
type Source={data?:unknown;count?:number|null;error?:unknown}|null
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i

export function confirmedReturnReviews(result:Source,workplaces:readonly {id:string;event_id:string}[]):InventoryReturnReview[]|null{
 if(result?.error!==null||!Array.isArray(result.data)||result.count!==result.data.length)return null
 const scope=new Map(workplaces.map(w=>[w.id,w.event_id]))
 const seen=new Set<string>()
 const rows:InventoryReturnReview[]=[]
 for(const r of result.data){
  const issue=r?.inventory_issues,item=issue?.inventory_items
  if(!r||typeof r.id!=='string'||!uuid.test(r.id)||seen.has(r.id)||!scope.has(r.workplace_id)||
   scope.get(r.workplace_id)!==r.event_id||r.status!=='pending'||!conditions.includes(r.condition)||
   !issue||issue.id!==r.issue_id||issue.workplace_id!==r.workplace_id||issue.event_id!==r.event_id||
   typeof r.user_id!=='string'||!uuid.test(r.user_id)||issue.user_id!==r.user_id||
   !Number.isSafeInteger(r.quantity)||r.quantity<1||!Number.isSafeInteger(issue.outstanding_quantity)||r.quantity>issue.outstanding_quantity||
   item?.workplace_id!==r.workplace_id||item.event_id!==r.event_id||typeof item.name!=='string'||!item.name.trim()||
   (r.notes!==null&&typeof r.notes!=='string'))return null
  seen.add(r.id)
  rows.push({id:r.id,workplace_id:r.workplace_id,condition:r.condition,quantity:r.quantity,notes:r.notes,item:item.name})
 }
 return rows
}
