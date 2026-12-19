const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
type Result={data:unknown;error:unknown}

/** Read only names of sellers appearing in verified event transactions.
 * The existing signed directory retains its owner exclusion. */
export async function exportSellerNames(
 transactions:readonly Record<string,unknown>[],
 read:(ids:string[])=>PromiseLike<Result>,
 signal:AbortSignal,
):Promise<Map<string,string>>{
 signal.throwIfAborted()
 const ids=[...new Set(transactions.flatMap(({seller_id:id})=>{
  if(id==null)return []
  if(typeof id!=='string'||!uuid.test(id))throw Error('sales_sellers_unavailable')
  return [id]
 }))]
 const names=new Map<string,string>()
 const seen=new Set<string>()
 const size=80
 for(let start=0;start<ids.length;start+=size*4){
  const next=ids.slice(start,start+size*4)
  const batches=await Promise.all(Array.from({length:Math.ceil(next.length/size)},async(_,index)=>{
   const requested=next.slice(index*size,(index+1)*size)
   return {allowed:new Set(requested),...await read(requested)}
  }))
  signal.throwIfAborted()
  for(const {data,error,allowed} of batches){
   if(error||!Array.isArray(data))throw Error('sales_sellers_unavailable')
   for(const row of data){
    if(!row||Object.keys(row).length!==2||!allowed.has(row.id)||seen.has(row.id)||
      (row.full_name!==null&&typeof row.full_name!=='string'))throw Error('sales_sellers_unavailable')
    seen.add(row.id)
    if(row.full_name?.trim())names.set(row.id,row.full_name.trim())
   }
  }
 }
 return names
}
