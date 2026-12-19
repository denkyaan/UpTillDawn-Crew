import {withRequestDeadline} from '../request-deadline.ts'

type SaveReply={data:unknown;error:unknown}
const rejected=new Set(['P0001','42501','22023','23502','23503','23514'])
export const availabilityUnconfirmed={code:'availability_unconfirmed'} as const

/** The availability RPC returns void; an incomplete response is not a receipt. */
export async function confirmEventAvailability(write:(signal:AbortSignal)=>PromiseLike<SaveReply>,parent?:AbortSignal){
 try{
  const result=await withRequestDeadline(7500,write,parent)
  const error=result?.error
  if(error===null&&result.data===null)return {state:'confirmed'} as const
  if(error&&typeof error==='object'&&'code' in error&&typeof error.code==='string'&&rejected.has(error.code))
   return {state:'rejected',code:error.code,message:'message' in error&&typeof error.message==='string'?error.message:null} as const
 }catch{/* An interrupted write may have reached the database. Verify, never replay. */}
 return {state:'unconfirmed'} as const
}
