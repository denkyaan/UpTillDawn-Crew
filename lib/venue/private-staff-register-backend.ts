import type {CheckoutReference,CheckoutScope} from './register-checkout-intent.ts'
import type {StaffRegisterBackend} from './staff-register-request.ts'

const operations={
 scope:'select upt_private.own_register_current_operator_scope() value',
 catalogue:'select upt_private.own_register_operator_catalogue($1,$2,$3,$4) value',
 checkout:'select upt_private.settle_own_register_checkout($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9) value',
 receipt:`select jsonb_build_object('receipt',
  upt_private.own_register_receipt_for_operator($1,$2,$3,$4,$5),'closure',
  upt_private.own_register_unbooked_for_operator($1,$2,$3,$4,$5)) value`,
 close:'select upt_private.close_own_register_unbooked_request($1,$2,$3,$4,$5,$6) value',
} as const

type ExecuteSignedRegisterStatement=(
 statement:(typeof operations)[keyof typeof operations],
 values:(string|number|boolean|null)[],
)=>Promise<unknown>
const scopeArgs=(scope:CheckoutScope)=>[scope.station,scope.eventId,scope.workplaceId,scope.workSessionId]
const referenceArgs=(ref:CheckoutReference)=>[...scopeArgs(ref),ref.requestId]
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)

/** Only usable by a host that can run these private functions on a transaction
 * bound to the verified operator identity. Never call with owner/service-role
 * authority as a substitute for the operator. No grants or route are defined. */
export function privateStaffRegisterBackend(execute:ExecuteSignedRegisterStatement):StaffRegisterBackend{
 return {
  discover:()=>execute(operations.scope,[]),
  catalogue:scope=>execute(operations.catalogue,scopeArgs(scope)),
  async checkout(intent){
   const value=await execute(operations.checkout,[...referenceArgs(intent),
    intent.station==='bar'?intent.receivedHalfUnits:intent.receivedCents,JSON.stringify(intent.tiles),
    intent.station==='tokens'?intent.tariffRevision:null,intent.station==='bar'?intent.receivedHalfPieces:null])
   return {status:'found',receipt:value}
  },
  async receipt(ref){
   const value=await execute(operations.receipt,referenceArgs(ref))
   if(!record(value)||!Object.hasOwn(value,'receipt')||!Object.hasOwn(value,'closure'))return {status:'unavailable'}
   if(value.receipt===null&&value.closure===null)return {status:'absent'}
   if(value.receipt!==null&&value.closure===null)return {status:'found',receipt:value.receipt}
   if(value.receipt===null&&value.closure!==null)return {status:'closed-unbooked',closure:value.closure}
   return {status:'unavailable'}
  },
  async closeUnbooked(ref,tenderClear){
   const value=await execute(operations.close,[...referenceArgs(ref),tenderClear])
   if(!record(value))return {status:'unavailable'}
   if(value.status==='recorded')return {status:'found',receipt:value.receipt}
   return value.status==='closed-unbooked'?{status:'closed-unbooked',closure:value}:{status:'unavailable'}
  },
 }
}
