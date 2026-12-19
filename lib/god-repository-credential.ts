import {withRequestDeadline} from './request-deadline.ts'

type Reply={data?:unknown;error?:unknown}

/** A temporary key-store fault is not an instruction to relink GitHub. */
export async function godRepositoryCredential(
 read:(signal:AbortSignal)=>PromiseLike<Reply>, parent?:AbortSignal,
){
 try{
  const result=await withRequestDeadline(4500,read,parent)
  if(result?.error===null){
   if(result.data===null||result.data==='')return {status:'missing'} as const
   if(typeof result.data==='string'&&/^[!-~]{20,500}$/.test(result.data))
    return {status:'ready',key:result.data} as const
  }
 }catch{/* An interrupted read leaves the existing link untouched. */}
 return {status:'unavailable'} as const
}
