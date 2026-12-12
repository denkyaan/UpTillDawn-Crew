export const pushTimeout=6000
export function pushStep<T>(signal:AbortSignal,run:()=>PromiseLike<T>):Promise<T>{
  return new Promise((resolve,reject)=>{
    const stop=()=>reject(Error("Push operation timed out"))
    if(signal.aborted){stop();return}
    signal.addEventListener("abort",stop,{once:true})
    Promise.resolve().then(()=>{
      if(signal.aborted)throw Error("Push operation timed out")
      return run()
    }).then(resolve,reject).then(()=>signal.removeEventListener("abort",stop))
  })
}
export async function pushRuntime<T>(run:(signal:AbortSignal)=>Promise<T>,timeout=pushTimeout):Promise<T>{
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),timeout)
  try{return await pushStep(controller.signal,()=>run(controller.signal))}
  finally{clearTimeout(timer);controller.abort()}
}
