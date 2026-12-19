export function createChatDeliveryObserver(waitMs=4_500){
 const listeners=new Map<string,(confirmed:boolean)=>void>()
 return {
  confirm(operationId:string){listeners.get(operationId)?.(true)},
  wait(operationId:string,start:()=>unknown|Promise<unknown>):Promise<boolean>{
   if(listeners.has(operationId))return Promise.resolve(false)
   return new Promise(resolve=>{
    const finish=(confirmed:boolean)=>{
     if(listeners.get(operationId)!==finish)return
     clearTimeout(timer)
     listeners.delete(operationId)
     resolve(confirmed)
    }
    const timer=setTimeout(()=>finish(false),waitMs)
    listeners.set(operationId,finish)
    // An ordinary sync cycle can finish without ever reaching this operation.
    // Only the receipt emitted for this ID can resolve as delivered.
    void Promise.resolve().then(start).then(()=>finish(false),()=>finish(false))
   })
  },
 }
}
