const localPath=/^\/(?![\/\\])[^\u0000-\u0020\\]*$/
export function errorReportPath(value:string):string{
 const path=value.split(/[?#]/,1)[0]
 return localPath.test(path)?path:"/"
}

const sources=new Set(["boundary","runtime","promise","manual","api"])
const signalPatterns=[
 ["timeout",/timeout|timed out/],["database",/database|postgres|postgrest/],
 ["validation",/invalid|validation/],["runtime",/chunkload|chunk load|syntaxerror|typeerror/],
 ["connectivity",/connection|socket|offline/],["configuration",/config|environment/],
 ["rate_limit",/too many requests|rate.limit/],
] as const

/** The model gets a finite diagnostic vocabulary, never raw report fields. */
export function errorAiDiagnosticContext(report:{source:string;error_message:string;error_name:string|null;reported_count:number}){
 const detail=(report.error_name+" "+report.error_message).toLowerCase().slice(0,4200)
 return {
  source:sources.has(report.source)?report.source:"unknown",
  signals:signalPatterns.filter(([,pattern])=>pattern.test(detail)).map(([signal])=>signal),
  repeated:Math.min(1000,Math.max(1,Math.trunc(Number(report.reported_count)||1))),
 }
}

export async function boundedErrorAiCall<T>(run:()=>Promise<T>,limitMs=8000):Promise<T>{
 let timer:ReturnType<typeof setTimeout>|undefined
 try{
  return await Promise.race([
   Promise.resolve().then(run),
   new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error("ERROR_AI_TIMEOUT")),limitMs)}),
  ])
 }finally{
  if(timer!==undefined)clearTimeout(timer)
 }
}
