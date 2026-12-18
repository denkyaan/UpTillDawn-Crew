import {withRequestDeadline} from './request-deadline.ts'

type Operation='insert'|'update'|'delete'
type RpcResult={data:unknown;error:unknown}
const object=(value:unknown):value is Record<string,unknown>=>Boolean(value&&typeof value==='object'&&!Array.isArray(value))
const invalidInput=/^(Unknown table|Invalid operation|Row too large|Primary key and original row required|Invalid primary key|Values required|Expected exactly one row|Unknown or generated column: .+)$/
const unconfirmed={status:503,body:{error:'Wijziging niet bevestigd. Controleer de tabel voordat je opnieuw opslaat.'}} as const

/** Shared receipt contract for both runtimes. An unknown write is not safe to retry. */
export async function confirmedGodDataMutation(
 operation:Operation, submitOnce:(signal:AbortSignal)=>PromiseLike<RpcResult>, parent?:AbortSignal,
){
 const result=await withRequestDeadline(8500,submitOnce,parent).catch(()=>null)
 if(!result)return unconfirmed
 const {data,error}=result
 if(object(error)&&typeof error.code==='string'){
  if(error.code==='P0001'&&error.message==='Row changed; reload before saving')
   return {status:409,body:{error:'Deze rij is intussen gewijzigd. Laad de gegevens opnieuw.'}} as const
  if(/^(22|23)[0-9A-Z]{3}$/.test(error.code)||
    error.code==='P0001'&&typeof error.message==='string'&&invalidInput.test(error.message))
   return {status:400,body:{error:'Wijziging geweigerd: controleer verplichte velden, gegevenstypes en gekoppelde records.'}} as const
 }
 if(error||!object(data)||data.ok!==true||
   (operation==='delete'?data.row!==null:!object(data.row)||!Object.keys(data.row).length))
  return unconfirmed
 return {status:200,body:data} as const
}
