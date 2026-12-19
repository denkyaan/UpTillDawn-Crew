import {administrationDraftReturnPath,selectedAdministrationDraft} from './event-draft-return.ts'
import {parseAcceptLanguage,parseUiLocale} from '../locale-preferences.ts'
import {withRequestDeadline} from '../request-deadline.ts'

const copy={
 nl:'Opslaan is niet bevestigd. Controleer de evenementconcepten voordat je het opnieuw probeert.',
 fr:'L’enregistrement n’est pas confirmé. Vérifiez les brouillons d’événement avant de réessayer.',
 en:'Saving was not confirmed. Check the event drafts before trying again.',
 de:'Das Speichern ist nicht bestätigt. Prüfe die Veranstaltungsentwürfe vor einem erneuten Versuch.',
} as const
const knownRejection=new Set(['42501','P0001','22023','23514'])
type Result={data:unknown;error:unknown}
type Write=PromiseLike<Result>&{
 retry?:(enabled:boolean)=>Write
 abortSignal?:(signal:AbortSignal)=>PromiseLike<Result>
}
export class DraftSaveUnconfirmed extends Error{
 constructor(){super(copy.nl);this.name='DraftSaveUnconfirmed'}
}
export async function confirmedDraftReturn(write:()=>Write,expected:string,parent?:AbortSignal){
 let result:Result
 try{
  result=await withRequestDeadline(8000,signal=>{
   const operation=write()
   const once=operation.retry?.(false)??operation
   return once.abortSignal?.(signal)??once
  },parent)
 }catch{throw new DraftSaveUnconfirmed()}
 const saved=selectedAdministrationDraft(result?.data)
 if(result?.error===null&&saved&&(!expected||saved===expected.toLowerCase()))return administrationDraftReturnPath(saved)
 const error=result?.error
 if(error&&typeof error==='object'&&'code' in error&&typeof error.code==='string'&&knownRejection.has(error.code)){
  throw Error('Evenementconcept kon niet worden opgeslagen. Controleer je rechten en probeer opnieuw.')
 }
 throw new DraftSaveUnconfirmed()
}

export function draftSaveUnconfirmedResponse(request:Request){
 const language=request.headers.get('cookie')?.split(';').map(value=>value.trim())
  .find(value=>value.startsWith('uptilldawn-language='))?.slice('uptilldawn-language='.length)
 const locale=parseUiLocale(language)??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
 return Response.json({code:'event_draft_save_unconfirmed',error:copy[locale]},
  {status:409,headers:{'Cache-Control':'private, no-store'}})
}
