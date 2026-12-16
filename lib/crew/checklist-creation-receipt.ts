import {parseAcceptLanguage,parseUiLocale} from '../locale-preferences.ts'
import {withRequestDeadline} from '../request-deadline.ts'

const copy={
 nl:'Opslaan is niet bevestigd. Controleer de checklist op deze pagina voordat je opnieuw opslaat.',
 fr:'L’enregistrement n’est pas confirmé. Vérifiez la liste de contrôle sur cette page avant de réessayer.',
 en:'Saving was not confirmed. Check the checklist on this page before saving again.',
 de:'Das Speichern ist nicht bestätigt. Prüfe die Checkliste auf dieser Seite, bevor du erneut speicherst.',
} as const
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const rejected=new Set(['P0001','42501','23503','23505','23514'])

export class ChecklistCreationUnconfirmed extends Error{
 constructor(){super(copy.nl,{cause:'checklist_creation_unconfirmed'});this.name='ChecklistCreationUnconfirmed'}
}

export async function requireChecklistCreation(write:(signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>){
 try{
  const {data,error}=await withRequestDeadline(8000,write)
  if(!error&&typeof data==='string'&&uuid.test(data)&&data!=='00000000-0000-0000-0000-000000000000')return data
  if(error&&typeof error==='object'&&'code' in error&&typeof error.code==='string'&&rejected.has(error.code))return null
 }catch{/* A transport failure is not an authoritative rejection. */}
 throw new ChecklistCreationUnconfirmed()
}

export function checklistCreationUnconfirmedResponse(request:Request){
 const cookie=request.headers.get('cookie')?.split(';').map(value=>value.trim())
  .find(value=>value.startsWith('uptilldawn-language='))?.slice('uptilldawn-language='.length)
 const locale=parseUiLocale(cookie)??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
 return Response.json({code:'checklist_creation_unconfirmed',error:copy[locale]},
  {status:409,headers:{'Cache-Control':'private, no-store'}})
}
