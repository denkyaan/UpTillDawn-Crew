import {readCompleteRowPages} from '../complete-row-pages.ts'

type Page<T>={data:T[]|null;error:unknown;count:number|null}

/** Limit retained rows across all sources, not just each separate table.
 * Each query still checks that all pages match its first exact count. */
export function hoursExportReader(signal:AbortSignal){
 let reserved=0
 return function read<T extends {id?:unknown}>(fetchPage:(from:number,to:number)=>PromiseLike<Page<T>>):Promise<T[]>{
  return readCompleteRowPages(async(from,to)=>{
   const page=await fetchPage(from,to)
   if(from===0&&typeof page.count==='number'&&Number.isSafeInteger(page.count)&&page.count>=0){
    reserved+=page.count
    if(reserved>36_000)throw Error('hours_export_too_large')
   }
   return page
  },row=>row?.id,'hours_export_unavailable',signal)
 }
}
