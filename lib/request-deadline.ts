/** A cancellable deadline using the common AbortController API.
 * Keep the deadline active through response parsing and release listeners
 * even if the request ignores abort or a caller changes views. */
export async function withRequestDeadline<T>(
  timeoutMs:number,
  load:(signal:AbortSignal)=>PromiseLike<T>|T,
  parent?:AbortSignal,
):Promise<T>{
  const cancelled=()=>parent?.reason??new DOMException('Request cancelled','AbortError')
  if(parent?.aborted)throw cancelled()
  const controller=new AbortController()
  let rejectStopped!:(reason:unknown)=>void
  const stopped=new Promise<never>((_,reject)=>{rejectStopped=reject})
  const stop=(reason:unknown)=>{
    if(controller.signal.aborted)return
    rejectStopped(reason)
    controller.abort(reason)
  }
  const cancel=()=>stop(cancelled())
  parent?.addEventListener('abort',cancel,{once:true})
  const timer=setTimeout(()=>stop(new DOMException('Request timed out','TimeoutError')),timeoutMs)
  try{
    return await Promise.race([
      Promise.resolve().then(()=>{if(controller.signal.aborted)throw cancelled();return load(controller.signal)}),
      stopped,
    ])
  }finally{
    clearTimeout(timer)
    parent?.removeEventListener('abort',cancel)
  }
}

export type CancellableQuery<T>=PromiseLike<T>&{
 retry?:(enabled:boolean)=>CancellableQuery<T>
 abortSignal?:(signal:AbortSignal)=>CancellableQuery<T>
}

/** Apply a single attempt and transport cancellation to SDK query builders. */
export function requestQueryOnce<T>(query:CancellableQuery<T>,signal:AbortSignal):PromiseLike<T>{
 const once=query.retry?.(false)??query
 return once.abortSignal?.(signal)??once
}
