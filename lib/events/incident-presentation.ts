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
