import {eventArtistId} from '../events/event-artist-workspace.ts'
import {withRequestDeadline} from '../request-deadline.ts'

type BookingReply<Row>={data:Row|null;error:{code?:string}|null;status:number}

/** An unconfirmed read must not look like a missing booking. Never return a
 * row from a different event, and do not reveal rows on access denial. */
export async function readArtistBooking<Row extends {id:string;event_id:string}>(
 read:(signal:AbortSignal)=>PromiseLike<BookingReply<Row>>,
 id:string,event:string|null,timeoutMs=3500,
):Promise<{kind:'ready';booking:Row}|{kind:'missing'|'unavailable'}>{
 try{
  const result=await withRequestDeadline(timeoutMs,read)
  if(result?.status===401||result?.status===403||result?.error?.code==='42501')
   return {kind:'missing'}
  if(result?.error!==null||result.status!==200||result.data===undefined)return {kind:'unavailable'}
  if(result.data===null)return {kind:'missing'}
  const found=eventArtistId(result.data.id),scope=eventArtistId(result.data.event_id)
  if(!found||!scope)return {kind:'unavailable'}
  if(found!==id||event&&scope!==event)return {kind:'missing'}
  return {kind:'ready',booking:result.data}
 }catch{return {kind:'unavailable'}}
}
