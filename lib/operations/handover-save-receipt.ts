import {parseAcceptLanguage,parseUiLocale} from '../locale-preferences.ts'
import {withRequestDeadline} from '../request-deadline.ts'

type Reply={data?:unknown;error?:unknown}
export const handoverSaveCopy={
 nl:'Wijziging niet bevestigd. Controleer de shiftoverdracht voordat je opnieuw probeert.',
 fr:'Modification non confirmée. Vérifiez la passation de service avant de réessayer.',
 en:'Change not confirmed. Check the shift handover before trying again.',
 de:'Änderung nicht bestätigt. Prüfe die Schichtübergabe vor einem neuen Versuch.',
} as const
const sqlRejections=new Set(['P0001','22023','23502','23503','23505','23514','42501'])
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function confirmHandoverWrite(
 mode:'save'|'accept',write:(signal:AbortSignal)=>PromiseLike<Reply>,
 {signal,budget=8000}:{signal?:AbortSignal;budget?:number}={},
):Promise<'confirmed'|'rejected'|'unconfirmed'>{
 try{
  const reply=await withRequestDeadline(budget,write,signal)
  if(reply?.error===null&&'data' in reply&&(mode==='save'
   ?typeof reply.data==='string'&&uuid.test(reply.data)&&reply.data!=='00000000-0000-0000-0000-000000000000'
   :reply.data===null))return 'confirmed'
  const error=reply?.error
  if(error&&typeof error==='object'&&'code' in error&&typeof error.code==='string'&&sqlRejections.has(error.code))return 'rejected'
 }catch{/* A missing response cannot prove either the write or its rollback. */}
 return 'unconfirmed'
}
export function handoverUnconfirmedResponse(request:Request){
 const cookie=request.headers.get('cookie')?.split(';').map(part=>part.trim())
  .find(part=>part.startsWith('uptilldawn-language='))?.slice('uptilldawn-language='.length)
 const locale=parseUiLocale(cookie)??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
 return Response.json({code:'handover_write_unconfirmed',error:handoverSaveCopy[locale]},
  {status:409,headers:{'Cache-Control':'private, no-store'}})
}
