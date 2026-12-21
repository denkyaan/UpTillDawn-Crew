import {postgresJsonTimestamp} from '../postgres-json-timestamp.ts'

type IncidentLocale='nl'|'fr'|'en'|'de'
const catalogue={
 nl:{medical:'Medisch',safety:'Veiligheid',security:'Beveiliging',equipment:'Materiaal',technical:'Technisch',staff:'Personeel',general:'Algemeen',other:'Overig',normal:'Normaal',high:'Hoog',urgent:'Urgent',unknown:'Onbekend'},
 fr:{medical:'Médical',safety:'Sécurité',security:'Sûreté',equipment:'Matériel',technical:'Technique',staff:'Personnel',general:'Général',other:'Autre',normal:'Normale',high:'Élevée',urgent:'Urgente',unknown:'Inconnu'},
 en:{medical:'Medical',safety:'Safety',security:'Security',equipment:'Equipment',technical:'Technical',staff:'Staff',general:'General',other:'Other',normal:'Normal',high:'High',urgent:'Urgent',unknown:'Unknown'},
 de:{medical:'Medizinisch',safety:'Sicherheit',security:'Sicherheitsdienst',equipment:'Ausrüstung',technical:'Technisch',staff:'Personal',general:'Allgemein',other:'Sonstiges',normal:'Normal',high:'Hoch',urgent:'Dringend',unknown:'Unbekannt'},
} as const
const regional={nl:'nl-BE',fr:'fr-BE',en:'en-GB',de:'de-DE'} as const
export function incidentMetadataLabel(value:unknown,locale:IncidentLocale){
 const labels=catalogue[locale]
 return typeof value==='string'&&Object.hasOwn(labels,value)?labels[value as keyof typeof labels]:labels.unknown
}
export function incidentTimeFormatter(locale:IncidentLocale){
 const format=new Intl.DateTimeFormat(regional[locale],{dateStyle:'short',timeStyle:'medium',timeZone:'Europe/Brussels'})
 return (value:string)=>{
  const timestamp=postgresJsonTimestamp(value)
  return timestamp?format.format(timestamp.instant):'—'
 }
}

export const incidentTimelineCopy={
 nl:{heading:'Urgent melden',managerHeading:'Help',managerIntro:'Behandel hulpvragen en incidenten op urgentie. Niet erkende meldingen worden automatisch geëscaleerd en blijven volledig auditbaar.',openReports:'Open help oproepen',myReports:'Mijn help oproepen',empty:'Geen help oproepen.',open:'Open',acknowledged:'Erkend',in_progress:'Bezig',resolved:'Opgelost',unknown:'Onbekend',escalated:'GEËSCALEERD',escalation:'Na 5 minuten zonder erkenning geëscaleerd naar admin',people:'Betrokken',action:'Actie'},
 fr:{heading:'Signaler en urgence',managerHeading:'Aide',managerIntro:'Traitez les demandes d’aide et les signalements par ordre d’urgence. Sans prise en charge, ils sont transmis automatiquement et restent traçables.',openReports:'Demandes d’aide ouvertes',myReports:'Mes demandes d’aide',empty:'Aucune demande d’aide.',open:'Ouvert',acknowledged:'Pris en charge',in_progress:'En cours',resolved:'Résolu',unknown:'Inconnu',escalated:'TRANSMIS',escalation:'Transmis à l’administration après 5 minutes sans prise en charge',people:'Personnes impliquées',action:'Action effectuée'},
 en:{heading:'Urgent report',managerHeading:'Help',managerIntro:'Handle help requests and reports by urgency. Reports that are not acknowledged are escalated automatically and remain auditable.',openReports:'Open help requests',myReports:'My help requests',empty:'No help requests.',open:'Open',acknowledged:'Acknowledged',in_progress:'In progress',resolved:'Resolved',unknown:'Unknown',escalated:'ESCALATED',escalation:'Escalated to an admin after 5 minutes without acknowledgement',people:'People involved',action:'Action taken'},
 de:{heading:'Dringende Meldung',managerHeading:'Hilfe',managerIntro:'Bearbeite Hilfeanfragen und Meldungen nach Dringlichkeit. Unbestätigte Meldungen werden automatisch eskaliert und bleiben nachvollziehbar.',openReports:'Offene Hilfeanfragen',myReports:'Meine Hilfeanfragen',empty:'Keine Hilfeanfragen.',open:'Offen',acknowledged:'Bestätigt',in_progress:'In Bearbeitung',resolved:'Gelöst',unknown:'Unbekannt',escalated:'ESKALIERT',escalation:'Nach 5 Minuten ohne Bestätigung an die Administration eskaliert',people:'Beteiligte Personen',action:'Maßnahme'},
} as const

export function incidentStatusLabel(status:unknown,locale:IncidentLocale){
 const copy=incidentTimelineCopy[locale]
 return status==='open'||status==='acknowledged'||status==='in_progress'||status==='resolved'?copy[status]:copy.unknown
}
