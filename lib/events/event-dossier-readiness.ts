export const endReportCopy={
 nl:{title:'Post-event rapport',summary:'Automatische samenvatting na afsluiten.',planned:'Gepland',attended:'Aanwezig geweest',time:'Brutoduur werksessies',timeHelp:'Inclusief pauzes. Bekijk de werkstaten voor de netto-uren.',timeOpen:'Niet volledig: er loopt nog een werksessie.',incidents:'Incidenten',sales:'Netto-inkomsten',unknown:'Niet beschikbaar',incomplete:'Een deel van het rapport is niet beschikbaar. Vernieuw de pagina om opnieuw te proberen.',hours:'u',minutes:'m'},
 fr:{title:'Rapport après événement',summary:'Synthèse automatique après la clôture.',planned:'Prévus',attended:'Présents',time:'Durée brute des sessions',timeHelp:'Pauses comprises. Consultez les relevés pour les heures nettes.',timeOpen:'Total incomplet : une session de travail est encore ouverte.',incidents:'Incidents',sales:'Recettes nettes',unknown:'Indisponible',incomplete:'Une partie du rapport est indisponible. Actualisez la page pour réessayer.',hours:'h',minutes:'min'},
 en:{title:'Post-event report',summary:'Automatic summary after event closure.',planned:'Scheduled',attended:'Attended',time:'Gross session time',timeHelp:'Includes breaks. See timesheets for net hours.',timeOpen:'Incomplete: a work session is still open.',incidents:'Incidents',sales:'Net revenue',unknown:'Unavailable',incomplete:'Part of this report is unavailable. Refresh the page to try again.',hours:'h',minutes:'m'},
 de:{title:'Veranstaltungsbericht',summary:'Automatische Zusammenfassung nach Abschluss.',planned:'Eingeplant',attended:'Anwesend',time:'Bruttodauer der Arbeitssitzungen',timeHelp:'Einschließlich Pausen. Die Nettozeit steht im Arbeitszeitnachweis.',timeOpen:'Unvollständig: Eine Arbeitssitzung ist noch offen.',incidents:'Vorfälle',sales:'Nettoeinnahmen',unknown:'Nicht verfügbar',incomplete:'Ein Teil des Berichts ist nicht verfügbar. Lade die Seite erneut.',hours:'Std.',minutes:'Min.'},
} as const

/** A confirmed denial is not a transient service failure. Unknown read errors
 * must not manufacture an empty result or suggest that access was revoked. */
export function mayRetryEventDossier(error:{code?:string}):boolean{
 return !['42501','28000','28P01','22P02','PGRST116','PGRST301','PGRST302','PGRST303'].includes(error.code??'')
}

/** Never translate a failed or silently truncated signed read into a count. */
export function completeEventReportRows<T>(result:{data:readonly T[]|null;count:number|null;error:unknown}):readonly T[]|null{
 if(result.error||!Array.isArray(result.data)||result.count!==result.data.length)return null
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
