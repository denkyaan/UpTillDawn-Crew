import {withRequestDeadline} from './request-deadline.ts'
import {validErrorAiId} from './error-ai-diagnostic-context.ts'
import {readStrictJson} from './strict-json-body.ts'

type WriteReply={data:unknown;error:unknown}
type WriteRequest=PromiseLike<WriteReply>&{
 retry?:(enabled:boolean)=>WriteRequest
 abortSignal?:(signal:AbortSignal)=>WriteRequest
}
const rejectedCodes=new Set(['P0001','42501','22023','23514'])
const headers={'Cache-Control':'no-store'}

export async function boundedErrorReportBody(
 request:Request,timeoutMs=5000,
):Promise<{payload:unknown}|{failure:Response}>{
 try{return {payload:await readStrictJson(request,32768,{signal:request.signal,timeoutMs})}}
 catch(error){
  if(request.signal.aborted||(error instanceof Error&&
    (error.name==='TimeoutError'||error.message==='body_incomplete'))){
   return {failure:Response.json({error:'Het foutrapport is niet volledig ontvangen.'},{status:408,headers})}
  }
  const status=error instanceof Error&&error.message==='too_large'?413:400
  return {failure:Response.json({error:'Ongeldig of te groot foutrapport.'},{status,headers})}
 }
}


export async function confirmedErrorReportWrite(
 write:()=>WriteRequest,parent:AbortSignal,
):Promise<{id:string;deduplicated:boolean}|{failure:Response}>{
 try{
  const {data,error}=await withRequestDeadline(6000,signal=>{
   const pending=write()
   const once=pending.retry?.(false)??pending
   return once.abortSignal?.(signal)??once
  },parent)
  if(error&&typeof error==='object'&&'code' in error&&typeof error.code==='string'&&rejectedCodes.has(error.code))
   return {failure:Response.json({error:'Foutrapport kon niet worden opgeslagen.'},{status:400,headers})}
  if(!error&&data&&typeof data==='object'&&!Array.isArray(data)&&'id' in data&&validErrorAiId(data.id)&&
   data.id!=='00000000-0000-0000-0000-000000000000'){
   return {id:data.id,deduplicated:'deduplicated' in data&&data.deduplicated===true}
  }
  if(!error)return {failure:Response.json({error:'Opslag van het foutrapport is niet bevestigd.'},{status:500,headers})}
 }catch{/* An interrupted reply cannot distinguish a committed report from a rollback. */}
 return {failure:Response.json({error:'Opslag van het foutrapport is niet bevestigd.'},{status:503,headers})}
}

export function startErrorReportAnalysis(run:()=>Promise<unknown>,waitUntil?:((job:Promise<unknown>)=>void)){
 const job=Promise.resolve().then(run).catch(()=>console.error('[error-report] analyse niet bevestigd'))
 try{waitUntil?.(job)}
 catch{
  // Report storage was already confirmed. Keep the receipt and never start
  // a duplicate attempt here; existing lease monitoring handles interruption.
  console.error('[error-report] achtergrondplanning niet bevestigd')
 }
}
