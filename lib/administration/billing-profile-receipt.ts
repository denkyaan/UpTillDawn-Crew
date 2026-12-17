import {withRequestDeadline} from '../request-deadline.ts'
import {PlatformOperationFailure} from './platform-operation-receipts.ts'

type Result={data?:unknown;error?:unknown}
const knownRejection=new Set(['22023','23502','23503','23505','23514','42501','P0001'])

/** A billing save or approval applies only to the verified organisation row. */
export async function confirmBillingProfile(write:(signal:AbortSignal)=>PromiseLike<Result>){
 let result:Result
 try{result=await withRequestDeadline(8000,write)}
 catch{throw new PlatformOperationFailure('unknown')}
 const row=Array.isArray(result?.data)&&result.data.length===1?result.data[0]:null
 if(result?.error===null&&row&&typeof row==='object'&&!Array.isArray(row)&&row.singleton===true)return
 if(knownRejection.has(String((result?.error as {code?:unknown}|null)?.code)))throw new PlatformOperationFailure('rejected',true)
 throw new PlatformOperationFailure('unknown')
}
