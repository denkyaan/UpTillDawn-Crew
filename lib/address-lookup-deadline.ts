import {withRequestDeadline} from './request-deadline.ts'

export const addressLookupDeadlineMs=9_000

/** A single database attempt, including the usage-counting throttle RPC. */
export async function readAddressLookup<T>(
 signal:AbortSignal,load:(attempt:AbortSignal)=>PromiseLike<{data:T;error:unknown}>,
):Promise<{data:T|null;error:unknown}>{
 try{return await withRequestDeadline(2_000,load,signal)}
 catch(error){return {data:null,error}}
}
