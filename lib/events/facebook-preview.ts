import type {FacebookEventInfo} from '../facebook-event'
import type {SupportedUiLocale} from '../locale-preferences'

const fields=['name','venue','address','startAt','endAt','imageUrl'] as const
const timestamp=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/

export function observeFacebookPreview(payload:unknown):FacebookEventInfo|null{
 if(!payload||typeof payload!=='object'||!('event' in payload))return null
 const event=payload.event
 if(!event||typeof event!=='object'||Array.isArray(event))return null
 const row=event as Record<string,unknown>
 if(typeof row.sourceUrl!=='string'||!row.sourceUrl.trim())return null
 const confirmed:FacebookEventInfo={sourceUrl:row.sourceUrl,name:null,venue:null,address:null,startAt:null,endAt:null,imageUrl:null}
 for(const field of fields){
  const value=row[field]
  if(value!==null&&typeof value!=='string')return null
  confirmed[field]=value?.trim()||null
 }
 for(const time of [confirmed.startAt,confirmed.endAt]){
  if(time&&(!timestamp.test(time)||!Number.isFinite(Date.parse(time))))return null
 }
 // No useful details were confirmed; keep manual entry available, not a success notice.
 if(!confirmed.name&&!confirmed.venue&&!confirmed.address&&!confirmed.startAt&&!confirmed.endAt)return null
 return confirmed
}

export const facebookPreviewCopy={
 nl:{title:'Facebook-evenement importeren',help:'Alleen openbare Facebook-evenementen kunnen automatisch worden uitgelezen. Handmatige velden blijven als fallback beschikbaar.',link:'Link naar Facebook-evenement',load:'IMPORTEREN',loading:'IMPORTEREN…',failed:'Facebook-evenement kon niet worden geïmporteerd.',complete:'Import gelukt. Naam, adres, uren en beschikbare evenementfoto worden automatisch gebruikt.',missing:'Import gelukt. Vul ontbrekend in: ',fields:['naam','adres','startuur','einduur'],labels:['Naam','Locatie','Start','Einde'],unknown:'Niet gevonden',photo:'Facebook evenementfoto'},
 fr:{title:'Importer un événement Facebook',help:'Seuls les événements Facebook publics peuvent être lus automatiquement. Les champs manuels restent disponibles.',link:'Lien vers l’événement Facebook',load:'IMPORTER',loading:'IMPORT EN COURS…',failed:'L’événement Facebook n’a pas pu être importé.',complete:'Import réussi. Le nom, l’adresse, les horaires et la photo disponible de l’événement seront utilisés.',missing:'Import réussi. Complétez les informations manquantes : ',fields:['nom','adresse','heure de début','heure de fin'],labels:['Nom','Lieu','Début','Fin'],unknown:'Non trouvé',photo:'Photo de l’événement Facebook'},
 en:{title:'Import Facebook event',help:'Only public Facebook events can be read automatically. Manual entry remains available.',link:'Facebook event link',load:'IMPORT',loading:'IMPORTING…',failed:'The Facebook event could not be imported.',complete:'Import succeeded. The event name, address, times and available photo will be used.',missing:'Import succeeded. Complete the missing details: ',fields:['name','address','start time','end time'],labels:['Name','Location','Start','End'],unknown:'Not found',photo:'Facebook event photo'},
 de:{title:'Facebook-Veranstaltung importieren',help:'Nur öffentliche Facebook-Veranstaltungen können automatisch gelesen werden. Manuelle Eingabe bleibt möglich.',link:'Link zur Facebook-Veranstaltung',load:'IMPORTIEREN',loading:'WIRD IMPORTIERT…',failed:'Die Facebook-Veranstaltung konnte nicht importiert werden.',complete:'Import erfolgreich. Name, Adresse, Zeiten und verfügbares Veranstaltungsfoto werden verwendet.',missing:'Import erfolgreich. Ergänze die fehlenden Angaben: ',fields:['Name','Adresse','Startzeit','Endzeit'],labels:['Name','Ort','Beginn','Ende'],unknown:'Nicht gefunden',photo:'Foto der Facebook-Veranstaltung'},
} satisfies Record<SupportedUiLocale,{title:string;help:string;link:string;load:string;loading:string;failed:string;complete:string;missing:string;fields:string[];labels:string[];unknown:string;photo:string}>
