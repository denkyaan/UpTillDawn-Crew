import {withRequestDeadline} from '../request-deadline.ts'
import {PlatformOperationFailure} from './platform-operation-receipts.ts'

type Result={data?:unknown;error?:unknown}
const knownRejection=new Set(['22023','23502','23503','23505','23514','42501','P0001'])

/** A billing save or approval applies only to the verified organisation row. */
export async function confirmBillingProfile(write:(signal:AbortSignal)=>PromiseLike<Result>,parent?:AbortSignal){
 let result:Result
 try{result=await withRequestDeadline(8000,write,parent)}
 catch{throw new PlatformOperationFailure('unknown')}
 const row=Array.isArray(result?.data)&&result.data.length===1?result.data[0]:null
 if(result?.error===null&&row&&typeof row==='object'&&!Array.isArray(row)&&row.singleton===true)return
 if(knownRejection.has(String((result?.error as {code?:unknown}|null)?.code)))throw new PlatformOperationFailure('rejected',true)
 throw new PlatformOperationFailure('unknown')
}

/** Only an authoritative null is a new profile; an incomplete read must not open a blank form. */
export async function readBillingProfile(load:(signal:AbortSignal)=>PromiseLike<Result>,timeoutMs=8000,parent?:AbortSignal){
 try{
  const result=await withRequestDeadline(timeoutMs,load,parent)
  if(result?.error!==null)return {available:false} as const
  const row=result.data
  if(row===null)return {available:true,profile:null} as const
  if(!row||typeof row!=='object'||Array.isArray(row)||(row as {singleton?:unknown}).singleton!==true)
   return {available:false} as const
  return {available:true,profile:row as Record<string,unknown>} as const
 }catch{return {available:false} as const}
}

/** A missing or malformed revision is not a blank organisation profile. */
export async function readBillingRevision(load:(signal:AbortSignal)=>PromiseLike<Result>,parent?:AbortSignal){
 const result=await readBillingProfile(load,6000,parent)
 if(!result.available)throw new PlatformOperationFailure('unknown',true)
 if(!result.profile)return null
 const revision=result.profile.updated_at
 if(typeof revision!=='string'||!revision.trim())throw new PlatformOperationFailure('unknown',true)
 return {...result.profile,updated_at:revision}
}
