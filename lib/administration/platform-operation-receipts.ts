import {parseAcceptLanguage,parseUiLocale,type SupportedUiLocale} from '../locale-preferences.ts'
import {postgresJsonTimestamp} from '../postgres-json-timestamp.ts'
import {withRequestDeadline} from '../request-deadline.ts'

const settingsOps=new Set(['upt_set_feature_rollout','upt_restore_platform_configuration','upt_save_automation_rule','upt_update_inventory_asset_form'])
const settingsRejected={
 nl:'De instelling is geweigerd. Controleer je invoer en laad het overzicht opnieuw.',
 fr:'Le paramètre a été refusé. Vérifiez la saisie et rechargez le tableau.',
 en:'The setting was rejected. Check your input and reload the overview.',
 de:'Die Einstellung wurde abgelehnt. Prüfe deine Eingaben und lade die Übersicht neu.',
} as const
const operations=new Set(['upt_generate_planning_recommendations','upt_apply_planning_recommendation',
 'upt_dismiss_planning_recommendation','upt_generate_event_report','upt_snapshot_platform_configuration',
 'upt_capture_event_template','upt_apply_event_template',...settingsOps])
const copy={
 nl:['Wijziging bevestigd.','De wijziging is niet bevestigd. Controleer het overzicht vóór je opnieuw probeert.','Overzicht opnieuw laden','De wijziging is geweigerd. Controleer of het evenement of voorstel nog beschikbaar is.'],
 fr:['Modification confirmée.','La modification n’est pas confirmée. Vérifiez le tableau avant de réessayer.','Recharger le tableau','La modification a été refusée. Vérifiez si l’événement ou la proposition est toujours disponible.'],
 en:['Change confirmed.','The change is unconfirmed. Check the overview before trying again.','Reload overview','The change was declined. Check whether the event or recommendation is still available.'],
 de:['Änderung bestätigt.','Die Änderung ist nicht bestätigt. Prüfe zuerst die Übersicht.','Übersicht neu laden','Die Änderung wurde abgelehnt. Prüfe, ob das Event oder der Vorschlag noch verfügbar ist.'],
} as const
export const platformOverviewReadCopy={
 nl:{panels:["evenementen", "planning", "feature rollouts", "kennisbank", "QR-resources", "eventtemplates", "configuratieversies", "personeel", "werkplekken", "rapportage", "herstelstatus", "releasecontrole", "automatiseringen"],partial:'Niet alle platformgegevens konden worden geladen.',recovery:'Herstelstatus niet beschikbaar.',planning:'Planningvoorstellen konden niet worden geladen.',reports:'Evenementrapporten konden niet worden geladen.'},
 fr:{panels:["événements", "planning", "déploiement des fonctionnalités", "base de connaissances", "ressources QR", "modèles d’événement", "versions de configuration", "personnel", "postes de travail", "rapports", "état de récupération", "contrôles de publication", "automatisations"],partial:'Certaines données de la plateforme n’ont pas pu être chargées.',recovery:'État de récupération indisponible.',planning:'Impossible de charger les propositions de planning.',reports:'Impossible de charger les rapports d’événement.'},
 en:{panels:["events", "planning", "feature rollouts", "knowledge base", "QR resources", "event templates", "configuration versions", "staff", "workplaces", "reports", "recovery status", "release checks", "automations"],partial:'Some platform data could not be loaded.',recovery:'Recovery status unavailable.',planning:'Could not load planning recommendations.',reports:'Could not load event reports.'},
 de:{panels:["Events", "Planung", "Funktions-Rollouts", "Wissensdatenbank", "QR-Ressourcen", "Eventvorlagen", "Konfigurationsversionen", "Personal", "Arbeitsplätze", "Berichte", "Wiederherstellungsstatus", "Freigabeprüfungen", "Automatisierungen"],partial:'Einige Plattformdaten konnten nicht geladen werden.',recovery:'Wiederherstellungsstatus nicht verfügbar.',planning:'Planungsvorschläge konnten nicht geladen werden.',reports:'Eventberichte konnten nicht geladen werden.'},
} as const
export function platformOperationCopy(locale:SupportedUiLocale){
 const [saved,unknown,refresh,rejected]=copy[locale]
 return {saved,unknown,refresh,errors:{platform_operation_rejected:rejected}}
}
export function platformSettingsCopy(locale:SupportedUiLocale){
 const messages=platformOperationCopy(locale)
 return {...messages,errors:{platform_operation_rejected:settingsRejected[locale]}}
}
export class PlatformOperationFailure extends Error{
 readonly kind:'unknown'|'rejected'
 readonly setting:boolean
 constructor(kind:'unknown'|'rejected',setting=false){
  super(kind==='rejected'&&setting?settingsRejected.nl:copy.nl[kind==='unknown'?1:3],{cause:'platform_operation_'+kind})
  this.kind=kind
  this.setting=setting
 }
}
export function platformOperationFailure(request:Request,error:PlatformOperationFailure){
 const cookie=request.headers.get('cookie')?.split(';').map(part=>part.trim())
  .find(part=>part.startsWith('uptilldawn-language='))?.slice('uptilldawn-language='.length)
 const locale=parseUiLocale(cookie)??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
 return Response.json({code:error.cause,error:error.setting&&error.kind==='rejected'?settingsRejected[locale]:copy[locale][error.kind==='unknown'?1:3]},
  {status:error.kind==='unknown'?409:422,headers:{'Cache-Control':'private, no-store'}})
}
const identifier=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const confirmedIdentifier=(value:unknown):value is string=>
 typeof value==='string'&&identifier.test(value)&&value!=='00000000-0000-0000-0000-000000000000'
