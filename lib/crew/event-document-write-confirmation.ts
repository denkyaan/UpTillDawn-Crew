import type {Database} from '../../types/crew-database'

import {withRequestDeadline,requestQueryOnce,type CancellableQuery} from '../request-deadline.ts'
import {parseAcceptLanguage,parseUiLocale} from '../locale-preferences.ts'
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const isDocumentId=(value:unknown):value is string=>
 typeof value==='string'&&uuid.test(value)&&value!=='00000000-0000-0000-0000-000000000000'

export const documentConfirmationMessage='Opslaan van het document is niet bevestigd. Herlaad de documentenlijst van dit evenement voordat je opnieuw uploadt.'
export class EventDocumentUnconfirmed extends Error{
 constructor(){super(documentConfirmationMessage);this.name='EventDocumentUnconfirmed'}
}

const copy={
 nl:documentConfirmationMessage,
 en:'Document saving could not be confirmed. Reload the documents for this event before uploading again.',
 fr:'L’enregistrement du document n’est pas confirmé. Actualisez les documents de cet événement avant de téléverser à nouveau.',
 de:'Das Speichern des Dokuments ist nicht bestätigt. Lade die Dokumente dieser Veranstaltung neu, bevor du es erneut hochlädst.',
} as const
export function eventDocumentUnconfirmedResponse(request:Request){
 const cookie=request.headers.get('cookie')?.split(';').map(part=>part.trim())
  .find(part=>part.startsWith('uptilldawn-language='))?.slice('uptilldawn-language='.length)
 const locale=parseUiLocale(cookie)??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
 return Response.json({code:'document_unconfirmed',error:copy[locale]},
  {status:409,headers:{'Cache-Control':'private, no-store'}})
}

type Args=Database['public']['Functions']['upt_create_event_document']['Args']
type CreateResult={data:unknown;error:unknown}
type DocumentRow=Partial<Database['public']['Tables']['event_documents']['Row']>
type ScopedLookup={
 eq(column:string,value:string):ScopedLookup
 is(column:string,value:null):ScopedLookup
 retry(enabled:boolean):ScopedLookup
 abortSignal(signal:AbortSignal):ScopedLookup
 maybeSingle():PromiseLike<CreateResult>
}
export type DocumentDb={from(relation:'event_documents'):{select(columns:string):ScopedLookup}}

