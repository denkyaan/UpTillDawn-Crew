import {withRequestDeadline} from './request-deadline.ts'

const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const rejected=new Set(['P0001','22023','23502','23503','23505','23514','42501'])

/** The signed role RPC returns the affected assignment UUID, not a user ID. */
export async function portalRoleWriteReceipt(
 write:(signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>,
 {budget=8000,signal}:{budget?:number;signal?:AbortSignal}={},
):Promise<'confirmed'|'rejected'|'unconfirmed'>{
 try{
  const result=await withRequestDeadline(budget,write,signal)
  if(result?.error===null&&typeof result.data==='string'&&uuid.test(result.data))return 'confirmed'
  if(result?.error&&typeof result.error==='object'&&'code' in result.error&&
    typeof result.error.code==='string'&&rejected.has(result.error.code))return 'rejected'
 }catch{/* An interrupted response cannot tell us whether the change applied. */}
 return 'unconfirmed'
}
