import {parseAcceptLanguage,parseUiLocale,type SupportedUiLocale} from '../locale-preferences.ts'
import {withRequestDeadline} from '../request-deadline.ts'

const copy={
 conflict:{
  nl:'Deze persoon is tijdens deze dienst al verantwoordelijk op een andere werkplek.',
  fr:'Cette personne est déjà responsable d’un autre poste pendant ce service.',
  en:'This person is already responsible for another workplace during this shift.',
  de:'Diese Person ist während dieser Schicht bereits für einen anderen Arbeitsplatz verantwortlich.',
 },
 rejected:{
  nl:'De verantwoordelijke kon niet worden aangepast. Controleer de werkplek en de dienst.',
  fr:'Le responsable n’a pas pu être modifié. Vérifiez le poste et le service.',
  en:'The responsible person could not be changed. Check the workplace and shift.',
  de:'Die verantwortliche Person konnte nicht geändert werden. Prüfe Arbeitsplatz und Schicht.',
 },
 unknown:{
  nl:'De wijziging is niet bevestigd. Controleer Werkplekken vóór je opnieuw probeert.',
  fr:'La modification n’est pas confirmée. Vérifiez les postes avant de réessayer.',
  en:'The change is unconfirmed. Check Workplaces before trying again.',
  de:'Die Änderung ist nicht bestätigt. Prüfe die Arbeitsplätze vor einem neuen Versuch.',
 },
} as const
const saved={nl:'Verantwoordelijke aangepast.',fr:'Responsable modifié.',en:'Responsibility updated.',de:'Verantwortlichkeit aktualisiert.'}
const refresh={nl:'Werkplekken opnieuw laden',fr:'Recharger les postes',en:'Reload workplaces',de:'Arbeitsplätze neu laden'}
export function responsibleAssignmentFormCopy(locale:SupportedUiLocale){
 return {
  saved:saved[locale],refresh:refresh[locale],unknown:copy.unknown[locale],
  errors:{responsible_assignment_conflict:copy.conflict[locale],responsible_assignment_rejected:copy.rejected[locale]},
 }
}
type Failure=keyof typeof copy
export class ResponsibleAssignmentFailure extends Error{
 readonly kind:Failure
 constructor(kind:Failure){super(copy[kind].nl,{cause:'responsible_assignment_'+kind});this.kind=kind}
}
export function responsibleAssignmentFailure(request:Request,error:ResponsibleAssignmentFailure){
 const cookie=request.headers.get('cookie')?.split(';').map(part=>part.trim())
  .find(part=>part.startsWith('uptilldawn-language='))?.slice('uptilldawn-language='.length)
 const locale=parseUiLocale(cookie)??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
 return Response.json({code:error.cause,error:copy[error.kind][locale]},
  {status:error.kind==='unknown'?409:422,headers:{'Cache-Control':'private, no-store'}})
}

/** The one existing signed SQL command changes the role, membership and
 * workplace assignment atomically. Never trail an ambiguous result with a retry. */
export async function confirmResponsibleAssignment(write:(signal:AbortSignal)=>PromiseLike<{data?:unknown;error?:unknown}>,ms=8000,parent?:AbortSignal){
 let result:{data?:unknown;error?:unknown}
 try{result=await withRequestDeadline(ms,write,parent)}
 catch{throw new ResponsibleAssignmentFailure('unknown')}
 if(result?.error===null&&result.data===null)return
 const error=result?.error as {code?:unknown;message?:unknown}|null
 if(error?.code==='P0001'&&error.message==='Deze persoon is al verantwoordelijk op een andere werkplek')
  throw new ResponsibleAssignmentFailure('conflict')
 if(error?.code==='P0001'||error?.code==='42501'||error?.code==='22023')
  throw new ResponsibleAssignmentFailure('rejected')
 throw new ResponsibleAssignmentFailure('unknown')
}
