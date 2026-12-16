import {parseAcceptLanguage,parseUiLocale} from '../locale-preferences.ts'
import {withRequestDeadline} from '../request-deadline.ts'

const copy={
 nl:'Opslaan is niet bevestigd. Controleer de noodinformatie voordat je opnieuw opslaat.',
 fr:'L’enregistrement n’est pas confirmé. Vérifiez les informations d’urgence avant de réessayer.',
 en:'Saving was not confirmed. Check the emergency information before trying again.',
 de:'Das Speichern ist nicht bestätigt. Prüfe die Notfallinformationen, bevor du erneut speicherst.',
} as const
const rejectionCodes=new Set(['P0001','42501','23502','23503','23505','23514'])
export class EmergencySaveUnconfirmed extends Error{
 constructor(){super(copy.nl,{cause:'emergency_save_unconfirmed'});this.name='EmergencySaveUnconfirmed'}
}

// The existing RPC returns void and notifies assigned crew. Never repeat
// the write automatically if the provider response does not confirm it.
export async function confirmEmergencySave(
 write:(signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>,
 {signal,budget=8000}:{signal?:AbortSignal;budget?:number}={},
){
 try{
  const result=await withRequestDeadline(budget,write,signal)
  if(result?.error===null&&'data' in result&&(result.data===null||result.data===undefined))return true
  const error=result?.error
  if(error&&typeof error==='object'&&'code' in error&&typeof error.code==='string'&&rejectionCodes.has(error.code))return false
 }catch{/* An interruption never confirms the write or its rejection. */}
 throw new EmergencySaveUnconfirmed()
}

export function emergencySaveUnconfirmedResponse(request:Request){
 const cookie=request.headers.get('cookie')?.split(';').map(value=>value.trim())
  .find(value=>value.startsWith('uptilldawn-language='))?.slice('uptilldawn-language='.length)
 const locale=parseUiLocale(cookie)??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
 return Response.json({code:'emergency_save_unconfirmed',error:copy[locale]},
  {status:409,headers:{'Cache-Control':'private, no-store'}})
}
