import type {CheckoutScope} from './register-checkout-intent.ts'

type WorkplaceContext=Pick<CheckoutScope,'eventId'|'workplaceId'>
type OperatorEntry={status:'ready';scope:CheckoutScope}|{status:'inactive'|'different-workplace'|'unavailable'}
const id=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value)

/** Only consume a server-confirmed scope for this selected workplace card.
 * This is display gating, not permission to read or settle a transaction. */
export function readCurrentOperatorRegister(expected:WorkplaceContext,value:unknown):OperatorEntry{
 if(!id(expected.eventId)||!id(expected.workplaceId))return {status:'unavailable'}
 if(value===null)return {status:'inactive'}
 if(typeof value!=='object'||!value||Array.isArray(value))return {status:'unavailable'}
 const v=value as Record<string,unknown>
 if(Object.keys(v).length!==4||!['station','eventId','workplaceId','workSessionId'].every(k=>Object.hasOwn(v,k)))
  return {status:'unavailable'}
 const {station,eventId,workplaceId,workSessionId}=v
 if(!id(eventId)||!id(workplaceId)||!id(workSessionId)||(station!=='tokens'&&station!=='bar'&&station!=='merch'))
  return {status:'unavailable'}
 if(eventId!==expected.eventId||workplaceId!==expected.workplaceId)return {status:'different-workplace'}
 return {status:'ready',scope:{station,eventId,workplaceId,workSessionId}}
}
