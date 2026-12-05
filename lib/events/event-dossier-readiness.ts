export const endReportCopy={
 nl:{title:'Post-event rapport',summary:'Automatische samenvatting na afsluiten.',planned:'Gepland',attended:'Aanwezig geweest',time:'Geregistreerde werktijd',incidents:'Incidenten',sales:'Netto-inkomsten',unknown:'Niet beschikbaar',incomplete:'Een deel van het rapport is niet beschikbaar. Vernieuw de pagina om opnieuw te proberen.',hours:'u',minutes:'m'},
 fr:{title:'Rapport après événement',summary:'Synthèse automatique après la clôture.',planned:'Prévus',attended:'Présents',time:'Temps de travail enregistré',incidents:'Incidents',sales:'Recettes nettes',unknown:'Indisponible',incomplete:'Une partie du rapport est indisponible. Actualisez la page pour réessayer.',hours:'h',minutes:'min'},
 en:{title:'Post-event report',summary:'Automatic summary after event closure.',planned:'Scheduled',attended:'Attended',time:'Recorded work time',incidents:'Incidents',sales:'Net revenue',unknown:'Unavailable',incomplete:'Part of this report is unavailable. Refresh the page to try again.',hours:'h',minutes:'m'},
 de:{title:'Veranstaltungsbericht',summary:'Automatische Zusammenfassung nach Abschluss.',planned:'Eingeplant',attended:'Anwesend',time:'Erfasste Arbeitszeit',incidents:'Vorfälle',sales:'Nettoeinnahmen',unknown:'Nicht verfügbar',incomplete:'Ein Teil des Berichts ist nicht verfügbar. Lade die Seite erneut.',hours:'Std.',minutes:'Min.'},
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

export function reportedWorkMinutes(sessions:readonly {started_at:string;ended_at:string|null}[]):number|null{
 let minutes=0
 for(const session of sessions){
  if(!session.ended_at)continue
  const difference=Date.parse(session.ended_at)-Date.parse(session.started_at)
  if(!Number.isFinite(difference)||difference<0)return null
  minutes+=Math.round(difference/60000)
 }
 return minutes
}
