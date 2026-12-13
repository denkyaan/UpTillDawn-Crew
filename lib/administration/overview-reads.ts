import {boundedQueries} from './bounded-queries.ts'

type PendingRead = PromiseLike<{error:unknown}>
type OverviewResults<T extends Record<string,PendingRead>> = {[K in keyof T]:Awaited<T[K]>}
type ReadKey<T> = Extract<keyof T,string>

/** Publish immutable snapshots of settled reads while keeping request fanout bounded. */
export async function readOverviewProgressively<const T extends Record<string,PendingRead>>(
 reads:T,
 limit:number,
 publish:(settled:Partial<OverviewResults<T>>,pending:ReadonlySet<ReadKey<T>>)=>void,
):Promise<OverviewResults<T>> {
 type Key=ReadKey<T>
 const keys=Object.keys(reads) as Key[]
 const results:Partial<OverviewResults<T>>={}
 const pending=new Set(keys)
 const observe=<K extends Key>(key:K)=>({
  then<TResult1=void,TResult2=never>(
   onfulfilled?:((value:void)=>TResult1|PromiseLike<TResult1>)|null,
   onrejected?:((reason:unknown)=>TResult2|PromiseLike<TResult2>)|null,
  ){
   const read=async()=>{
    results[key]=await reads[key] as OverviewResults<T>[K]
    pending.delete(key)
    if(pending.size)publish({...results},new Set(pending))
   }
   return read().then(onfulfilled,onrejected)
  },
 })
 await boundedQueries(keys.map(observe),limit)
 return results as OverviewResults<T>
}
