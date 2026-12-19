import {withRequestDeadline} from './request-deadline.ts'

export const GOD_SESSION_UNAVAILABLE='God Mode kan de sessie tijdelijk niet controleren. Probeer opnieuw.'

/** Only an authoritative false means the user needs to sign in again. */
export async function godSessionState(
 read:(signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>, parent?:AbortSignal,
){
 try{
  const {data,error}=await withRequestDeadline(4500,read,parent)
  return error!==null?'unavailable':data===true?'active':data===false?'expired':'unavailable'
 }catch{return 'unavailable'}
}

type SignedCheck = PromiseLike<{data:unknown;error:unknown}> & {
 retry?:(enabled:boolean)=>SignedCheck
 abortSignal?:(signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>
}

/** For protected reads, only the database can confirm access or deny it. */
export const SIGNED_ACCESS_UNAVAILABLE='De toegang is tijdelijk niet controleerbaar. Probeer opnieuw.'
export const signedReadAccess=(read:()=>SignedCheck,parent?:AbortSignal)=>
 godSessionState(signal=>{
  const check=read(),once=check.retry?.(false)??check
  return once.abortSignal?.(signal)??once
 },parent)
