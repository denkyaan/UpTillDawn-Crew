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
 constructor(){super('Opslag niet bevestigd. Controleer Taken vóór je opnieuw probeert.',{cause:'task_save_unconfirmed'})}
}
type TaskSave={
 create:()=>PromiseLike<Result>
 assign:(task:string,recipient:string)=>PromiseLike<Result>
 read:(task:string,recipient:string,signal:AbortSignal)=>PromiseLike<Result>
 attach:(task:string)=>Promise<void>
 remove:(task:string,signal:AbortSignal)=>PromiseLike<Result>
 retainOnAttachmentError:(error:unknown)=>boolean
}
async function receipt(write:()=>PromiseLike<Result>,timeout:number){
 try{
  const result=await withRequestDeadline(timeout,write)
  if(result?.error===null&&isId(result.data))return result.data
  if(rejected(result?.error))return false
 }catch{/* A lost response is not a rejection. */}
 return null
}

/** Do not compensate for an ambiguous write. The signed, exact read can
 * recover a lost assignment receipt; an empty or unreadable result cannot. */
export async function saveTaskAssignments(others:readonly string[],io:TaskSave,writeMs=8000,readMs=6000){
 const task=await receipt(io.create,writeMs)
 if(task===null)throw new TaskSaveUnconfirmed()
 if(task===false)throw Error('Taak kon niet worden aangemaakt.')
 async function discard(task:string){
  try{
   const result=await withRequestDeadline(readMs,signal=>io.remove(task,signal))
   const row=result?.data as {id?:unknown}|null
   if(result?.error===null&&row?.id===task)return
  }catch{/* No deletion receipt; do not advise creating a duplicate. */}
  throw new TaskSaveUnconfirmed()
 }
 for(const recipient of others){
  const assignment=await receipt(()=>io.assign(task,recipient),writeMs)
  if(assignment===false){await discard(task);throw Error('Opslaan mislukt. Controleer je invoer en probeer opnieuw.')}
  if(assignment!==null)continue
  try{
   const result=await withRequestDeadline(readMs,signal=>io.read(task,recipient,signal))
   const row=result?.data as {id?:unknown;task_id?:unknown;user_id?:unknown}|null
   if(result?.error===null&&isId(row?.id)&&row?.task_id===task&&row.user_id===recipient)continue
  }catch{/* Stop without replaying the write or removing the task. */}
  throw new TaskSaveUnconfirmed()
 }
 try{await io.attach(task)}
 catch(error){
  if(!io.retainOnAttachmentError(error))await discard(task)
  throw error
 }
}
