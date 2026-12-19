import {parseAcceptLanguage,parseUiLocale} from '../locale-preferences.ts'
import {withRequestDeadline} from '../request-deadline.ts'

type Result={data?:unknown;error?:unknown}
type ChecklistWrite=PromiseLike<Result>&{
 retry?:(enabled:boolean)=>ChecklistWrite
 abortSignal?:(signal:AbortSignal)=>ChecklistWrite
}
type Phase='read'|'write'|'cleanup'
const copy={
 nl:['Het checklistpunt kon niet worden gecontroleerd. Vernieuw de checklist.','De wijziging is niet bevestigd. Controleer de checklist vóór je opnieuw probeert.','Het checklistpunt is gewijzigd, maar het opruimen van de foto is niet bevestigd. Voer de wijziging niet opnieuw uit.'],
 en:['The checklist item could not be verified. Refresh the checklist.','The change could not be confirmed. Check the checklist before trying again.','The checklist item changed, but photo cleanup could not be confirmed. Do not repeat the change.'],
 fr:['Le point de checklist n’a pas pu être vérifié. Actualisez la checklist.','La modification n’est pas confirmée. Vérifiez la checklist avant de réessayer.','Le point a été modifié, mais la suppression de la photo n’est pas confirmée. Ne répétez pas la modification.'],
 de:['Der Checklistenpunkt konnte nicht geprüft werden. Lade die Checkliste neu.','Die Änderung ist nicht bestätigt. Prüfe die Checkliste vor einem neuen Versuch.','Der Checklistenpunkt wurde geändert, aber das Aufräumen des Fotos ist nicht bestätigt. Wiederhole die Änderung nicht.'],
} as const
const stages={read:0,write:1,cleanup:2} as const
export class ChecklistItemMutationUnconfirmed extends Error{
 readonly phase:Phase
 constructor(phase:Phase){
  super(copy.nl[stages[phase]],{cause:'checklist_item_'+phase+'_unconfirmed'})
  this.phase=phase
 }
}
export function checklistItemMutationUnconfirmed(request:Request,error:ChecklistItemMutationUnconfirmed){
 const cookie=request.headers.get('cookie')?.split(';').map(part=>part.trim())
  .find(part=>part.startsWith('uptilldawn-language='))?.slice('uptilldawn-language='.length)
 const locale=parseUiLocale(cookie)??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
 return Response.json({code:error.cause,error:copy[locale][stages[error.phase]]},
  {status:error.phase==='read'?503:409,headers:{'Cache-Control':'private, no-store'}})
}
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const images=/\.(jpe?g|png|webp|gif|avif|heic|heif)$/i
function ownsPhotoPath(path:string,id:string){
 const [owner,kind,item,file,...extra]=path.split('/')
 const ext=file?.match(images)
 return !extra.length&&uuid.test(owner)&&kind==='checklist'&&item===id&&!!ext&&uuid.test(file.slice(0,-ext[0].length))
}
export async function mutateChecklistItem(
 item:string,read:(signal:AbortSignal)=>PromiseLike<Result>,write:()=>ChecklistWrite,remove:(path:string)=>PromiseLike<Result>,
 parent?:AbortSignal,
){
 let before:Result
 try{before=await withRequestDeadline(6000,read,parent)}
 catch{throw new ChecklistItemMutationUnconfirmed('read')}
 const row=before?.data as {id?:unknown;photo_path?:unknown}|null
 if(before?.error!==null||row?.id!==item)throw new ChecklistItemMutationUnconfirmed('read')
 let result:Result
 try{
  result=await withRequestDeadline(8000,signal=>{
   const request=write()
   const once=request.retry?.(false)??request
   return once.abortSignal?.(signal)??once
  },parent)
 }
 catch{throw new ChecklistItemMutationUnconfirmed('write')}
 const code=(result?.error as {code?:unknown}|null)?.code
 if(code==='P0001'||code==='42501'||code==='23503'||code==='23514')return false
 if(result?.error!==null||result.data!==null)throw new ChecklistItemMutationUnconfirmed('write')
 const path=row.photo_path
 if(path===null)return true
 if(typeof path!=='string'||!ownsPhotoPath(path,item))throw new ChecklistItemMutationUnconfirmed('cleanup')
 try{
  const cleanup=await withRequestDeadline(6000,()=>remove(path))
  if(cleanup?.error===null&&Array.isArray(cleanup.data)&&cleanup.data.some(entry=>entry?.name===path))return true
 }catch{/* Successful row mutation is not undone or repeated. */}
 throw new ChecklistItemMutationUnconfirmed('cleanup')
}
