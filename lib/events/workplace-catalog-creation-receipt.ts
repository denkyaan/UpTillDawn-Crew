import {parseAcceptLanguage,parseUiLocale} from '../locale-preferences.ts'
import {withRequestDeadline} from '../request-deadline.ts'

const messages={
 nl:'De opslag kon niet worden bevestigd. Controleer de standaardinventaris voordat je opnieuw opslaat.',
 fr:'L’enregistrement n’est pas confirmé. Vérifiez l’inventaire standard avant de réessayer.',
 en:'Saving was not confirmed. Check the standard inventory before trying again.',
 de:'Das Speichern ist nicht bestätigt. Prüfe das Standardinventar, bevor du es erneut versuchst.',
} as const
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const rejected=new Set(['P0001','42501','23503','23505','23514'])
export class WorkplaceCatalogCreationUnconfirmed extends Error{
 constructor(){super(messages.nl,{cause:'workplace_catalog_creation_unconfirmed'});this.name='WorkplaceCatalogCreationUnconfirmed'}
}

export async function confirmWorkplaceCatalogCreation(
 write:(signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>,
 {signal,budget=8000}:{signal?:AbortSignal;budget?:number}={}
):Promise<string|null>{
 try{
  const {data,error}=await withRequestDeadline(budget,write,signal)
  if(error===null&&typeof data==='string'&&uuid.test(data)&&data!=='00000000-0000-0000-0000-000000000000')return data
  if(error&&typeof error==='object'&&'code' in error&&typeof error.code==='string'&&rejected.has(error.code))return null
 }catch{/* A transport interruption never confirms the write or its rejection. */}
 throw new WorkplaceCatalogCreationUnconfirmed()
}

export function workplaceCatalogCreationUnconfirmedResponse(request:Request){
 const cookie=request.headers.get('cookie')?.split(';').map(value=>value.trim())
  .find(value=>value.startsWith('uptilldawn-language='))?.slice('uptilldawn-language='.length)
 const locale=parseUiLocale(cookie)??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
 return Response.json({code:'workplace_catalog_creation_unconfirmed',error:messages[locale]},
  {status:409,headers:{'Cache-Control':'private, no-store'}})
}
