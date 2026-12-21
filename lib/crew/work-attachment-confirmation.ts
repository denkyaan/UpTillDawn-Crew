import {parseAcceptLanguage,parseUiLocale} from '../locale-preferences.ts'
import {withRequestDeadline} from '../request-deadline.ts'

const copy={
 nl:'Opslaan is niet bevestigd. Herlaad deze pagina en controleer de taak of instructie en de bijlagen voordat je opnieuw opslaat.',
 fr:'L’enregistrement n’est pas confirmé. Actualisez cette page et vérifiez la tâche ou l’instruction et ses pièces jointes avant de réessayer.',
 en:'Saving could not be confirmed. Reload this page and check the task or briefing and its attachments before saving again.',
 de:'Das Speichern ist nicht bestätigt. Lade die Seite neu und prüfe die Aufgabe oder Anweisung und ihre Anhänge, bevor du erneut speicherst.',
} as const
const countUnavailableCopy={
 nl:'Het aantal bijlagen kon niet worden gecontroleerd. Probeer opnieuw.',
 fr:'Impossible de vérifier le nombre de pièces jointes. Réessayez.',
 en:'Could not check the attachment count. Please try again.',
 de:'Die Anzahl der Anhänge konnte nicht geprüft werden. Versuche es erneut.',
} as const
export class WorkAttachmentCountUnavailable extends Error{
 constructor(){super(countUnavailableCopy.nl);this.name='WorkAttachmentCountUnavailable'}
}
export async function requireWorkAttachmentCapacity(
 files:number,load:(signal:AbortSignal)=>PromiseLike<{count:number|null;error:unknown}>,parent?:AbortSignal,
){
 const result=await withRequestDeadline(3500,load,parent).catch(()=>null)
 const count=result?.count
 if(result?.error!==null||typeof count!=='number'||!Number.isSafeInteger(count)||count<0)
  throw new WorkAttachmentCountUnavailable()
 if(count>10-files)throw Error('Per instructie of taak kun je maximaal 10 bijlagen bewaren.')
}
export class WorkAttachmentUnconfirmed extends Error{
 constructor(){super(copy.nl,{cause:'work_attachment_unconfirmed'});this.name='WorkAttachmentUnconfirmed'}
}
function attachmentResponseLocale(request:Request){
 const language=request.headers.get('cookie')?.split(';').map(part=>part.trim())
  .find(part=>part.startsWith('uptilldawn-language='))?.slice('uptilldawn-language='.length)
 return parseUiLocale(language)??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
}
export function workAttachmentCountUnavailableResponse(request:Request){
 return Response.json({code:'work_attachment_count_unavailable',error:countUnavailableCopy[attachmentResponseLocale(request)]},
  {status:503,headers:{'Cache-Control':'private, no-store'}})
}
export function workAttachmentUnconfirmedResponse(request:Request){
 return Response.json({code:'work_attachment_unconfirmed',error:copy[attachmentResponseLocale(request)]},
  {status:409,headers:{'Cache-Control':'private, no-store'}})
}
const rejections=new Set(['23502','23503','23505','23514','42501'])
function confirmedRejection(error:unknown){
 return Boolean(error&&typeof error==='object'&&'code' in error&&typeof error.code==='string'&&rejections.has(error.code))
}
type ParentKey='briefing_id'|'personal_instruction_id'|'task_id'
type Proof={scope:ParentKey;parent:string;path:string;actor:string;mime:string}
type LinkResult={data:unknown;error:unknown}
type Query={eq(column:string,value:string):Query;retry(enabled:boolean):Query;abortSignal(signal:AbortSignal):Query;maybeSingle():PromiseLike<LinkResult>}
export type WorkAttachmentDb={from(relation:'work_attachments'):{select(fields:string):Query}}
const idPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i

/** A write may have committed even if the response did not arrive. Never
 * destroy an uploaded object based on an absent or unverified lookup. */
