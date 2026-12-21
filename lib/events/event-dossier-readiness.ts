import {readCompleteRowPages} from '../complete-row-pages.ts'

export type ReadinessDetails={
 missingResponsibles:Array<{workplaceId:string;name:string}>
 missingBriefings:Array<{workplaceId:string;name:string}>
 missingOpeningChecklists:Array<{workplaceId:string;name:string}>
}

export type EventCommandSnapshot={
 event:{id:string;name:string;status:string;startAt:string;endAt:string;ended:boolean;registrationDeadline:string|null;maxJoiners:number|null}
 staffing:{workplaces:number;responsibles:number;targetStaff:number;scheduledCrew:number;confirmedMembers:number;waitlist:number}
 briefing:{required:number;acknowledged:number}
 checklists:{openingTotal:number;openingCompleted:number;closingTotal:number;closingCompleted:number}
 inventory:{items:number;lowStock:number;missing:number;damaged:number;assets:number;consumables:number}
 operations:{openIncidents:number;activeSessions:number;guestlistEntries:number;guestSpots:number;guestCheckedIn:number}
 sales:{netCents:number;merchCents:number;tokenCents:number}
 readiness:{responsiblesReady:boolean;staffingReady:boolean;briefingReady:boolean;openingReady:boolean;inventoryReady:boolean;noOpenIncidents:boolean}
}

const record=(value:unknown):value is Record<string,unknown>=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value)
const finiteDate=(value:unknown)=>typeof value==='string'&&value.length>0&&Number.isFinite(Date.parse(value))
const nonNegativeCount=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0
const fields=(value:unknown,keys:readonly string[],valid:(input:unknown)=>boolean)=>record(value)&&keys.every(key=>valid(value[key]))

/** A successful status does not establish that the signed payload belongs to
 * the URL's event, or that its derived operational controls are safe to show. */
export function parseEventCommandSnapshot(value:unknown,eventId:string):EventCommandSnapshot|null{
 if(!record(value)||!record(value.event)||value.event.id!==eventId)return null
 const {event}=value
 if(typeof event.name!=='string'||!event.name.trim()||typeof event.status!=='string'||!event.status.trim()||
  typeof event.ended!=='boolean'||!finiteDate(event.startAt)||!finiteDate(event.endAt)||
  (event.registrationDeadline!==null&&!finiteDate(event.registrationDeadline))||
  (event.maxJoiners!==null&&!nonNegativeCount(event.maxJoiners)))return null
 if(!fields(value.staffing,['workplaces','responsibles','targetStaff','scheduledCrew','confirmedMembers','waitlist'],nonNegativeCount)||
    !fields(value.briefing,['required','acknowledged'],nonNegativeCount)||
    !fields(value.checklists,['openingTotal','openingCompleted','closingTotal','closingCompleted'],nonNegativeCount)||
    !fields(value.inventory,['items','lowStock','missing','damaged','assets','consumables'],nonNegativeCount)||
    !fields(value.operations,['openIncidents','activeSessions','guestlistEntries','guestSpots','guestCheckedIn'],nonNegativeCount)||
    !fields(value.sales,['netCents','merchCents','tokenCents'],Number.isSafeInteger)||
    !fields(value.readiness,['responsiblesReady','staffingReady','briefingReady','openingReady','inventoryReady','noOpenIncidents'],entry=>typeof entry==='boolean'))return null
 return value as unknown as EventCommandSnapshot
}

export function parseEventReadinessDetails(value:unknown):ReadinessDetails|null{
 if(!record(value))return null
 for(const key of ['missingResponsibles','missingBriefings','missingOpeningChecklists']){
  const list=value[key]
  if(!Array.isArray(list)||list.some(item=>!record(item)||typeof item.workplaceId!=='string'||!item.workplaceId||
    typeof item.name!=='string'||!item.name.trim()))return null
 }
 return value as unknown as ReadinessDetails
}