/** An interrupted or malformed workplace read cannot disclose or upload a file. */
export async function confirmedDocumentWorkplace(
 event:string,read:(signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>,signal?:AbortSignal,
){
 try{
  const result=await withRequestDeadline(3500,read,signal)
  const row=result?.data
  return result?.error===null&&!!row&&typeof row==='object'&&!Array.isArray(row)&&
   'event_id' in row&&row.event_id===event&&'is_active' in row&&row.is_active===true
 }catch{return false}
}

/** The storage SDK does not expose transport cancellation for upload.
 * Ignore any late receipt: do not register, retry or delete an uncertain object. */
export async function uploadEventDocumentOnce(
 path:string,upload:()=>PromiseLike<{data?:{id?:unknown;path?:unknown;fullPath?:unknown}|null;error:unknown}>,signal?:AbortSignal,
){
 try{
  const result=await withRequestDeadline(25000,upload,signal)
  const receipt=result?.data
  if(result?.error===null&&receipt?.path===path&&receipt.fullPath==='work-media/'+path&&
   typeof receipt.id==='string'&&receipt.id.trim())return
 }catch{/* Storage may have received the bytes. */}
 throw new EventDocumentUnconfirmed()
}

/** Once metadata may have been committed, never remove its uploaded object
 * based on a timeout, network failure or an empty follow-up read. */
export async function confirmUploadedEventDocument(
 db:DocumentDb,actor:string,args:Args,save:(signal:AbortSignal)=>PromiseLike<CreateResult>,parent?:AbortSignal,
){
 try{
  const result=await withRequestDeadline(8000,save,parent)
  if(result?.error===null&&isDocumentId(result.data))return
 }catch{/* The transaction may have committed even if the response was lost. */}

 const expectedWorkplace=args.p_workplace??null
 const expectedDescription=(args.p_description??'').replace(/^ +| +$/g,'')||null
 try{
  const query=db.from('event_documents').select('id,event_id,workplace_id,uploaded_by,storage_path,kind,audience,title,description,file_name,mime_type,file_size_bytes,offline_critical,is_active')
   .eq('event_id',args.p_event).eq('uploaded_by',actor).eq('storage_path',args.p_storage_path)
  const {data,error}=await withRequestDeadline(6000,signal=>
   (expectedWorkplace===null?query.is('workplace_id',null):query.eq('workplace_id',expectedWorkplace))
    .retry(false).abortSignal(signal).maybeSingle(),parent)
  const row=data&&typeof data==='object'&&!Array.isArray(data)?data as DocumentRow:null
  if(error===null&&row&&isDocumentId(row.id)&&row.is_active===true&&
     row.event_id===args.p_event&&row.workplace_id===expectedWorkplace&&
     row.uploaded_by===actor&&row.storage_path===args.p_storage_path&&
     row.kind===args.p_kind&&row.audience===args.p_audience&&row.title===args.p_title&&
     row.description===expectedDescription&&row.mime_type===args.p_mime_type&&
     row.file_name===args.p_file_name&&row.file_size_bytes===args.p_file_size_bytes&&
     row.offline_critical===(args.p_offline_critical??false))return
 }catch{/* No further write or cleanup after an uncertain result. */}
 throw new EventDocumentUnconfirmed()
}

const archiveCopy={
 nl:["Archivering is niet bevestigd. Vernieuw de documentenlijst voordat je opnieuw archiveert.","Het document is gearchiveerd, maar het bestand opruimen is niet bevestigd. Archiveer het niet opnieuw."],
 en:["Archiving could not be confirmed. Refresh the document list before trying again.","The document is archived, but file cleanup could not be confirmed. Do not archive it again."],
 fr:["L’archivage n’est pas confirmé. Actualisez la liste des documents avant de réessayer.","Le document est archivé, mais le nettoyage du fichier n’est pas confirmé. Ne l’archivez pas à nouveau."],
 de:["Die Archivierung ist nicht bestätigt. Lade die Dokumentliste neu, bevor du es erneut versuchst.","Das Dokument ist archiviert, aber das Aufräumen der Datei ist nicht bestätigt. Archiviere es nicht erneut."],
} as const

export class EventDocumentArchiveUnconfirmed extends Error{
 readonly phase:'archive'|'cleanup'
 constructor(phase:'archive'|'cleanup'){
  super(archiveCopy.nl[phase==='archive'?0:1]);this.name='EventDocumentArchiveUnconfirmed';this.phase=phase
 }
}
export function eventDocumentArchiveUnconfirmedResponse(request:Request,error:EventDocumentArchiveUnconfirmed){
 const cookie=request.headers.get('cookie')?.split(';').map(part=>part.trim())
  .find(part=>part.startsWith('uptilldawn-language='))?.slice('uptilldawn-language='.length)
 const locale=parseUiLocale(cookie)??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
 return Response.json({code:error.phase==='archive'?'document_archive_unconfirmed':'document_cleanup_unconfirmed',
  error:archiveCopy[locale][error.phase==='archive'?0:1]},{status:409,headers:{'Cache-Control':'private, no-store'}})
}

// An archive receipt must be the private path issued by the signed RPC.
// Never repeat archiving or remove anything if that receipt is unconfirmed.
export async function archiveEventDocumentAndCleanup(
 archive:()=>CancellableQuery<CreateResult>,cleanup:(path:string)=>PromiseLike<CreateResult>,
 parent?:AbortSignal,
):Promise<void>{
 let result:CreateResult
 try{result=await withRequestDeadline(8000,signal=>requestQueryOnce(archive(),signal),parent)}catch{throw new EventDocumentArchiveUnconfirmed('archive')}
 const path=result?.data
 const parts=typeof path==='string'?path.split('/'):[]
 if(result?.error!==null||typeof path!=='string'||parts.length!==3||!isDocumentId(parts[0])||
  parts[1]!=='document'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(pdf|docx|pptx|xlsx|txt|csv|jpg|png|webp)$/i.test(parts[2])){
  throw new EventDocumentArchiveUnconfirmed('archive')
 }
 let cleanupResult:CreateResult
 try{cleanupResult=await withRequestDeadline(6000,()=>cleanup(path))}
 catch{throw new EventDocumentArchiveUnconfirmed('cleanup')}
 // A successful HTTP status alone does not say which object was removed.
 const removed=cleanupResult?.data
 const entry=Array.isArray(removed)&&removed.length===1?removed[0]:null
 if(cleanupResult?.error!==null||!entry||typeof entry!=='object'||!('name' in entry)||entry.name!==path){
  throw new EventDocumentArchiveUnconfirmed('cleanup')
 }
}


/** Empty pickers and multiple files are not a confirmed single selection. */
export function eventDocumentUploadField(form:FormData):File{
 const files=form.getAll('document')
 const [file]=files
 if(files.length!==1||!(file instanceof File)||file.size<=0)throw new Error('Kies een document.')
 return file
}
