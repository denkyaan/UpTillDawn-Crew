/** Keep bounded browser requests working on engines without AbortSignal.timeout. */
export function browserTimeoutSignal(milliseconds:number):AbortSignal {
 if(typeof AbortSignal.timeout==='function')return AbortSignal.timeout(milliseconds)
 const controller=new AbortController()
 setTimeout(()=>controller.abort(new DOMException('Request timed out','TimeoutError')),milliseconds)
 return controller.signal
}
