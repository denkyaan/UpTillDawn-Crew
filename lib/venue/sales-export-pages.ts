import {readCompleteRowPages} from '../complete-row-pages.ts'

type Page<T>={data:T[]|null,error:unknown,count:number|null}

export function readSalesExportPages<T>(fetchPage:(from:number,to:number)=>PromiseLike<Page<T>>,identity:(row:T)=>unknown,signal:AbortSignal):Promise<T[]> {
 return readCompleteRowPages(fetchPage,identity,'sales_export_unavailable',signal)
}
