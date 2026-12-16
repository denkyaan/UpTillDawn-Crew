import {withRequestDeadline} from './request-deadline.ts'

export const GOD_GITHUB_CONNECTION_UNCONFIRMED='github_connection_unconfirmed'

export function confirmedGodGithubConnectionReply(value:unknown):boolean{
 return !!value&&typeof value==='object'&&'ok' in value&&value.ok===true
}

/** Both credential mutations return PostgreSQL void. Require the actual transport receipt, never retry. */
export async function confirmGodGithubConnectionWrite(
 signal:AbortSignal,
 write:(signal:AbortSignal)=>PromiseLike<unknown>,
):Promise<boolean>{
 return withRequestDeadline(8000,async abortSignal=>{
  const value=await write(abortSignal)
  return !abortSignal.aborted&&!!value&&typeof value==='object'&&
   'data' in value&&value.data===null&&'error' in value&&value.error===null
 },signal).catch(()=>false)
}
