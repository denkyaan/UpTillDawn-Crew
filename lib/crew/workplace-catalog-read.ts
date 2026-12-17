type CatalogEntry={id:string;name:string}

export function confirmedWorkplaceCatalog(result:{data:unknown;error:unknown}|null):CatalogEntry[]|null {
 if(!result||result.error||!Array.isArray(result.data))return null
 const entries:CatalogEntry[]=[]
 const seen=new Set<string>()
 for(const entry of result.data){
  if(!entry||typeof entry.id!=='string'||!entry.id||typeof entry.name!=='string'||!entry.name.trim()||seen.has(entry.id))return null
  seen.add(entry.id)
  entries.push({id:entry.id,name:entry.name})
 }
 return entries
}
