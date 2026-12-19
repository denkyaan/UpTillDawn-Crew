import {withRequestDeadline} from './request-deadline.ts'

export type QrSessionRead={data:{user:{id:string}|null}|null;error?:unknown}
type ProfileRead={data:unknown;error?:unknown}
type Gate='signIn'|'restricted'|'ready'|'unavailable'

export function qrSignedSession(session:QrSessionRead):{status:'signIn'|'unavailable'}|{status:'ready';user:{id:string}}{
 if(!session?.data)return {status:'unavailable'}
 const user=session.data.user
 if(!user){
  const status=session.error&&typeof session.error==='object'&&'status' in session.error?session.error.status:null
  const name=session.error&&typeof session.error==='object'&&'name' in session.error?session.error.name:null
  return {status:!session.error||status===401||name==='AuthSessionMissingError'?'signIn':'unavailable'}
 }
 if(session.error||typeof user.id!=='string'||!user.id)return {status:'unavailable'}
 return {status:'ready',user}
}

/** Keep temporary sign-in and profile reads separate from a real access refusal. */
export async function readQrEntry(
 loadUser:()=>PromiseLike<QrSessionRead>,
 loadProfile:(signal:AbortSignal)=>PromiseLike<ProfileRead>,
 timeoutMs=4500,
):Promise<Gate>{
 try{
  return await withRequestDeadline(timeoutMs,async signal=>{
   const session=qrSignedSession(await loadUser())
   if(signal.aborted)return 'unavailable'
   if(session.status!=='ready')return session.status
   const user=session.user
   const profile=await loadProfile(signal)
   if(signal.aborted||profile?.error||!Array.isArray(profile?.data)||profile.data.length>1)return 'unavailable'
   if(!profile.data.length)return 'restricted'
   const row=profile.data[0]
   if(!row||row.id!==user.id||typeof row.approved!=='boolean'||typeof row.account_blocked!=='boolean')return 'unavailable'
   return row.approved&&!row.account_blocked?'ready':'restricted'
  })
 }catch{return 'unavailable'}
}
