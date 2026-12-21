export const movementSampleSize=50
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** Count confirmed, distinct movements only; a bad sample needs a retry, not an empty total. */
export function confirmedMovementCount(reply:{data?:unknown;error?:unknown}|null){
 if(reply?.error!==null||!Array.isArray(reply.data)||reply.data.length>movementSampleSize)return null
 const ids=new Set<string>()
 for(const row of reply.data){
  if(!row||typeof row.id!=='string'||!uuid.test(row.id))return null
  const id=row.id.toLowerCase()
  if(ids.has(id))return null
  ids.add(id)
 }
 return ids.size
}
