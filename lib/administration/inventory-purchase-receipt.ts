import {withRequestDeadline} from '../request-deadline.ts'
import {PlatformOperationFailure} from './platform-operation-receipts.ts'

type PurchaseResult={data?:unknown;error?:unknown}
export type InventoryPurchaseQuery={retry:(value:false)=>{abortSignal:(signal:AbortSignal)=>PromiseLike<PurchaseResult>}}
const rejected=new Set(['P0001','22023','23503','23505','23514','42501'])

export async function confirmInventoryPurchase(issue:()=>InventoryPurchaseQuery,timeout=8000,parent?:AbortSignal){
 let result:PurchaseResult
 try{result=await withRequestDeadline(timeout,signal=>issue().retry(false).abortSignal(signal),parent)}
 catch{throw new PlatformOperationFailure('unknown')}
 // The SQL procedure returns false only for an exact, already recorded receipt.
 if(result?.error===null&&(result.data===true||result.data===false))return
 if(rejected.has(String((result?.error as {code?:unknown}|null)?.code)))
  throw new PlatformOperationFailure('rejected')
 throw new PlatformOperationFailure('unknown')
}
