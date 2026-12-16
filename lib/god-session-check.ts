import {withRequestDeadline} from './request-deadline.ts'

export const GOD_SESSION_UNAVAILABLE='God Mode kan de sessie tijdelijk niet controleren. Probeer opnieuw.'

/** Only an authoritative false means the user needs to sign in again. */
export async function godSessionState(
 read:(signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>, parent?:AbortSignal,
){
 try{
  const {data,error}=await withRequestDeadline(4500,read,parent)
  return error?'unavailable':data===true?'active':data===false?'expired':'unavailable'
 }catch{return 'unavailable'}
}
