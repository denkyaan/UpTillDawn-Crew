import {parseAcceptLanguage,parseUiLocale} from '../locale-preferences.ts'
import {driverTripSaveCopy} from '../operations/driver-trip-save-receipt.ts'
import {withRequestDeadline} from '../request-deadline.ts'

type Result={data?:unknown;error?:unknown}
const uuidPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const rejectionCodes=new Set(['P0001','22023','23502','23503','23514','42501'])
function isId(value:unknown):value is string{
 return typeof value==='string'&&uuidPattern.test(value)
}
function rejected(error:unknown){
 return !!error&&typeof error==='object'&&'code' in error&&typeof error.code==='string'&&rejectionCodes.has(error.code)
}
export class TaskSaveUnconfirmed extends Error{
 constructor(){super(driverTripSaveCopy.nl,{cause:'task_save_unconfirmed'})}
}
export function taskWriteUnconfirmed(request:Request,code='task_save_unconfirmed'){
 const cookie=request.headers.get('cookie')?.split(';').map(part=>part.trim())
  .find(part=>part.startsWith('uptilldawn-language='))?.slice('uptilldawn-language='.length)
 const locale=parseUiLocale(cookie)??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
 return Response.json({code,error:driverTripSaveCopy[locale]},{status:409,headers:{'Cache-Control':'private, no-store'}})
}
type TaskSave={
 create:(signal:AbortSignal)=>PromiseLike<Result>
 assign:(task:string,recipient:string,signal:AbortSignal)=>PromiseLike<Result>
 read:(task:string,recipient:string,signal:AbortSignal)=>PromiseLike<Result>
 attach:(task:string)=>Promise<void>
 remove:(task:string,signal:AbortSignal)=>PromiseLike<Result>
 retainOnAttachmentError:(error:unknown)=>boolean
}
async function receipt(write:(signal:AbortSignal)=>PromiseLike<Result>,timeout:number,parent?:AbortSignal){
 try{
  const result=await withRequestDeadline(timeout,write,parent)
  if(result?.error===null&&isId(result.data))return result.data
  if(rejected(result?.error))return false
 }catch{/* A lost response is not a rejection. */}
 return null
}

/** The signed creation returns one task ID; do not retry an uncertain create. */
export function confirmAssignedTaskCreation(write:TaskSave['create'],timeout=8000,parent?:AbortSignal){
 return receipt(write,timeout,parent)
}

export async function confirmAdditionalTaskAssignment(
 task:string,recipient:string,assign:TaskSave['assign'],
 read:TaskSave['read'],writeMs=8000,readMs=6000,parent?:AbortSignal,
){
 const assignment=await receipt(signal=>assign(task,recipient,signal),writeMs,parent)
 if(assignment!==null)return assignment!==false
 try{
  const result=await withRequestDeadline(readMs,signal=>read(task,recipient,signal),parent)
  const row=result?.data as {id?:unknown;task_id?:unknown;user_id?:unknown}|null
  if(result?.error===null&&isId(row?.id)&&row?.task_id===task&&row.user_id===recipient)return true
 }catch{/* Stop without replaying the write. */}
 throw new TaskSaveUnconfirmed()
}

const removalCopy={
 nl:'Verwijdering niet bevestigd. Controleer Taken vóór je opnieuw probeert.',
 fr:'Suppression non confirmée. Vérifiez les tâches avant de réessayer.',
 en:'Removal unconfirmed. Check Tasks before retrying.',
 de:'Entfernung nicht bestätigt. Prüfe die Aufgaben vor einem neuen Versuch.',
} as const
export class TaskRemovalUnconfirmed extends Error{
 constructor(){super(removalCopy.nl,{cause:'task_removal_unconfirmed'})}
}
export function taskRemovalUnconfirmed(request:Request){
 const cookie=request.headers.get('cookie')?.split(';').map(part=>part.trim())
  .find(part=>part.startsWith('uptilldawn-language='))?.slice('uptilldawn-language='.length)
 const locale=parseUiLocale(cookie)??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
 return Response.json({code:'task_removal_unconfirmed',error:removalCopy[locale]},
  {status:409,headers:{'Cache-Control':'private, no-store'}})
}
/** Required assignment and permission reads must finish before the removal can start. */
export async function readTaskRemovalScope<T>(read:(signal:AbortSignal)=>PromiseLike<T>,parent?:AbortSignal):Promise<T>{
 try{return await withRequestDeadline(6000,read,parent)}
 catch{throw new TaskRemovalUnconfirmed()}
}
/** The signed removal RPC returns void and rejects missing or unauthorized rows. */
export async function confirmTaskAssignmentRemoval(write:(signal:AbortSignal)=>PromiseLike<Result>,timeout=8000,parent?:AbortSignal){
 let result
 try{result=await withRequestDeadline(timeout,write,parent)}
 catch{throw new TaskRemovalUnconfirmed()}
 if(result?.error===null&&result.data===null)return true
 if(rejected(result?.error))return false
 throw new TaskRemovalUnconfirmed()
}

type TaskEdit={id:string;title:string;description:string}
export async function confirmEventTaskEdit(
 target:TaskEdit,edit:(signal:AbortSignal)=>PromiseLike<Result>,read:(signal:AbortSignal)=>PromiseLike<Result>,
 writeMs=8000,readMs=6000,parent?:AbortSignal,
){
 const result=await receipt(edit,writeMs,parent)
 if(result===target.id)return true
 if(result===false)return false
 try{
  const current=await withRequestDeadline(readMs,read,parent)
  const row=current?.data as Partial<TaskEdit>&{event_id?:unknown}|null
  if(current?.error===null&&row?.id===target.id&&isId(row.event_id)&&
   row.title===target.title&&row.description===target.description)return true
 }catch{/* Do not replay an update whose result is still unknown. */}
 throw new TaskSaveUnconfirmed()
}
/** A DELETE response without the exact removed task does not prove cleanup. */
export async function confirmedTaskCleanup(task:string,remove:(signal:AbortSignal)=>PromiseLike<Result>,timeout=6000,parent?:AbortSignal){
 try{
  const result=await withRequestDeadline(timeout,remove,parent)
  const row=result?.data as {id?:unknown}|null
  return result?.error===null&&row?.id===task
 }catch{return false}
}

/** Do not compensate for an ambiguous write. The signed, exact read can
 * recover a lost assignment receipt; an empty or unreadable result cannot. */
export async function saveTaskAssignments(others:readonly string[],io:TaskSave,writeMs=8000,readMs=6000,parent?:AbortSignal){
 const task=await confirmAssignedTaskCreation(io.create,writeMs,parent)
 if(task===null)throw new TaskSaveUnconfirmed()
 if(task===false)throw Error('Taak kon niet worden aangemaakt.')
 async function discard(task:string){
  if(await confirmedTaskCleanup(task,signal=>io.remove(task,signal),readMs,parent))return
  throw new TaskSaveUnconfirmed()
 }
 for(const recipient of others){
  if(!await confirmAdditionalTaskAssignment(task,recipient,io.assign,io.read,writeMs,readMs,parent)){
   await discard(task)
   throw Error('Opslaan mislukt. Controleer je invoer en probeer opnieuw.')
  }
 }
 if(parent?.aborted)throw new TaskSaveUnconfirmed()
 try{await io.attach(task)}
 catch(error){
  if(parent?.aborted)throw new TaskSaveUnconfirmed()
  if(!io.retainOnAttachmentError(error))await discard(task)
  throw error
 }
 if(parent?.aborted)throw new TaskSaveUnconfirmed()
}
