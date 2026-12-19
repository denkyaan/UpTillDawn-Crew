import {readBoundedFormData} from './bounded-form-data.ts'
import {parseAcceptLanguage,parseUiLocale} from './locale-preferences.ts'
import {withRequestDeadline} from './request-deadline.ts'

const interruptedCopy={
 nl:'De upload is onderbroken. Probeer het bestand opnieuw te uploaden.',
 fr:'Le téléversement a été interrompu. Réessayez de téléverser le fichier.',
 en:'The upload was interrupted. Try uploading the file again.',
 de:'Der Upload wurde unterbrochen. Versuche, die Datei erneut hochzuladen.',
}

export function readBriefingUpload(request:Request,maxBytes:number){
 return withRequestDeadline(45_000,signal=>readBoundedFormData(request,maxBytes,false,signal),request.signal)
}

export function briefingUploadInterrupted(request:Request,error:unknown){
 if(!request.signal.aborted&&!(error instanceof Error&&error.name==='TimeoutError'))return null
 const locale=parseUiLocale(request.headers.get('cookie')?.match(/(?:^|;\s*)uptilldawn-language=([^;]+)/)?.[1])??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
 return {error:interruptedCopy[locale],code:'briefing_upload_interrupted'}
}
