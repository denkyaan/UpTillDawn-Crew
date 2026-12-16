import {parseAcceptLanguage,parseUiLocale} from '../locale-preferences.ts'
import {withRequestDeadline} from '../request-deadline.ts'

const messages={
 nl:'De opslag kon niet worden bevestigd. Controleer het evenementenoverzicht voordat je opnieuw opslaat.',
 fr:'L’enregistrement n’est pas confirmé. Vérifiez la liste des événements avant de réessayer.',
 en:'Saving was not confirmed. Check the event list before trying again.',
 de:'Das Speichern ist nicht bestätigt. Prüfe die Veranstaltungsliste, bevor du es erneut versuchst.',
} as const
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const rejected=new Set(['P0001','42501','23503','23505','23514'])
export class EventConfigurationUnconfirmed extends Error{
 constructor(){super(messages.nl,{cause:'event_configuration_unconfirmed'});this.name='EventConfigurationUnconfirmed'}
}

export async function confirmEventConfiguration(
 write:(signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>,
 {sourceId,signal,budget=8000}:{sourceId?:string;signal?:AbortSignal;budget?:number}={}
):Promise<string|null>{
 try{
  const {data,error}=await withRequestDeadline(budget,write,signal)
  if(!error&&typeof data==='string'&&uuid.test(data)&&data!=='00000000-0000-0000-0000-000000000000'&&
    data.toLowerCase()!==sourceId?.toLowerCase())return data
  if(error&&typeof error==='object'&&'code' in error&&typeof error.code==='string'&&rejected.has(error.code))return null
 }catch{/* A transport interruption never confirms the write or its rejection. */}
 throw new EventConfigurationUnconfirmed()
}

export function eventConfigurationUnconfirmedResponse(request:Request){
 const cookie=request.headers.get('cookie')?.split(';').map(value=>value.trim())
  .find(value=>value.startsWith('uptilldawn-language='))?.slice('uptilldawn-language='.length)
 const locale=parseUiLocale(cookie)??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
 return Response.json({code:'event_configuration_unconfirmed',error:messages[locale]},
  {status:409,headers:{'Cache-Control':'private, no-store'}})
}
