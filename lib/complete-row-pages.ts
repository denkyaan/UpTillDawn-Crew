const pageSize=500
const maxRows=15000

type Page<T>={data:T[]|null,error:unknown,count:number|null}

export async function readCompleteRowPages<T>(fetchPage:(from:number,to:number)=>PromiseLike<Page<T>>,identity:(row:T)=>unknown,unavailable='rows_unavailable',signal?:AbortSignal):Promise<T[]> {
 const rows:T[]=[]
 const ids=new Set<string>()
 let expected:number|null=null
 for(let from=0;from<maxRows;from+=pageSize){
  if(signal?.aborted)throw Error(unavailable)
  const {data,error,count}=await fetchPage(from,from+pageSize-1)
  if(signal?.aborted)throw Error(unavailable)
  if(error||!Array.isArray(data)||count===null||!Number.isSafeInteger(count)||count<0||count>maxRows)throw Error(unavailable)
  if(expected===null)expected=count
  if(count!==expected||data.length!==Math.min(pageSize,expected-from))throw Error(unavailable)
  for(const row of data){
   const id=identity(row)
   if(typeof id!=='string'||id.length===0||ids.has(id))throw Error(unavailable)
   ids.add(id)
   rows.push(row)
  }
  if(rows.length===expected)return rows
 }
 throw Error(unavailable)
}
