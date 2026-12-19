// Only load the Original wire runtime when a view or form uses the bridge.
export async function invokeOriginalAction(id:string,args:unknown[]):Promise<unknown>{
 return (await import('./transport-runtime.ts')).invokeOriginalAction(id,args)
}
export async function invokeOriginalRead(id:string,args:unknown[]):Promise<unknown>{
 return (await import('./transport-runtime.ts')).invokeOriginalRead(id,args)
}
