/** Stop sibling reads immediately when a required export source fails,
 * without cancelling the request's later audit or response work. */
export async function exportReadGroup<T>(parent:AbortSignal,read:(signal:AbortSignal)=>PromiseLike<T>):Promise<T>{
 const siblings=new AbortController()
 const signal=AbortSignal.any([parent,siblings.signal])
 signal.throwIfAborted()
 try{return await read(signal)}
 catch(error){siblings.abort(error);throw error}
}
