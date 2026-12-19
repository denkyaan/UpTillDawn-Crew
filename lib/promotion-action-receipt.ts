import {withRequestDeadline} from './request-deadline.ts'

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const confirmedRejection=new Set(['P0001','42501','22023','23514'])
type Receipt={data:unknown;error:unknown}
type Read=PromiseLike<Receipt>&{
 retry?:(enabled:boolean)=>Read
 abortSignal?:(signal:AbortSignal)=>PromiseLike<Receipt>
}

function bounded(load:()=>Read,budget:number,parent?:AbortSignal){
 return withRequestDeadline(budget,signal=>{
  const initial=load()
  const once=initial.retry?.(false)??initial
  return once.abortSignal?.(signal)??once
 },parent)
}
const uuidReceipt=(data:unknown)=>typeof data==='string'&&uuid.test(data)
export async function promotionReceipt(write:()=>Read,expected?:string|null,parent?:AbortSignal){
 try{
  const {data,error}=await bounded(write,8000,parent)
  if(error===null&&(expected===undefined?uuidReceipt(data):data===expected))return 'confirmed'
  if(error&&typeof error==='object'&&'code' in error&&typeof error.code==='string'&&confirmedRejection.has(error.code))return 'rejected'
 }catch{/* Unknown response is not a rejection. */}
 return 'unknown'
}

/** Storage may accept the bytes even when no timely receipt arrives. */
export async function promotionPhotoUpload(upload:()=>PromiseLike<{error:unknown}>,parent?:AbortSignal){
 try{
  const result=await withRequestDeadline(22000,upload,parent)
  return result?.error===null?'confirmed':result?.error?'rejected':'unknown'
 }catch{return 'unknown'}
}

export function promotionPhotoFields(actor:string,subject:string,reference:boolean,path:string,hash:string):Record<string,string>{
 return {
  [reference?'task_id':'assignment_id']:subject,
  [reference?'created_by':'submitted_by']:actor,
  storage_path:path,
  [reference?'sha256':'evidence_sha256']:hash,
 }
}
export async function promotionPhotoReceipt(write:()=>Read,read:(signal:AbortSignal)=>PromiseLike<Receipt>,expected:Record<string,string>,parent?:AbortSignal){
 const outcome=await promotionReceipt(write,undefined,parent)
 if(outcome!=='unknown')return outcome
 try{
  const {data,error}=await withRequestDeadline(6000,read,parent)
  if(error===null&&data&&typeof data==='object'&&'id' in data&&uuidReceipt(data.id)&&
    Object.entries(expected).every(([key,value])=>(data as Record<string,unknown>)[key]===value))return 'confirmed'
 }catch{/* Leave both uploaded content and the user's draft alone. */}
 return 'unknown'
}
