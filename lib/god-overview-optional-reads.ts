import {withRequestDeadline} from './request-deadline.ts'

type Read<T>=PromiseLike<T>&{abortSignal?:(signal:AbortSignal)=>PromiseLike<T>}

/** An unconfirmed optional read must not hold up the whole Maker overview. */
export function godOverviewOptionalRead<T>(request:()=>Read<T>,timeoutMs=4500,parent?:AbortSignal):Promise<T|null>{
 return withRequestDeadline(timeoutMs,signal=>{
  const query=request()
  return query.abortSignal?.(signal)??query
 },parent).catch(()=>null)
}

export function godOverviewDatabaseCredential(result:{data:unknown;error:unknown}|null):string|undefined{
 return result&&!result.error&&typeof result.data==='string'&&result.data?result.data:undefined
}
