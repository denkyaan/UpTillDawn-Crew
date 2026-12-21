type RelationshipRow = {id:string;name:string;kind:string}

/** Treat an unconfirmed response as unavailable, not an empty register. */
export function confirmedRelationshipPage(result:{data:unknown;error:unknown}|null,max:number):RelationshipRow[]|null {
 if(!result||result.error!==null||!Array.isArray(result.data)||result.data.length>max)return null
 const seen=new Set<string>()
 for(const row of result.data){
  if(typeof row?.id!=='string'||!row.id.trim()||typeof row.name!=='string'||!row.name.trim()||typeof row.kind!=='string')return null
  if(seen.has(row.id))return null
  seen.add(row.id)
 }
 return result.data
}
