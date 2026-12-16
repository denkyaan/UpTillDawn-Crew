import {withRequestDeadline} from './request-deadline.ts'

/** These credential mutations return PostgreSQL void. Require the actual transport receipt, never retry. */
export async function confirmGodCredentialWrite(
 signal:AbortSignal,
 write:(signal:AbortSignal)=>PromiseLike<unknown>,
):Promise<boolean>{
 return withRequestDeadline(8000,async abortSignal=>{
  const value=await write(abortSignal)
  return !abortSignal.aborted&&!!value&&typeof value==='object'&&
   'data' in value&&value.data===null&&'error' in value&&value.error===null
 },signal).catch(()=>false)
}
