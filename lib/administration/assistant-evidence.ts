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
