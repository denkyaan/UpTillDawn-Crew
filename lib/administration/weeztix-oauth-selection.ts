import {withRequestDeadline} from '../request-deadline.ts'

type Lookup={data:unknown;error:unknown}

/** A missing row is distinct from an interruption or an unusable reply. */
export async function confirmedWeeztixEvent(
 eventId:string,signal:AbortSignal,read:(signal:AbortSignal)=>PromiseLike<Lookup>,timeoutMs=4500,
):Promise<'confirmed'|'missing'|'unavailable'>{
 try{
  const result=await withRequestDeadline(timeoutMs,read,signal)
  if(result?.error!==null)return 'unavailable'
  const value=result.data
  if(value===null)return 'missing'
  if(!value||typeof value!=='object'||Array.isArray(value))return 'unavailable'
  const id=(value as {id?:unknown}).id
  return typeof id==='string'&&id.toLowerCase()===eventId.toLowerCase()?'confirmed':'unavailable'
 }catch{return 'unavailable'}
}

/** Use the platform credentials together, or the legacy stored pair together. */
export function weeztixClientPair(
 clientId:string|undefined,clientSecret:string|undefined,stored?:Readonly<Record<string,string|undefined>>|null,
){
 if(clientId&&clientId.length>=3&&clientSecret)return {clientId,clientSecret}
 const savedId=stored?.WEEZTIX_CLIENT_ID,savedSecret=stored?.WEEZTIX_CLIENT_SECRET
 return savedId&&savedId.length>=3&&savedSecret?{clientId:savedId,clientSecret:savedSecret}:null
}
