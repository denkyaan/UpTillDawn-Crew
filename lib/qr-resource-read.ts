import {qrResourceRoute} from './qr-resource-registration.ts'
import {withRequestDeadline} from './request-deadline.ts'
import {qrSignedSession,type QrSessionRead} from './qr-entry-read.ts'

type ResourceRead={data:unknown;error?:unknown}
type Result={status:'signIn'|'unavailable'|'missing'}|{status:'ready';route:string}

/** A temporary lookup error is not proof the scanned resource is missing. */
export async function readQrResource(
 loadUser:()=>PromiseLike<QrSessionRead>,
 loadResource:(signal:AbortSignal)=>PromiseLike<ResourceRead>,
 timeoutMs=4500,
):Promise<Result>{
 try{
  return await withRequestDeadline(timeoutMs,async signal=>{
   const session=qrSignedSession(await loadUser())
   if(signal.aborted)return {status:'unavailable'}
   if(session.status!=='ready')return {status:session.status}
   const value=await loadResource(signal)
   if(signal.aborted||!value||value.error)return {status:'unavailable'}
   if(value.data===null)return {status:'missing'}
   if(!value.data||typeof value.data!=='object'||Array.isArray(value.data))return {status:'unavailable'}
   const route=(value.data as {route?:unknown}).route
   if(typeof route!=='string')return {status:'unavailable'}
   const destination=qrResourceRoute(route)
   if(!destination)return {status:'missing'}
   return {status:'ready',route:destination}
  })
 }catch{return {status:'unavailable'}}
}