export async function confirmWorkAttachment(
 db:WorkAttachmentDb,proof:Proof,insert:(signal:AbortSignal)=>PromiseLike<{error:unknown}>,parent?:AbortSignal,
):Promise<'saved'|'rejected'>{
 try{
  const result=await withRequestDeadline(8000,insert,parent)
  if(result.error===null)return 'saved'
  if(confirmedRejection(result.error))return 'rejected'
 }catch{/* The transaction may have committed. */}
 try{
  const {data,error}=await withRequestDeadline(6000,signal=>db.from('work_attachments')
   .select('id,'+proof.scope+',storage_path,uploaded_by,mime_type')
   .eq(proof.scope,proof.parent).eq('storage_path',proof.path).eq('uploaded_by',proof.actor)
   .retry(false).abortSignal(signal).maybeSingle(),parent)
  const row=typeof data==='object'&&data!==null?data as Record<string,unknown>:null
  if(error===null&&row&&typeof row.id==='string'&&idPattern.test(row.id)&&
   row[proof.scope]===proof.parent&&row.storage_path===proof.path&&
   row.uploaded_by===proof.actor&&row.mime_type===proof.mime)return 'saved'
 }catch{/* Keep the parent and object; do not silently retry. */}
 throw new WorkAttachmentUnconfirmed()
}

// A newly generated parent ID must be echoed before uploading or rolling back
// attachments. A lost or mismatched receipt cannot authorize another write.
export async function confirmWorkInstructionCreation(
 id:string,insert:(signal:AbortSignal)=>PromiseLike<LinkResult>,parent?:AbortSignal,
){
 let result:LinkResult
 try{result=await withRequestDeadline(8000,insert,parent)}catch{throw new WorkAttachmentUnconfirmed()}
 if(confirmedRejection(result?.error))throw Error('Instruction insertion failed')
 const row=result?.data
 if(result?.error!==null||!row||typeof row!=='object'||Array.isArray(row)||!('id' in row)||row.id!==id)
  throw new WorkAttachmentUnconfirmed()
}

/** Roll back only acknowledged file links. An interrupted or partial rollback
 * means the user must inspect the existing briefing before repeating the save. */
export async function rollbackAcknowledgedWorkAttachments(
 paths:readonly string[],deleteLinks:(signal:AbortSignal)=>PromiseLike<LinkResult>,
 removeObjects:(paths:string[])=>PromiseLike<{error:unknown}>,parent?:AbortSignal,
){
 const requested=new Set(paths)
 if(!requested.size)return
 try{
  await withRequestDeadline(6000,async signal=>{
   const receipt=await deleteLinks(signal)
   signal.throwIfAborted()
   if(receipt?.error!==null||!Array.isArray(receipt.data))throw new WorkAttachmentUnconfirmed()
   const confirmed=new Set<string>()
   for(const row of receipt.data){
    const path=row?.storage_path
    if(typeof path==='string'&&requested.has(path))confirmed.add(path)
   }
   if(confirmed.size){
    const removed=await removeObjects([...confirmed])
    signal.throwIfAborted()
    if(removed?.error!==null)throw new WorkAttachmentUnconfirmed()
   }
   if(confirmed.size!==requested.size)throw new WorkAttachmentUnconfirmed()
  },parent)
 }catch{throw new WorkAttachmentUnconfirmed()}
}

export async function editWorkWithAttachments(
 paths:readonly string[],expected:{id:string;title:string;body:string},
 edit:(signal:AbortSignal)=>PromiseLike<LinkResult>,cleanup:()=>Promise<unknown>,parent?:AbortSignal,
){
 let result:LinkResult
 try{result=await withRequestDeadline(8000,edit,parent)}catch{throw new WorkAttachmentUnconfirmed()}
 if(result.error){
  if(!confirmedRejection(result.error))throw new WorkAttachmentUnconfirmed()
  if(paths.length)await cleanup()
  throw Error('Instruction update failed')
 }
 const row=result.data as Partial<typeof expected>|null
 if(!row||row.id!==expected.id||row.title!==expected.title||row.body!==expected.body)
  throw new WorkAttachmentUnconfirmed()
}
