const transitions={
 draft:{DRAFT:'draft',PENDING:'sent',COMPLETED:'completed',REJECTED:'rejected',CANCELLED:'cancelled'},
 sent:{PENDING:'sent',COMPLETED:'completed',REJECTED:'rejected',CANCELLED:'cancelled'},
 completed:{COMPLETED:'completed'},rejected:{REJECTED:'rejected'},cancelled:{CANCELLED:'cancelled'},
} as const
export type ContractSigningState=keyof typeof transitions
const state=(value:unknown):value is ContractSigningState=>
 typeof value==='string'&&Object.hasOwn(transitions,value)
export function reconcileSigningState(current:ContractSigningState,remote:string):ContractSigningState{
 if(!state(current))throw new Error('Unexpected signing state transition')
 const allowed:Partial<Record<string,ContractSigningState>>=transitions[current]
 const next=Object.hasOwn(allowed,remote)?allowed[remote]:undefined
 if(!next)throw new Error('Unexpected signing state transition')
 return next
}

export type SigningObservation={
 bookingId:string;versionId:string;version:number
 state:ContractSigningState;remoteState:ContractSigningState;requiresReconciliation:boolean
}

export function matchesSigningObservation(value:unknown,expected:Pick<SigningObservation,'bookingId'|'versionId'|'version'>):value is SigningObservation{
 if(!value||typeof value!=='object'||Array.isArray(value))return false
 const row=value as Partial<SigningObservation>
 return row.bookingId===expected.bookingId&&row.versionId===expected.versionId&&row.version===expected.version&&
  state(row.state)&&state(row.remoteState)&&row.requiresReconciliation===(row.state!==row.remoteState)&&
  (row.state==='draft'||(row.state==='sent'&&row.remoteState!=='draft')||row.state===row.remoteState)
}

// The signed provider lookup has a seven-second server deadline.
export const signingStatusTransportMs=8500
