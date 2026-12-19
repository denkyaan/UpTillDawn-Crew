import {withRequestDeadline} from '../request-deadline.ts'

type Read<T> = {data:T[]|null;error:unknown;count:number|null}
type Query<T> = PromiseLike<Read<T>> & {abortSignal(signal:AbortSignal):PromiseLike<Read<T>>}
type Result<T> = {data:T[];error:boolean;count:number|null}

export const hasText=(value:unknown):value is string=>typeof value==='string'&&value.trim().length>0
export const maybeText=(value:unknown):value is string|null=>value===null||typeof value==='string'
export const record=(value:unknown):value is Record<string,unknown>=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value)

/** Share one wall-clock allowance across a route, including paginated follow-up reads. */
export function confirmedRouteLists(timeoutMs:number,now:()=>number=()=>performance.now()){
 const end=now()+timeoutMs
 return async function read<T>(query:Query<T>,valid:(row:T)=>boolean,options:{countOffset?:number;complete?:boolean;pageSize?:number}={}):Promise<Result<T>>{
  const invalid={data:[],error:true,count:null}
  const left=end-now()
  if(left<=0)return invalid
  try{
   const {data,error,count}=await withRequestDeadline(left,signal=>query.abortSignal(signal))
   if(error||!Array.isArray(data)||!data.every(row=>record(row)&&valid(row)))return invalid
   if(options.countOffset!==undefined){
    if(count===null||!Number.isSafeInteger(count)||count<0)return invalid
    const remaining=Math.max(0,count-options.countOffset)
    if(options.pageSize!==undefined&&data.length!==Math.min(options.pageSize,remaining))return invalid
    if(data.length>remaining||options.complete&&data.length!==remaining)return invalid
   }
   return {data,error:false,count}
  }catch{return invalid}
 }
}
