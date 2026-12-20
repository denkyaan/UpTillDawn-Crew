import {readBoundedFormData} from './bounded-form-data.ts'
import {parseAcceptLanguage,parseUiLocale} from './locale-preferences.ts'
import {withRequestDeadline} from './request-deadline.ts'

const interruptedCopy={
 nl:'De upload is onderbroken. Probeer het bestand opnieuw te uploaden.',
 fr:'Le téléversement a été interrompu. Réessayez de téléverser le fichier.',
 en:'The upload was interrupted. Try uploading the file again.',
 de:'Der Upload wurde unterbrochen. Versuche, die Datei erneut hochzuladen.',
}

const mediaReplies={
 nl:{multiple:'Kies één briefingbestand per upload.',form:'Ongeldig of te groot briefingbestand.',missing:'Geen bestand ontvangen.',size:'Bestand is leeg of groter dan 20 MB.',format:'Ongeldig of onveilig briefingbestand.',read:'Ingesloten afbeeldingen konden niet betrouwbaar worden uitgelezen.'},
 en:{multiple:'Choose one briefing file per upload.',form:'The briefing file is invalid or too large.',missing:'No file received.',size:'The file is empty or larger than 20 MB.',format:'The briefing file is invalid or unsafe.',read:'Embedded images could not be read reliably.'},
 fr:{multiple:'Choisissez un seul fichier de briefing par envoi.',form:'Le fichier de briefing est invalide ou trop volumineux.',missing:'Aucun fichier reçu.',size:'Le fichier est vide ou dépasse 20 Mo.',format:'Le fichier de briefing est invalide ou présente un risque.',read:'Impossible de lire les images intégrées de manière fiable.'},
 de:{multiple:'Wähle pro Upload eine Briefingdatei aus.',form:'Die Briefingdatei ist ungültig oder zu groß.',missing:'Keine Datei empfangen.',size:'Die Datei ist leer oder größer als 20 MB.',format:'Die Briefingdatei ist ungültig oder unsicher.',read:'Eingebettete Bilder konnten nicht zuverlässig gelesen werden.'},
}

function briefingLocale(request:Request){
 return parseUiLocale(request.headers.get('cookie')?.match(/(?:^|;\s*)uptilldawn-language=([^;]+)/)?.[1])??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
}

export function briefingMediaError(request:Request,key:keyof typeof mediaReplies.nl){
 return {error:mediaReplies[briefingLocale(request)][key]}
}

export function readBriefingUpload(request:Request,maxBytes:number){
 return withRequestDeadline(45_000,signal=>readBoundedFormData(request,maxBytes,false,signal),request.signal)
}

export function briefingUploadInterrupted(request:Request,error:unknown){
 if(!request.signal.aborted&&!(error instanceof Error&&error.name==='TimeoutError'))return null
 return {error:interruptedCopy[briefingLocale(request)],code:'briefing_upload_interrupted'}
}
