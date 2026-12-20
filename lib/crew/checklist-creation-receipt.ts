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

const workplaceCopy={
 nl:'De werkplek kon niet worden bevestigd. Er is niets opgeslagen. Probeer opnieuw.',
 fr:'Le poste n’a pas pu être confirmé. Rien n’a été enregistré. Réessayez.',
 en:'The workplace could not be confirmed. Nothing was saved. Try again.',
 de:'Der Arbeitsplatz konnte nicht bestätigt werden. Es wurde nichts gespeichert. Versuche es erneut.',
} as const
export class ChecklistWorkplaceUnavailable extends Error{
 constructor(){super(workplaceCopy.nl,{cause:'checklist_workplace_unavailable'});this.name='ChecklistWorkplaceUnavailable'}
}
export async function readChecklistWorkplaceEvent(
 workplace:string,read:(signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>,parent?:AbortSignal,
):Promise<string|null>{
 try{
  const {data,error}=await withRequestDeadline(3500,read,parent)
  if(error===null){
   if(data===null)return null
   if(data&&typeof data==='object'&&!Array.isArray(data)){
    const row=data as {id?:unknown;event_id?:unknown}
    if(row.id===workplace&&typeof row.event_id==='string'&&uuid.test(row.event_id)&&
       row.event_id!=='00000000-0000-0000-0000-000000000000')return row.event_id
   }
  }
 }catch{/* No write has started; the operator can safely retry. */}
 throw new ChecklistWorkplaceUnavailable()
}

export class ChecklistCreationUnconfirmed extends Error{
 constructor(){super(copy.nl,{cause:'checklist_creation_unconfirmed'});this.name='ChecklistCreationUnconfirmed'}
}

export async function requireChecklistCreation(write:(signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>,parent?:AbortSignal){
 try{
  const {data,error}=await withRequestDeadline(8000,write,parent)
  if(error===null&&typeof data==='string'&&uuid.test(data)&&data!=='00000000-0000-0000-0000-000000000000')return data
  if(error&&typeof error==='object'&&'code' in error&&typeof error.code==='string'&&rejected.has(error.code))return null
 }catch{/* A transport failure is not an authoritative rejection. */}
 throw new ChecklistCreationUnconfirmed()
}

export function checklistCreationUnconfirmedResponse(request:Request,preflight=false){
 const cookie=request.headers.get('cookie')?.split(';').map(value=>value.trim())
  .find(value=>value.startsWith('uptilldawn-language='))?.slice('uptilldawn-language='.length)
 const locale=parseUiLocale(cookie)??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
 return Response.json(preflight?{code:'checklist_workplace_unavailable',error:workplaceCopy[locale]}:
  {code:'checklist_creation_unconfirmed',error:copy[locale]},
  {status:preflight?503:409,headers:{'Cache-Control':'private, no-store'}})
}