export const dossierRetryCopy={
 nl:['Evenementdossier niet beschikbaar','Het gekozen evenement kon niet worden bevestigd.','Opnieuw proberen','Werkpleknoden konden niet worden gecontroleerd.'],
 fr:['Dossier événement indisponible','L’événement sélectionné n’a pas pu être confirmé.','Réessayer','Les besoins des postes n’ont pas pu être vérifiés.'],
 en:['Event case unavailable','The selected event could not be confirmed.','Try again','Workplace requirements could not be checked.'],
 de:['Veranstaltungsakte nicht verfügbar','Die gewählte Veranstaltung konnte nicht bestätigt werden.','Erneut versuchen','Die Anforderungen an die Arbeitsplätze konnten nicht geprüft werden.'],
} as const

export const endReportCopy={
 nl:{title:'Post-event rapport',summary:'Automatische samenvatting na afsluiten.',planned:'Gepland',attended:'Aanwezig geweest',time:'Brutoduur werksessies',timeHelp:'Inclusief pauzes. Bekijk de werkstaten voor de netto-uren.',timeOpen:'Niet volledig: er loopt nog een werksessie.',incidents:'Incidenten',unknown:'Niet beschikbaar',incomplete:'Een deel van het rapport is niet beschikbaar. Vernieuw de pagina om opnieuw te proberen.',hours:'u',minutes:'m'},
 fr:{title:'Rapport après événement',summary:'Synthèse automatique après la clôture.',planned:'Prévus',attended:'Présents',time:'Durée brute des sessions',timeHelp:'Pauses comprises. Consultez les relevés pour les heures nettes.',timeOpen:'Total incomplet : une session de travail est encore ouverte.',incidents:'Incidents',unknown:'Indisponible',incomplete:'Une partie du rapport est indisponible. Actualisez la page pour réessayer.',hours:'h',minutes:'min'},
 en:{title:'Post-event report',summary:'Automatic summary after event closure.',planned:'Scheduled',attended:'Attended',time:'Gross session time',timeHelp:'Includes breaks. See timesheets for net hours.',timeOpen:'Incomplete: a work session is still open.',incidents:'Incidents',unknown:'Unavailable',incomplete:'Part of this report is unavailable. Refresh the page to try again.',hours:'h',minutes:'m'},
 de:{title:'Veranstaltungsbericht',summary:'Automatische Zusammenfassung nach Abschluss.',planned:'Eingeplant',attended:'Anwesend',time:'Bruttodauer der Arbeitssitzungen',timeHelp:'Einschließlich Pausen. Die Nettozeit steht im Arbeitszeitnachweis.',timeOpen:'Unvollständig: Eine Arbeitssitzung ist noch offen.',incidents:'Vorfälle',unknown:'Nicht verfügbar',incomplete:'Ein Teil des Berichts ist nicht verfügbar. Lade die Seite erneut.',hours:'Std.',minutes:'Min.'},
} as const

/** A confirmed denial is not a transient service failure. Unknown read errors
 * must not manufacture an empty result or suggest that access was revoked. */
export function mayRetryEventDossier(error:{code?:string;message?:string}):boolean{
 if(error.code==='P0001'&&['Aanmelden vereist.','Geen toegang.','Evenement niet gevonden.'].includes(error.message??''))return false
 return !['42501','28000','28P01','22P02','PGRST116','PGRST301','PGRST302','PGRST303'].includes(error.code??'')
}

/** Never translate a failed or silently truncated signed read into a count. */
export function completeEventReportRows<T>(result:{data:readonly T[]|null;count:number|null;error:unknown}):readonly T[]|null{
 if(result.error!==null||!Array.isArray(result.data)||result.count!==result.data.length)return null
 return result.data
}

export function recordedGrossMinutes(sessions:readonly {started_at:string;ended_at:string|null}[]):number|null{
 let elapsed=0
 for(const session of sessions){
  if(session.ended_at===null)return null
  const difference=Date.parse(session.ended_at)-Date.parse(session.started_at)
  if(!Number.isSafeInteger(difference)||difference<0)return null
  elapsed+=difference
  if(!Number.isSafeInteger(elapsed))return null
 }
 return Math.round(elapsed/60000)
}

