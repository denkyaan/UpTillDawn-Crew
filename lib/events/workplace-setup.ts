type CatalogResult={data:unknown;error:unknown}

export function confirmedWorkplaceSetup(result:CatalogResult|null|undefined):boolean{
 if(result?.error!==null)return false
 const value=result.data
 if(!value||typeof value!=='object'||Array.isArray(value))return false
 const reply=value as Record<string,unknown>
 return [reply.workplaces,reply.items].every(count=>
  typeof count==='number'&&Number.isSafeInteger(count)&&count>=0)
}

/** The event is already saved. A failed follow-up cannot undo that write. */
export async function tryEventWorkplaceSetup(run:()=>PromiseLike<CatalogResult>):Promise<boolean>{
 try{
  return confirmedWorkplaceSetup(await run())
 }catch{
  return false
 }
}
