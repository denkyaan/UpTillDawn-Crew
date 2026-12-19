import {readCompleteRowPages} from '../complete-row-pages.ts'
import {withRequestDeadline} from '../request-deadline.ts'

export async function readPersonnelRoleSnapshots<T>(load:(signal:AbortSignal)=>Promise<T>){
 const scope=new AbortController()
 try{return await withRequestDeadline(6500,signal=>load(AbortSignal.any([signal,scope.signal])))}
 catch{return null}
 finally{scope.abort()}
}

type CountedPage<T>={data:T[]|null;error:unknown;count:number|null}
export function readPersonnelRolePages<T>(
 signal:AbortSignal,fetchPage:(from:number,to:number)=>PromiseLike<CountedPage<T>>,identity:(row:T)=>unknown,
){
 return readCompleteRowPages((from,to)=>{
  signal.throwIfAborted()
  return fetchPage(from,to)
 },identity)
}
