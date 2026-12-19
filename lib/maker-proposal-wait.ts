import {withRequestDeadline} from './request-deadline.ts'

export const makerProposalWaitMessage='De AI reageerde niet op tijd. Je invoer is niet gewijzigd; probeer opnieuw.'
export class MakerProposalWaitError extends Error {
 readonly status:408|504
 constructor(status:408|504){
  super(makerProposalWaitMessage)
  this.status=status
 }
}

/** Stop waiting on an inert or disconnected proposal. A provider call already
 * started may finish remotely; this does not replay it or apply its output. */
export async function awaitMakerProposal<T>(request:Pick<Request,'signal'>,run:(signal:AbortSignal)=>PromiseLike<T>,timeoutMs=18_000):Promise<T>{
 try{return await withRequestDeadline(timeoutMs,run,request.signal)}
 catch(error){
  if(request.signal.aborted)throw new MakerProposalWaitError(408)
  if(error instanceof DOMException&&error.name==='TimeoutError')throw new MakerProposalWaitError(504)
  throw error
 }
}
