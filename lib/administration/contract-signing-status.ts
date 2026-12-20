import "server-only"
import {getContractSigningStatus} from "./documenso-envelope"

import {reconcileSigningState,type ContractSigningState} from "./contract-signing-observation"

export {reconcileSigningState,type ContractSigningState}

export async function checkContractSigningState(input:{
 envelopeId:string
 current:ContractSigningState
}):Promise<ContractSigningState>{
 const remote=await getContractSigningStatus(input.envelopeId)
 if(remote.id!==input.envelopeId)throw new Error("Remote signing envelope identity mismatch")
 return reconcileSigningState(input.current,remote.status)
}
