import {withRequestDeadline} from '../request-deadline.ts'

type AssistantRead=PromiseSettledResult<{data?:unknown;count?:unknown;error:unknown}>

const unavailable={available:false} as const

/** Keep an incomplete query distinct from an authoritative zero or empty list. */
export function assistantSample(result:AssistantRead){
 if(result.status!=='fulfilled'||result.value.error||!Array.isArray(result.value.data))return unavailable
 return result.value.data
}

export function assistantExactCount(result:AssistantRead,details:Record<string,unknown>={}){
 if(result.status!=='fulfilled'||result.value.error)return unavailable
 const {count}=result.value
 if(typeof count!=='number'||!Number.isSafeInteger(count)||count<0)return unavailable
 return {...details,count,complete:true}
}

// Each read has the same short deadline so one stalled source cannot discard
// the results from the others. Never turn SDK retries into background reads.
export function readAssistantDatabaseQuery<T>(
 query:{retry(enabled:boolean):{abortSignal(signal:AbortSignal):PromiseLike<T>}},
 signal:AbortSignal,
){
 return withRequestDeadline(4000,deadline=>query.retry(false).abortSignal(deadline),signal)
}

export function hasAssistantEvidence(results:readonly AssistantRead[]):boolean{
 return results.some(result=>assistantSample(result)!==unavailable||
  assistantExactCount(result)!==unavailable)
}
