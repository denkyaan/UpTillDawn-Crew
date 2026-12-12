const failedImports=new WeakSet<Error>()

export function trackRoutePreloadFailure(event:Event){
 const failure=(event as Event&{payload?:unknown}).payload
 if(failure instanceof Error)failedImports.add(failure)
}

export function needsRouteReload(error:Error|null){
 return error!==null&&failedImports.has(error)
}
