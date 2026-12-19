import {parseAcceptLanguage,parseUiLocale} from '../locale-preferences.ts'
import {withRequestDeadline} from '../request-deadline.ts'

const copy={
 nl:'De checkliststatus is niet bevestigd. Controleer de checklist voordat je het opnieuw probeert.',
 fr:'Le statut de la liste n’est pas confirmé. Vérifiez la liste avant de réessayer.',
 en:'Checklist status was not confirmed. Check the checklist before trying again.',
 de:'Der Status ist nicht bestätigt. Prüfe die Checkliste vor einem neuen Versuch.',
} as const
const sqlRejection=new Set(['P0001','42501','22023','23514'])
export class ChecklistLifecycleUnconfirmed extends Error{
 constructor(){super(copy.nl,{cause:'checklist_lifecycle_unconfirmed'});this.name='ChecklistLifecycleUnconfirmed'}
}

/** The signed close and reopen procedures return void and reject if their prerequisites fail. */
export async function confirmChecklistLifecycle(
 run:(signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>,
 {signal,budget=8000}:{signal?:AbortSignal;budget?:number}={},
){
 try{
  const result=await withRequestDeadline(budget,run,signal)
  if(result?.error===null&&result.data===null)return true
  const error=result?.error
  if(error&&typeof error==='object'&&'code' in error&&typeof error.code==='string'&&sqlRejection.has(error.code))return false
 }catch{/* Without the database response, do not infer that the write failed. */}
 throw new ChecklistLifecycleUnconfirmed()
}

export function checklistLifecycleUnconfirmedResponse(request:Request){
 const cookie=request.headers.get('cookie')?.split(';').map(value=>value.trim())
  .find(value=>value.startsWith('uptilldawn-language='))?.slice('uptilldawn-language='.length)
 const locale=parseUiLocale(cookie)??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
 return Response.json({code:'checklist_lifecycle_unconfirmed',error:copy[locale]},
  {status:409,headers:{'Cache-Control':'private, no-store'}})
}
