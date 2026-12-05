const pageSize=500
const maxExportRows=15000

type Page<T>={data:T[]|null,error:unknown,count:number|null}

export async function readSalesExportPages<T>(fetchPage:(from:number,to:number)=>PromiseLike<Page<T>>,identity:(row:T)=>unknown):Promise<T[]> {
 const rows:T[]=[]
 const ids=new Set<string>()
 let expected:number|null=null
 for(let from=0;from<maxExportRows;from+=pageSize){
  const {data,error,count}=await fetchPage(from,from+pageSize-1)
  if(error||!Array.isArray(data)||count===null||!Number.isSafeInteger(count)||count<0||count>maxExportRows)throw Error('sales_export_unavailable')
  if(expected===null)expected=count
  if(count!==expected||data.length!==Math.min(pageSize,expected-from))throw Error('sales_export_unavailable')
  for(const row of data){
   const id=identity(row)
   if(typeof id!=='string'||id.length===0||ids.has(id))throw Error('sales_export_unavailable')
   ids.add(id)
   rows.push(row)
  }
  if(rows.length===expected)return rows
 }
 throw Error('sales_export_unavailable')
}
