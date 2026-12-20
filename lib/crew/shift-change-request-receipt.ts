import {parseAcceptLanguage,parseUiLocale} from '../locale-preferences.ts'
import {shiftPlanUnknown} from './shift-plan-copy.ts'
import {withRequestDeadline} from '../request-deadline.ts'

const copy={
 nl:'Aanvraag niet bevestigd. Controleer je dienstaanvragen voordat je opnieuw probeert.',
 fr:'Demande non confirmée. Vérifiez vos demandes de service avant de réessayer.',
 en:'Request not confirmed. Check your shift requests before trying again.',
 de:'Anfrage nicht bestätigt. Prüfe deine Schichtanfragen, bevor du es erneut versuchst.',
} as const
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function issuedId(value:unknown){return typeof value==='string'&&uuid.test(value)&&value!=='00000000-0000-0000-0000-000000000000'}
const rejectedCodes=new Set(['P0001','22023','23502','23503','23505','23514','42501'])
type Reply={data:unknown;error:unknown}

export class ShiftRequestUnconfirmed extends Error{
 constructor(){super(copy.nl,{cause:'shift_request_unconfirmed'});this.name='ShiftRequestUnconfirmed'}
}

export async function confirmShiftRequest(
 submit:(signal:AbortSignal)=>PromiseLike<Reply>, {signal,budget=8000}:{signal?:AbortSignal;budget?:number}={},
):Promise<'confirmed'|'rejected'>{
 try{
  const result=await withRequestDeadline(budget,submit,signal)
  if(result?.error===null&&issuedId(result.data))return 'confirmed'
  const error=result?.error
  if(error&&typeof error==='object'&&'code' in error&&typeof error.code==='string'&&rejectedCodes.has(error.code))return 'rejected'
 }catch{/* An interrupted response cannot distinguish success from rollback. */}
 throw new ShiftRequestUnconfirmed()
}

export class ShiftPlanUnconfirmed extends Error{
 constructor(){super(shiftPlanUnknown.nl,{cause:'shift_plan_unconfirmed'});this.name='ShiftPlanUnconfirmed'}
}

type PlanRequest=PromiseLike<Reply>&{
 retry?:(enabled:boolean)=>PlanRequest
 abortSignal?:(signal:AbortSignal)=>PlanRequest
}

export async function confirmShiftPlan(
 write:()=>PlanRequest, receipt:'created'|'void', signal?:AbortSignal,
):Promise<{confirmed:true}|{confirmed:false;error:{code:string;message?:string}}>{
 try{
  const result=await withRequestDeadline(8_000,active=>{
   const request=write()
   const once=request.retry?.(false)??request
   return once.abortSignal?.(active)??once
  },signal)
  const data=result?.data
  if(result?.error===null&&(receipt==='void'?data===null:
    issuedId(data)))
   return {confirmed:true}
  const error=result?.error
  if(error&&typeof error==='object'&&'code' in error&&typeof error.code==='string'&&rejectedCodes.has(error.code))
   return {confirmed:false,error:{code:error.code,...('message' in error&&typeof error.message==='string'?{message:error.message}:{})}}
 }catch{/* A lost response cannot distinguish a committed transaction from failure. */}
 throw new ShiftPlanUnconfirmed()
}

function shiftUnconfirmedResponse(request:Request,kind:'shift_request_unconfirmed'|'shift_plan_unconfirmed'){
 const cookie=request.headers.get('cookie')?.split(';').map(part=>part.trim())
  .find(part=>part.startsWith('uptilldawn-language='))?.slice('uptilldawn-language='.length)
 const locale=parseUiLocale(cookie)??parseAcceptLanguage(request.headers.get('accept-language'))??'nl'
 return Response.json({code:kind,error:(kind==='shift_request_unconfirmed'?copy:shiftPlanUnknown)[locale]},
  {status:409,headers:{'Cache-Control':'private, no-store'}})
}
export const shiftRequestUnconfirmedResponse=(request:Request)=>shiftUnconfirmedResponse(request,'shift_request_unconfirmed')
export const shiftPlanUnconfirmedResponse=(request:Request)=>shiftUnconfirmedResponse(request,'shift_plan_unconfirmed')

export type ShiftRequestDecision=
 |{kind:'respond';response:'accepted'|'declined';actorId:string}
 |{kind:'cancel';actorId:string}
 |{kind:'decide';status:'approved'|'rejected';reason:string}

type DecisionRow={id:unknown;status:unknown;replacement_response:unknown;replacement_user_id:unknown;
 requester_id:unknown;decision_reason:unknown}

export function exactShiftDecision(reply:Reply,id:string,decision:ShiftRequestDecision):boolean{
 if(reply?.error!==null||!Array.isArray(reply.data)||reply.data.length!==1)return false
 const row=reply.data[0] as Partial<DecisionRow>|null
 if(!row||row.id!==id)return false
 if(decision.kind==='cancel')return row.status==='cancelled'&&row.requester_id===decision.actorId
 if(decision.kind==='decide')
  return row.status===decision.status&&(decision.status==='approved'||row.decision_reason===decision.reason)
 if(row.replacement_user_id!==decision.actorId||row.replacement_response!==decision.response)return false
 return decision.response==='accepted'?row.status==='pending'||row.status==='approved':row.status==='rejected'
}

export async function confirmShiftDecision(id:string,decision:ShiftRequestDecision,
 submit:(signal:AbortSignal)=>PromiseLike<Reply>,read:(signal:AbortSignal)=>PromiseLike<Reply>,
 {signal,budget=8000}:{signal?:AbortSignal;budget?:number}={}
):Promise<{confirmed:true}|{confirmed:false;error:{code:string;message?:string}}>{
 try{
  return await withRequestDeadline(budget,async active=>{
   const recorded=await Promise.resolve().then(()=>submit(active)).catch(()=>null)
   const error=recorded?.error
   if(error&&typeof error==='object'&&'code' in error&&typeof error.code==='string'&&rejectedCodes.has(error.code))
    return {confirmed:false,error:{code:error.code,...('message' in error&&typeof error.message==='string'?{message:error.message}:{})}}
   if(active.aborted)throw new ShiftRequestUnconfirmed()
   if(!exactShiftDecision(await read(active),id,decision))throw new ShiftRequestUnconfirmed()
   return {confirmed:true}
  },signal)
 }catch{throw new ShiftRequestUnconfirmed()}
}
