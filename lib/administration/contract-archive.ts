import {withRequestDeadline} from "../request-deadline.ts"

/**
 * Private contract archive object naming.
 *
 * Only a server-side storage client with explicit administration authorization
 * may use these paths. Never expose this bucket through public URLs.
 */
export const CONTRACT_ARCHIVE_BUCKET="administration-contracts" as const
export type ContractArchiveKind="draft"|"signed"|"evidence"
export type ContractArchiveDocumentType="artist"|"staff"
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const digest=/^[a-f0-9]{64}$/
export function contractArchivePath(input:{
 documentType:ContractArchiveDocumentType
 documentId:string
 version:number
 kind:ContractArchiveKind
 sha256:string
}):string{
 if(!uuid.test(input.documentId))throw new Error("Invalid contract document ID")
 if(!Number.isSafeInteger(input.version)||input.version<1)throw new Error("Invalid contract version")
 if(!digest.test(input.sha256))throw new Error("Invalid contract digest")
 if(!["artist","staff"].includes(input.documentType)||!["draft","signed","evidence"].includes(input.kind))throw new Error("Invalid contract archive category")
 const extension=input.kind==="evidence"?"json":"pdf"
 return [input.documentType,input.documentId,"v"+input.version,input.kind+"-"+input.sha256+"."+extension].join("/")
}
export function isContractArchivePath(path:string):boolean{
 const parts=path.split("/")
 if(parts.length!==4)return false
 const [documentType,documentId,version,file]=parts
 if(documentType!=="artist"&&documentType!=="staff")return false
 if(!uuid.test(documentId)||!/^v[1-9][0-9]*$/.test(version)||!Number.isSafeInteger(Number(version.slice(1))))return false
 return /^(draft|signed)-[a-f0-9]{64}\.pdf$/.test(file)||/^evidence-[a-f0-9]{64}\.json$/.test(file)
}

/** Only classify the Storage transport here; integrity checks remain separate. */
export class ContractArchiveReadUnavailable extends Error {
 constructor(){super("Contract archive download failed")}
}
class ContractArchiveReadMissing extends Error {
 constructor(){super("Contract archive download failed")}
}
class ContractArchiveReadInvalidSize extends Error {
 constructor(){super("Contract archive file size invalid")}
}
const maxArchiveBytes=15*1024*1024
export async function readContractArchiveObject(
 download:(signal:AbortSignal)=>Promise<{data:Blob|null;error:unknown}>,
 parent?:AbortSignal
){
 try{
  return await withRequestDeadline(20_000,async signal=>{
   const result=await download(signal)
   signal.throwIfAborted()
   if(result?.error!==null){
    const error=result?.error as {status?:unknown;statusCode?:unknown}|undefined
    if(error?.status===401||error?.status===403||error?.status===404||
     (error?.status===400&&(error.statusCode==="NoSuchKey"||error.statusCode==="AccessDenied")))throw new ContractArchiveReadMissing()
    throw new ContractArchiveReadUnavailable()
   }
   if(!result.data)throw new ContractArchiveReadUnavailable()
   const size=result.data.size
   if(!Number.isSafeInteger(size)||size<=0||size>maxArchiveBytes)throw new ContractArchiveReadInvalidSize()
   const bytes=new Uint8Array(await result.data.arrayBuffer())
   signal.throwIfAborted()
   if(bytes.byteLength!==size)throw new ContractArchiveReadInvalidSize()
   return bytes
  },parent)
 }catch(error){
  if(error instanceof ContractArchiveReadMissing||error instanceof ContractArchiveReadUnavailable||
   error instanceof ContractArchiveReadInvalidSize)throw error
  throw new ContractArchiveReadUnavailable()
 }
}
export function contractArchiveDownloadError(error:unknown):Response{
 const unavailable=error instanceof ContractArchiveReadUnavailable
 return new Response(unavailable?"Contract archive temporarily unavailable":"Contract archive unavailable",{
  status:unavailable?503:404,headers:{"Cache-Control":"private, no-store"}
 })
}
