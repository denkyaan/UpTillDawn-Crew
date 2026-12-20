import {safeNotificationPath} from './portal-access.ts'
import {parseAcceptLanguage,parseUiLocale,type SupportedUiLocale} from './locale-preferences.ts'
import {withRequestDeadline} from './request-deadline.ts'

const key=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const qrTypes=new Set(['workplace','inventory','document','checklist','task','knowledge'])
export function qrResourceRoute(value:unknown){
 if(typeof value!=='string'||value.length>500||value.includes('://'))return null
 const path=safeNotificationPath(value)
 if(path==='/notifications'&&value!==path)return null
 const pathname=path.split(/[?#]/,1)[0].toLowerCase()
 if(pathname==='/q'||pathname.startsWith('/q/')||
  pathname==='/portals/switch'||pathname.startsWith('/portals/switch/'))return null
 return path
}
const copy={
 nl:['QR-code aangemaakt.','Aanmaken niet bevestigd. Controleer eerst de QR-lijst vóór je opnieuw probeert.','QR-lijst opnieuw laden','Kies een geldige interne route en een werkplek bij het gekozen evenement.'],
 fr:['Code QR créé.','Création non confirmée. Vérifiez la liste des codes QR avant de réessayer.','Recharger la liste QR','Choisissez un chemin interne valide et un poste de l’événement sélectionné.'],
 en:['QR code created.','Creation unconfirmed. Check the QR list before trying again.','Reload QR list','Choose a valid internal path and a workplace in the selected event.'],
 de:['QR-Code erstellt.','Erstellung nicht bestätigt. Prüfe zuerst die QR-Liste.','QR-Liste neu laden','Wähle einen gültigen internen Pfad und einen Arbeitsplatz des ausgewählten Events.'],
} as const
const workplaceReadFailure={
 nl:'De werkplek kon niet worden gecontroleerd. Er is geen QR-code aangemaakt. Probeer opnieuw.',
 en:'The workplace could not be verified. No QR code was created. Try again.',
 fr:'Le poste n’a pas pu être vérifié. Aucun code QR n’a été créé. Réessayez.',
 de:'Der Arbeitsplatz konnte nicht geprüft werden. Es wurde kein QR-Code erstellt. Versuche es erneut.',
} as const
const qrFormHelp={
 nl:{submit:'QR-code aanmaken',allEvents:'Geen specifiek evenement',allWorkplaces:'Geen specifieke werkplek',title:'Kies een herkenbare naam voor de QR-lijst.',type:'Kies welk soort onderdeel de code opent.',event:'Laat leeg voor een algemene code, of kies een evenement.',workplace:'Optioneel. Een werkplek moet bij het gekozen evenement horen.'},
 en:{submit:'Create QR code',allEvents:'No specific event',allWorkplaces:'No specific workplace',title:'Use a name you will recognize in the QR list.',type:'Choose what kind of item the code opens.',event:'Leave blank for a general code, or select an event.',workplace:'Optional. The workplace must belong to the selected event.'},
 fr:{submit:'Créer le code QR',allEvents:'Aucun événement spécifique',allWorkplaces:'Aucun poste spécifique',title:'Donnez un nom reconnaissable dans la liste des codes QR.',type:'Choisissez le type d’élément ouvert par le code.',event:'Laissez vide pour un code général ou sélectionnez un événement.',workplace:'Facultatif. Le poste doit appartenir à l’événement choisi.'},
 de:{submit:'QR-Code erstellen',allEvents:'Keine bestimmte Veranstaltung',allWorkplaces:'Kein bestimmter Arbeitsplatz',title:'Wähle einen Namen, den du in der QR-Liste wiedererkennst.',type:'Wähle die Art des Elements, das der Code öffnet.',event:'Lass das Feld für einen allgemeinen Code leer oder wähle eine Veranstaltung.',workplace:'Optional. Der Arbeitsplatz muss zur gewählten Veranstaltung gehören.'},
} as const
export const qrRegistrationFieldHelp=(locale:SupportedUiLocale)=>qrFormHelp[locale]
export const qrRegistrationFields={
 nl:{title:'Naam van de QR-code',type:'Waar verwijst de code naar?',event:'Evenement',workplace:'Werkplek',route:'Interne route',help:'Bijvoorbeeld /inventory. Kies geen externe link of portaalwissel.',types:['Werkplek','Inventaris','Document','Checklist','Taak','Kennisartikel']},
 fr:{title:'Nom du code QR',type:'Destination du code',event:'Événement',workplace:'Poste',route:'Chemin interne',help:'Par exemple /inventory. N’utilisez pas de lien externe ni de changement de portail.',types:['Poste','Inventaire','Document','Checklist','Tâche','Article']},
 en:{title:'QR code name',type:'What does the code open?',event:'Event',workplace:'Workplace',route:'Internal path',help:'For example /inventory. Do not use an external link or portal switch.',types:['Workplace','Inventory','Document','Checklist','Task','Knowledge article']},
 de:{title:'Name des QR-Codes',type:'Ziel des QR-Codes',event:'Event',workplace:'Arbeitsplatz',route:'Interner Pfad',help:'Zum Beispiel /inventory. Verwende keinen externen Link oder Portalwechsel.',types:['Arbeitsplatz','Inventar','Dokument','Checkliste','Aufgabe','Wissensartikel']},
} as const
export function qrResourceRegistrationMessages(locale:SupportedUiLocale){
 const [saved,unknown,refresh,rejected]=copy[locale]
 return {saved,unknown,refresh,errors:{qr_registration_rejected:rejected,qr_registration_read:workplaceReadFailure[locale]}}
}
type QrFailureKind='unknown'|'rejected'|'read'
const failureMessage=(locale:SupportedUiLocale,kind:QrFailureKind)=>
 kind==='read'?workplaceReadFailure[locale]:copy[locale][kind==='unknown'?1:3]
export class QrRegistrationFailure extends Error{
 readonly kind:QrFailureKind
 constructor(kind:QrFailureKind){super(failureMessage('nl',kind),{cause:'qr_registration_'+kind});this.kind=kind}
}
export function qrRegistrationFailure(request:Request,error:QrRegistrationFailure){
 const cookie=request.headers.get('cookie')?.split(';').map(part=>part.trim())
  .find(part=>part.startsWith('uptilldawn-language='))?.slice('uptilldawn-language='.length)
 const locale=parseUiLocale(cookie)??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
 return Response.json({code:error.cause,error:failureMessage(locale,error.kind)},
  {status:error.kind==='unknown'?409:422,headers:{'Cache-Control':'private, no-store'}})
}
type Result={data?:unknown;error?:unknown}
export type QrRegistrationArgs={
 p_event:string|null;p_workplace:string|null;p_resource_type:string;p_resource_id:string|null;p_title:string;p_route:string
}
/** PostgREST builder returned by the signed RPC in both runtimes. */
export type QrCreateQuery={
 retry:(enabled:false)=>{abortSignal:(signal:AbortSignal)=>PromiseLike<Result>}
}
export type QrCreateRpc=(name:'upt_create_qr_resource',args:QrRegistrationArgs)=>QrCreateQuery
export async function registerOperationalQr(
 form:FormData,workplaceRead:(id:string,signal:AbortSignal)=>PromiseLike<Result>,
 create:(args:QrRegistrationArgs,signal:AbortSignal)=>PromiseLike<Result>,parent?:AbortSignal,
){
 const readText=(name:string)=>{
  const values=form.getAll(name)
  if(values.length===0)return ''
  if(values.length!==1||typeof values[0]!=='string')throw new QrRegistrationFailure('rejected')
  return values[0].trim()
 }
 const event=readText('event_id').toLowerCase(),workplace=readText('workplace_id').toLowerCase()
 const resource=readText('resource_id').toLowerCase(),type=readText('resource_type')
 const title=readText('title'),route=qrResourceRoute(readText('route'))
 if((event&&!key.test(event))||(workplace&&!key.test(workplace))||(resource&&!key.test(resource))||
   !qrTypes.has(type)||!title||title.length>200||!route)throw new QrRegistrationFailure('rejected')
 let eventId=event||null
 if(workplace){
  let reply:Result
  try{reply=await withRequestDeadline(5000,signal=>workplaceRead(workplace,signal),parent)}
  catch{throw new QrRegistrationFailure('read')}
  if(reply?.error!==null)throw new QrRegistrationFailure('read')
  if(reply.data===null)throw new QrRegistrationFailure('rejected')
  const row=reply.data as {id?:unknown;event_id?:unknown}|undefined
  if(row?.id!==workplace||typeof row.event_id!=='string'||!key.test(row.event_id))
   throw new QrRegistrationFailure('read')
  if(event&&event!==row.event_id)throw new QrRegistrationFailure('rejected')
  if(parent?.aborted)throw new QrRegistrationFailure('read')
  eventId=row.event_id
 }
 let result:Result
 try{result=await withRequestDeadline(8000,signal=>create({
  p_event:eventId,p_workplace:workplace||null,p_resource_type:type,p_resource_id:resource||null,p_title:title,p_route:route,
 },signal),parent)}
 catch{throw new QrRegistrationFailure('unknown')}
 if(result?.error===null&&typeof result.data==='string'&&/^[a-f0-9]{20}$/.test(result.data))return result.data
 const code=(result?.error as {code?:unknown}|null)?.code
 if(typeof code==='string'&&['P0001','22023','23503','23514','42501'].includes(code))
  throw new QrRegistrationFailure('rejected')
 throw new QrRegistrationFailure('unknown')
}
