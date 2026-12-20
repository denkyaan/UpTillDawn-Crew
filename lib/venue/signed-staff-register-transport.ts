import {registerSettlementItems} from './register-checkout-intent.ts'
import type {CheckoutReference,CheckoutScope} from './register-checkout-intent.ts'
import type {StaffRegisterBackend} from './staff-register-request.ts'

export const STAFF_REGISTER_RPC='upt_own_register_staff_transport' as const
const scope=(ref:CheckoutScope)=>({
 p_station:ref.station,p_event:ref.eventId,p_workplace:ref.workplaceId,p_session:ref.workSessionId,
})
const reference=(ref:CheckoutReference)=>({...scope(ref),p_request:ref.requestId})
type Scope=ReturnType<typeof scope>
type Reference=ReturnType<typeof reference>

type StaffRegisterCommand=
 | {p_command:'discover'}
 | (Scope & {p_command:'catalogue'|'shift-summary'})
 | (Reference & {p_command:'receipt'|'tile-photo'})
 | (Reference & {p_command:'close';p_tender_clear:true})
 | (Reference & {p_command:'checkout';p_received:number;p_tiles:ReturnType<typeof registerSettlementItems>;p_tariff?:number;p_half_pieces?:number})
export type StaffRegisterRpc=(name:typeof STAFF_REGISTER_RPC,args:StaffRegisterCommand,signal:AbortSignal)=>
 PromiseLike<{data:unknown;error:unknown}>

const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)

export function staffRegisterReceiptResult(value:unknown){
 if(!record(value)||Object.keys(value).length!==2||!Object.hasOwn(value,'receipt')||!Object.hasOwn(value,'closure'))return {status:'unavailable'}
 if(value.receipt===null&&value.closure===null)return {status:'absent'}
 if(value.receipt!==null&&value.closure===null)return {status:'found',receipt:value.receipt}
 if(value.receipt===null&&value.closure!==null)return {status:'closed-unbooked',closure:value.closure}
 return {status:'unavailable'}
}
export function staffRegisterCloseResult(value:unknown){
 if(!record(value))return {status:'unavailable'}
 if(value.status==='recorded')return {status:'found',receipt:value.receipt}
 return value.status==='closed-unbooked'?{status:'closed-unbooked',closure:value}:{status:'unavailable'}
}

/** For the caller's signed employee client only. The SQL migration grants no
 * execute permission and the switch remains off. Responses need the separately
 * validated HTTP boundary. Errors must not become confirmed missing receipts. */
export function signedStaffRegisterTransport(rpc:StaffRegisterRpc,signal=new AbortController().signal):StaffRegisterBackend{
 const dispatch=async(args:StaffRegisterCommand)=>{
  signal.throwIfAborted()
  const reply=await rpc(STAFF_REGISTER_RPC,args,signal)
  signal.throwIfAborted()
  if(!reply||reply.error!==null||!Object.hasOwn(reply,'data'))throw new Error('Staff register unavailable')
  return reply.data
 }
 return {
  discover:()=>dispatch({p_command:'discover'}),
  photo:ref=>dispatch({p_command:'tile-photo',...scope(ref),p_request:ref.tileId}),
  catalogue:ref=>dispatch({p_command:'catalogue',...scope(ref)}),
  shiftSummary:ref=>dispatch({p_command:'shift-summary',...scope(ref)}),
  async checkout(intent){
   const receipt=await dispatch({
    p_command:'checkout',...reference(intent),p_received:intent.station==='bar'?intent.receivedHalfUnits:intent.receivedCents,
    p_tiles:registerSettlementItems(intent),
    ...(intent.station==='bar'?{p_half_pieces:intent.receivedHalfPieces}:{}),
    ...(intent.station==='tokens'?{p_tariff:intent.tariffRevision}:{}),
   })
   return {status:'found',receipt}
  },
  async receipt(ref){
   return staffRegisterReceiptResult(await dispatch({p_command:'receipt',...reference(ref)}))
  },
  async closeUnbooked(ref,tenderClear){
   return staffRegisterCloseResult(await dispatch({p_command:'close',...reference(ref),p_tender_clear:tenderClear}))
  },
 }
}
