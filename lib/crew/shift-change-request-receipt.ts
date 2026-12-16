import {parseAcceptLanguage,parseUiLocale} from '../locale-preferences.ts'
import {withRequestDeadline} from '../request-deadline.ts'

const copy={
 nl:'Aanvraag niet bevestigd. Controleer je dienstaanvragen voordat je opnieuw probeert.',
 fr:'Demande non confirmée. Vérifiez vos demandes de service avant de réessayer.',
 en:'Request not confirmed. Check your shift requests before trying again.',
 de:'Anfrage nicht bestätigt. Prüfe deine Schichtanfragen, bevor du es erneut versuchst.',
} as const
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const rejectedCodes=new Set(['P0001','22023','23502','23503','23505','23514','42501'])
type Reply={data:unknown;error:unknown}

export class ShiftRequestUnconfirmed extends Error{
 constructor(){super(copy.nl,{cause:'shift_request_unconfirmed'});this.name='ShiftRequestUnconfirmed'}
}

export async function confirmShiftRequest(
 submit:(signal:AbortSignal)=>PromiseLike<Reply>, {signal,budget=8000}:{signal?:AbortSignal;budget?:number}={},
):Promise<'confirmed'|'rejected'>{
 try{
  const result=await withRequestDeadline(budget,submit,signal)
  if(result?.error===null&&typeof result.data==='string'&&uuid.test(result.data))return 'confirmed'
  const error=result?.error
  if(error&&typeof error==='object'&&'code' in error&&typeof error.code==='string'&&rejectedCodes.has(error.code))return 'rejected'
 }catch{/* An interrupted response cannot distinguish success from rollback. */}
 throw new ShiftRequestUnconfirmed()
}

export function shiftRequestUnconfirmedResponse(request:Request){
 const cookie=request.headers.get('cookie')?.split(';').map(part=>part.trim())
  .find(part=>part.startsWith('uptilldawn-language='))?.slice('uptilldawn-language='.length)
 const locale=parseUiLocale(cookie)??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
 return Response.json({code:'shift_request_unconfirmed',error:copy[locale]},
  {status:409,headers:{'Cache-Control':'private, no-store'}})
}
