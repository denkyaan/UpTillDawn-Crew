import {parseAcceptLanguage,parseUiLocale,type SupportedUiLocale} from '../locale-preferences.ts'
import {withRequestDeadline} from '../request-deadline.ts'

const copy={
 nl:['Checklistpunt voltooid.','Opslag niet bevestigd. Controleer het checklistpunt en de bewijsfoto vóór je opnieuw probeert.','Checklist opnieuw laden','Het checklistpunt kon niet worden voltooid. Controleer de foto en of de checklist nog open is.'],
 fr:['Point de checklist terminé.','Enregistrement non confirmé. Vérifiez le point et la photo avant de réessayer.','Recharger la checklist','Le point n’a pas pu être terminé. Vérifiez la photo et si la checklist est toujours ouverte.'],
 en:['Checklist item completed.','Save unconfirmed. Check the checklist item and evidence photo before trying again.','Reload checklist','The checklist item could not be completed. Check the photo and whether the checklist is still open.'],
 de:['Checklistenpunkt abgeschlossen.','Speichern nicht bestätigt. Prüfe den Checklistenpunkt und das Nachweisfoto vor einem neuen Versuch.','Checkliste neu laden','Der Checklistenpunkt konnte nicht abgeschlossen werden. Prüfe das Foto und ob die Checkliste noch offen ist.'],
} as const
export function checklistCompletionMessages(locale:SupportedUiLocale){
 const [saved,unknown,refresh,rejected]=copy[locale]
 return {saved,unknown,refresh,errors:{checklist_completion_rejected:rejected}}
}
export class ChecklistCompletionFailure extends Error{
 readonly kind:'unknown'|'rejected'
 constructor(kind:'unknown'|'rejected'){
  super(copy.nl[kind==='unknown'?1:3],{cause:'checklist_completion_'+kind})
  this.kind=kind
 }
}
export function checklistCompletionFailure(request:Request,error:ChecklistCompletionFailure){
 const cookie=request.headers.get('cookie')?.split(';').map(part=>part.trim())
  .find(part=>part.startsWith('uptilldawn-language='))?.slice('uptilldawn-language='.length)
 const locale=parseUiLocale(cookie)??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
 return Response.json({code:error.cause,error:copy[locale][error.kind==='unknown'?1:3]},
  {status:error.kind==='unknown'?409:422,headers:{'Cache-Control':'private, no-store'}})
}
type Result={data?:unknown;error?:unknown}

export async function uploadChecklistEvidence(
 upload:()=>PromiseLike<{error:unknown}>,signal?:AbortSignal,
){
 let receipt
 try{receipt=await withRequestDeadline(19000,upload,signal)}
 catch{throw new ChecklistCompletionFailure('unknown')}
 if(receipt?.error!==null)throw new ChecklistCompletionFailure('rejected')
}

/** A missing mutation response cannot authorize removal of a photo which
 * the existing signed checklist record may already reference. */
export async function confirmChecklistCompletion({
 item,actor,path,write,read,remove,writeMs=8000,readMs=6000,parent,
}:{
 item:string;actor:string;path?:string;write:(signal:AbortSignal)=>PromiseLike<Result>
 read:(signal:AbortSignal)=>PromiseLike<Result>;remove:(path:string)=>PromiseLike<unknown>
 writeMs?:number;readMs?:number;parent?:AbortSignal
}){
 let result:Result|undefined
 try{result=await withRequestDeadline(writeMs,write,parent)}
 catch{/* The mutation may have completed. */}
 if(result?.error===null&&result.data===null)return
 const code=(result?.error as {code?:unknown}|null)?.code
 if(code==='P0001'||code==='42501'||code==='23503'||code==='23514'){
  if(path)try{await withRequestDeadline(readMs,()=>remove(path),parent)}catch{/* Unlinked evidence can be handled independently. */}
  throw new ChecklistCompletionFailure('rejected')
 }
 // Only this upload's unique path can confirm the ambiguous mutation.
 if(path)try{
  const verified=await withRequestDeadline(readMs,read,parent)
  const row=verified?.data as {id?:unknown;completed_by?:unknown;completed_at?:unknown;photo_path?:unknown}|null
  if(verified?.error===null&&row?.id===item&&row.completed_by===actor&&row.photo_path===path&&
   typeof row.completed_at==='string'&&Number.isFinite(Date.parse(row.completed_at)))return
 }catch{/* Leave the evidence intact. */}
 throw new ChecklistCompletionFailure('unknown')
}
