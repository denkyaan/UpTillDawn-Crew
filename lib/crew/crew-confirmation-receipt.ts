import {parseAcceptLanguage,parseUiLocale} from '../locale-preferences.ts'
import {withRequestDeadline} from '../request-deadline.ts'

const names=[
 'upt_acknowledge_briefing','upt_acknowledge_personal_instruction',
 'upt_complete_event_onboarding_step','upt_mark_notification_read',
] as const
type CrewConfirmationRpc=typeof names[number]
export function isCrewConfirmationRpc(name:string):name is CrewConfirmationRpc{
 return names.some(value=>value===name)
}
const copy={
 nl:'Wijziging niet bevestigd. Controleer de status voordat je het opnieuw probeert.',
 fr:'La modification n’est pas confirmée. Vérifiez son statut avant de réessayer.',
 en:'The change was not confirmed. Check its status before trying again.',
 de:'Die Änderung ist nicht bestätigt. Prüfe den Status, bevor du es erneut versuchst.',
} as const
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const rejected=new Set(['P0001','42501','22023','23502','23503','23514'])
export class CrewConfirmationUnconfirmed extends Error{
 constructor(){super(copy.nl);this.name='CrewConfirmationUnconfirmed'}
}
export async function confirmCrewAction(
 name:CrewConfirmationRpc,write:(signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>,signal?:AbortSignal,
){
 try{
  const result=await withRequestDeadline(8000,write,signal)
  const data=result?.data,error=result?.error
  if(error===null&&(name==='upt_acknowledge_personal_instruction'?
   typeof data==='string'&&uuid.test(data)&&data!=='00000000-0000-0000-0000-000000000000':data===null))return true
  if(error&&typeof error==='object'&&'code' in error&&typeof error.code==='string'&&rejected.has(error.code))return false
 }catch{/* An interrupted acknowledgement may already be saved. */}
 throw new CrewConfirmationUnconfirmed()
}
export function crewConfirmationUnconfirmedResponse(request:Request){
 const language=request.headers.get('cookie')?.split(';').map(value=>value.trim())
  .find(value=>value.startsWith('uptilldawn-language='))?.slice('uptilldawn-language='.length)
 const locale=parseUiLocale(language)??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
 return Response.json({code:'crew_confirmation_unconfirmed',error:copy[locale]},
  {status:409,headers:{'Cache-Control':'private, no-store'}})
}
