import type {CashShiftAttempt,CashShiftScope,CashShiftTransport} from './own-shift-closeout.ts'

export const CASH_CLOSEOUT_CANDIDATE_RPC='upt_own_register_admin_closeout_candidate' as const
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
type ScopeRequest={p_event:string;p_workplace:string}
type ExactRequest=ScopeRequest&{p_station:'tokens'|'merch';p_shift:string}
type CandidateCommand= (ScopeRequest&{p_command:'scope'}) | (ExactRequest&{p_command:'read'|'preview'}) |
 (ExactRequest&{p_command:'confirm';p_request:string;p_fingerprint:string;p_opening:number;p_counted:number;p_confirmed:true})
export type CashCloseoutCandidateRpc=(name:typeof CASH_CLOSEOUT_CANDIDATE_RPC,args:CandidateCommand)=>
 {abortSignal:(signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>}

function scopeOf(c:CashShiftScope):ExactRequest{
 return {p_event:c.eventId,p_workplace:c.workplaceId,p_station:c.station,p_shift:c.scheduledShiftId}
}
async function call(rpc:CashCloseoutCandidateRpc,input:CandidateCommand,signal:AbortSignal){
 const result=await rpc(CASH_CLOSEOUT_CANDIDATE_RPC,input).abortSignal(signal)
 if(result?.error!==null||!Object.hasOwn(result,'data'))throw Error('Cash closeout unavailable')
 return result.data
}
/** Both the compiled rehearsal switch and the signed database grant/scope
 * must be on before this control mounts; either can independently deny it. */
export async function discoverCashCloseoutCandidate(rpc:CashCloseoutCandidateRpc,input:{
 enabled:boolean;approvedAdmin:boolean;eventId:string;workplaceId:string
}):Promise<CashShiftScope|null>{
 const {enabled,approvedAdmin,eventId,workplaceId}=input
 if(!enabled||!approvedAdmin||!uuid.test(eventId)||!uuid.test(workplaceId))return null
 const controller=new AbortController()
 const timer=setTimeout(()=>controller.abort(),3000)
 try{
  const result=await call(rpc,{p_command:'scope',p_event:eventId,p_workplace:workplaceId},controller.signal)
  if(controller.signal.aborted||!result||typeof result!=='object'||Array.isArray(result))return null
  const r=result as Record<string,unknown>
  if(r.eventId!==eventId||r.workplaceId!==workplaceId||(r.station!=='tokens'&&r.station!=='merch')||
    typeof r.scheduledShiftId!=='string'||!uuid.test(r.scheduledShiftId))return null
  return {eventId,workplaceId,station:r.station,scheduledShiftId:r.scheduledShiftId}
 }catch{return null}finally{clearTimeout(timer);controller.abort()}
}
export function signedCashCloseoutCandidate(rpc:CashCloseoutCandidateRpc):CashShiftTransport{
 return {
  read:(scope,signal)=>call(rpc,{p_command:'read',...scopeOf(scope)},signal),
  preview:(scope,signal)=>call(rpc,{p_command:'preview',...scopeOf(scope)},signal),
  confirm:(scope,attempt:CashShiftAttempt,signal)=>call(rpc,{p_command:'confirm',...scopeOf(scope),
   p_request:attempt.requestId,p_fingerprint:attempt.fingerprint,p_opening:attempt.openingCents,
   p_counted:attempt.countedCents,p_confirmed:attempt.confirmed},signal),
 }
}
