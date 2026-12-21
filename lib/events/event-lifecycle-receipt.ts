import {parseEventConfirmations,type EventStep,type StepState} from './event-lifecycle-checklist.ts'

export type LifecycleReply={data:unknown;error:unknown}
const rejectedCodes=new Set(['22023','42501'])

export function observeEventLifecycleReceipt(
 reply:LifecycleReply|null|undefined,expected?:{step:EventStep;state:StepState},
){
 if(reply?.error!==null){
  const error=reply?.error
  if(expected&&error&&typeof error==='object'&&'code' in error&&typeof error.code==='string'&&rejectedCodes.has(error.code))
   return {kind:'rejected' as const}
  return {kind:'unconfirmed' as const}
 }
 const confirmations=parseEventConfirmations(reply.data)
 if(!confirmations||(expected&&(confirmations[expected.step]?.state??'open')!==expected.state))
  return {kind:'unconfirmed' as const}
 return {kind:'confirmed' as const,confirmations}
}