type EventCrewReportPage<T>={data:T[]|null;count:number|null;error:unknown}

/** Keep signed event report reads bounded without mistaking the server's row
 * cap for a complete event. A subsequent page must confirm the same count. */
export async function readEventCrewReportPages<T extends {id:string}>(
 load:(from:number,to:number,signal:AbortSignal)=>PromiseLike<EventCrewReportPage<T>>,
 signal:AbortSignal,
){
 const unavailable='event_crew_report_pages_unavailable'
 const data=await readCompleteRowPages(async (from,to)=>{
  const reply=await load(from,to,signal)
  if(reply?.error!==null)throw Error(unavailable)
  return reply
 },row=>row?.id,unavailable,signal)
 return {data,count:data.length,error:null}
}

type EventCrewReportRead={data:readonly unknown[]|null;count:number|null;error:unknown}
const nonBlank=(value:unknown):value is string=>typeof value==='string'&&value.trim().length>0
function exactEventCrewRows(result:EventCrewReportRead,eventId:string){
 const rows=completeEventReportRows(result)
 const seen=new Set<string>()
 if(!rows)return null
 const confirmed:Array<Record<string,unknown>&{user_id:string}>=[]
 for(const row of rows){
  if(!record(row)||row.event_id!==eventId||!nonBlank(row.id)||seen.has(row.id)||!nonBlank(row.user_id))return null
  seen.add(row.id)
  confirmed.push({...row,user_id:row.user_id})
 }
 return confirmed
}

export function exactPlannedCrewCount(result:EventCrewReportRead,eventId:string):number|null{
 const rows=exactEventCrewRows(result,eventId)
 return rows?new Set(rows.map(row=>row.user_id)).size:null
}

export function exactWorkedCrewSummary(result:EventCrewReportRead,eventId:string):{attendedCrew:number;grossMinutes:number|null;hasOpenSession:boolean}|null{
 const rows=exactEventCrewRows(result,eventId)
 if(!rows)return null
 const sessions=[]
 for(const row of rows){
  const {started_at,ended_at}=row
  if(typeof started_at!=='string'||!finiteDate(started_at))return null
  if(ended_at!==null&&(typeof ended_at!=='string'||!finiteDate(ended_at)||Date.parse(ended_at)<Date.parse(started_at)))return null
  sessions.push({started_at,ended_at})
 }
 return {attendedCrew:new Set(rows.map(row=>row.user_id)).size,
  grossMinutes:recordedGrossMinutes(sessions),hasOpenSession:sessions.some(row=>row.ended_at===null)}
}

export function exactOperationalAlerts<T extends {id:string;event_id:string}>(
 result:{data:readonly T[]|null;count:number|null;error:unknown},eventId:string,
):readonly T[]|null{
 const rows=completeEventReportRows(result)
 const seen=new Set<string>()
 if(!rows)return null
 for(const row of rows){
  if(!row||row.event_id!==eventId||typeof row.id!=='string'||!row.id||seen.has(row.id))return null
  seen.add(row.id)
 }
 return rows
}

export const eventAlertCopy={
 nl:{title:'Operationele anomalieën',unavailable:'De meldingen voor dit evenement konden niet volledig gecontroleerd worden.',retry:'Meldingen opnieuw laden',unknown:'Niet bevestigd'},
 fr:{title:'Anomalies opérationnelles',unavailable:'Les alertes de cet événement n’ont pas pu être vérifiées intégralement.',retry:'Recharger les alertes',unknown:'Non confirmé'},
 en:{title:'Operational anomalies',unavailable:'The alerts for this event could not be fully verified.',retry:'Reload alerts',unknown:'Not confirmed'},
 de:{title:'Operative Anomalien',unavailable:'Die Meldungen für diese Veranstaltung konnten nicht vollständig geprüft werden.',retry:'Meldungen neu laden',unknown:'Nicht bestätigt'},
} as const
