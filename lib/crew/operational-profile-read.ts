type OperationalProfile={id:string;full_name:string|null;role?:string|null}

// Preserve healthy empty results; malformed membership is not proof of no crew.
export function confirmedOperationalProfiles(result:{data:unknown;error:unknown}|null):OperationalProfile[]|null {
 if(!result||result.error||!Array.isArray(result.data))return null
 const entries:OperationalProfile[]=[]
 const ids=new Set<string>()
 for(const row of result.data){
  if(!row||typeof row.id!=='string'||!row.id.trim()||ids.has(row.id)||
   (row.full_name!==null&&typeof row.full_name!=='string')||
   (row.role!=null&&typeof row.role!=='string'))return null
  ids.add(row.id)
  entries.push({id:row.id,full_name:row.full_name,role:row.role})
 }
 return entries
}
