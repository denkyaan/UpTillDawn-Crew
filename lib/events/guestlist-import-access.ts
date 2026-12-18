import {withRequestDeadline} from '../request-deadline.ts'

export const GUESTLIST_ACCESS_UNAVAILABLE='De toegang tot de guestlist kon tijdelijk niet worden gecontroleerd.'
type AccessRequest=PromiseLike<{data:unknown;error:unknown}>&{
 retry?:(active:boolean)=>AccessRequest
 abortSignal?:(signal:AbortSignal)=>AccessRequest
}
export async function guestlistImportAccess(
 readApproved:()=>AccessRequest, readAdmin:()=>AccessRequest, parent:AbortSignal,
):Promise<'allowed'|'denied'|'unavailable'>{
 try{
  return await withRequestDeadline(3500,async signal=>{
   function read(lookup:()=>AccessRequest){
    const query=lookup(),once=query.retry?.(false)??query
    return once.abortSignal?.(signal)??once
   }
   const [approved,admin]=await Promise.all([read(readApproved),read(readAdmin)])
   if(approved?.error!=null||admin?.error!=null||
    typeof approved?.data!=='boolean'||typeof admin?.data!=='boolean')return 'unavailable'
   return approved.data&&admin.data?'allowed':'denied'
  },parent)
 }catch{return 'unavailable'}
}
