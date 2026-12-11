type CatalogResult={error:unknown}

/** The event is already saved. A failed follow-up cannot undo that write. */
export async function tryEventWorkplaceSetup(run:()=>PromiseLike<CatalogResult>):Promise<boolean>{
 try{
  return !(await run()).error
 }catch{
  return false
 }
}
