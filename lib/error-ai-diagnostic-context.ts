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

function parseDiagnosticJson(value:string){
  if(value.length>24_576)return null // A 1400-token diagnostic never needs this much textual framing.
  const trimmed=value.trim()
  try{return JSON.parse(trimmed)}catch{}
  const fenced=trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]
  if(fenced){
    try{return JSON.parse(fenced.trim())}catch{}
  }
  const start=trimmed.indexOf('{')
  const end=trimmed.lastIndexOf('}')
  if(start>=0&&end>start){
    try{return JSON.parse(trimmed.slice(start,end+1))}catch{}
  }
  return null
}

const diagnosticObject=(value:unknown):value is Record<string,unknown>=>
 value!==null&&typeof value==='object'&&!Array.isArray(value)

export function normalizeErrorAiPayload(raw:unknown):unknown{
 const response=diagnosticObject(raw)?raw.response:undefined
 const value=response??raw
 const decoded=typeof value==='string'?parseDiagnosticJson(value):value
 if(!diagnosticObject(decoded))return decoded
 for(const candidate of [decoded.result,decoded.output]){
  if(diagnosticObject(candidate))return candidate
  if(typeof candidate==='string'){
   const parsed=parseDiagnosticJson(candidate)
   if(diagnosticObject(parsed))return parsed
  }
 }
 return decoded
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

export type ErrorAiReport={
 id:string;route:string;error_name:string|null;error_message:string;source:string;reported_count:number
}

export function validErrorAiId(value:unknown):value is string{
 return typeof value==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)&&
  value!=='00000000-0000-0000-0000-000000000000'
}

export function errorAiClaimedReport(value:unknown,reportId:string):ErrorAiReport|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null
 const {id,route,error_name,error_message,source,reported_count}=value as Record<string,unknown>
 if(!validErrorAiId(id)||id.toLowerCase()!==reportId.toLowerCase()||typeof route!=='string'||
    (error_name!==null&&typeof error_name!=='string')||typeof error_message!=='string'||typeof source!=='string'||
    typeof reported_count!=='number'||!Number.isSafeInteger(reported_count)||reported_count<1)return null
 return {id,route,error_name,error_message,source,reported_count}
}

/** An abandoned reply is not proof that the database rolled back. Do not retry writes. */
export async function boundedErrorAiStore<T>(run:(signal:AbortSignal)=>PromiseLike<T>,limitMs=4_000):Promise<T>{
 const controller=new AbortController()
 let timer:ReturnType<typeof setTimeout>|undefined
 try{
  return await Promise.race([
   Promise.resolve().then(()=>run(controller.signal)),
   new Promise<never>((_,reject)=>{
    timer=setTimeout(()=>{reject(new Error('ERROR_AI_STORE_TIMEOUT'));controller.abort()},limitMs)
   }),
  ])
 }finally{
  if(timer!==undefined)clearTimeout(timer)
 }
}