// A workplace belongs to one event. Use its confirmed event, never an
// unscoped article if the event selector was intentionally left empty.
export async function knowledgeArticleEvent(
 event:string|null,workplace:string|null,
 read:(id:string,signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>,
 signal?:AbortSignal,
){
 if(!workplace)return event
 let result:{data:unknown;error:unknown}
 try{result=await withRequestDeadline(3500,deadline=>read(workplace,deadline),signal)}
 catch{throw new PlatformOperationFailure('rejected',true)}
 const row=result?.data as {id?:unknown;event_id?:unknown}|null
 if(result?.error!==null||!confirmedIdentifier(row?.id)||row.id.toLowerCase()!==workplace.toLowerCase()||
  !confirmedIdentifier(row.event_id)||(event&&event.toLowerCase()!==row.event_id.toLowerCase()))
  throw new PlatformOperationFailure('rejected',true)
 return row.event_id
}
const nonNegativeCount=(value:unknown)=>typeof value==='number'&&Number.isInteger(value)&&value>=0&&value<=2147483647
const reportCounts=['plannedCrew','attendedCrew','noShows','incidents','completedTasks','incompleteTasks','missingItems','damagedItems'] as const
const nonNegativeSafeInteger=(value:unknown):value is number=>
 typeof value==='number'&&Number.isSafeInteger(value)&&value>=0

function validReport(data:unknown,event:unknown){
 if(!confirmedIdentifier(event)||!data||typeof data!=='object'||Array.isArray(data))return false
 const snapshot=data as Record<string,unknown>
 if(snapshot.eventId!==event||!postgresJsonTimestamp(snapshot.generatedAt)||snapshot.costEstimateOnly!==true||
  !reportCounts.every(key=>nonNegativeCount(snapshot[key])))return false
 const {plannedMinutes,workedMinutes,breakMinutes,netWorkedMinutes,varianceMinutes}=snapshot
 if(!nonNegativeSafeInteger(plannedMinutes)||!nonNegativeSafeInteger(workedMinutes)||!nonNegativeSafeInteger(breakMinutes)||
  !nonNegativeSafeInteger(netWorkedMinutes)||!nonNegativeSafeInteger(snapshot.missingValueCents)||
  !nonNegativeSafeInteger(snapshot.damagedValueCents)||!nonNegativeSafeInteger(snapshot.estimatedStaffCostCents))return false
 return netWorkedMinutes===Math.max(0,workedMinutes-breakMinutes)&&varianceMinutes===netWorkedMinutes-plannedMinutes
}
function valid(options:string,data:unknown,event:unknown){
 switch(options){
  case 'upt_generate_planning_recommendations':return nonNegativeCount(data)
  case 'upt_snapshot_platform_configuration':
  case 'upt_capture_event_template':
  case 'upt_apply_event_template':
  case 'upt_apply_planning_recommendation':return confirmedIdentifier(data)
  case 'upt_dismiss_planning_recommendation':
  case 'upt_set_feature_rollout':
  case 'upt_restore_platform_configuration':
  case 'upt_save_automation_rule':
  case 'upt_update_inventory_asset_form':return data===null
  case 'upt_generate_event_report':return validReport(data,event)
  default:return false
 }
}
type Result={data?:unknown;error?:unknown}

/** Confirm one normal signed Platform operation without replay or claiming a
 * successful draft from a missing count, id, void receipt or event snapshot. */
export async function platformOperationReceipt(
 rpc:string,event:unknown,write:(signal:AbortSignal)=>PromiseLike<Result>,timeout=8000,parent?:AbortSignal,
){
 if(!operations.has(rpc))throw new PlatformOperationFailure('rejected')
 let result:Result
 try{result=await withRequestDeadline(timeout,write,parent)}
 catch{throw new PlatformOperationFailure('unknown')}
 if(result?.error===null&&valid(rpc,result.data,event))return result.data
 const code=(result?.error as {code?:unknown}|null)?.code
 if(typeof code==='string'&&['P0001','22023','23503','23514','42501'].includes(code))
  throw new PlatformOperationFailure('rejected',settingsOps.has(rpc))
 throw new PlatformOperationFailure('unknown')
}
export const eventTemplateSections=['workplaces','briefing','tasks','checklists','inventory'] as const
const validTemplateSections=new Set<string>(eventTemplateSections)
export function platformTemplateSections(form:FormData):string[]{
 const values=form.getAll('section').map(String)
 if(values.length===0||new Set(values).size!==values.length||values.some(value=>!validTemplateSections.has(value)))
  throw new PlatformOperationFailure('rejected')
 return values
}

export const isPlatformOperation=(rpc:string)=>operations.has(rpc)

/** Confirm the exact new row without enabling SDK retries on an uncertain insert. */
export async function confirmPlatformInsert(
 write:(id:string,signal:AbortSignal)=>PromiseLike<Result>,timeout=8000,parent?:AbortSignal,
){
 return confirmPlatformRow(crypto.randomUUID(),write,timeout,parent)
}

/** Verify the exact selected row before reporting a signed write as saved. */
export async function confirmPlatformRow(
 id:string,write:(id:string,signal:AbortSignal)=>PromiseLike<Result>,timeout=8000,parent?:AbortSignal,
){
 if(!confirmedIdentifier(id))throw new PlatformOperationFailure('rejected',true)
 let result:Result
 try{result=await withRequestDeadline(timeout,signal=>write(id,signal),parent)}
 catch{throw new PlatformOperationFailure('unknown')}
 const row=result?.data
 if(result?.error===null&&row&&typeof row==='object'&&!Array.isArray(row)&&'id' in row&&row.id===id)return id
 const code=(result?.error as {code?:unknown}|null)?.code
 if(typeof code==='string'&&['22023','23502','23503','23505','23514','42501'].includes(code))
  throw new PlatformOperationFailure('rejected',true)
 throw new PlatformOperationFailure('unknown')
}
