import "server-only"
import {withRequestDeadline} from "../request-deadline.ts"
import {CONTRACT_ARCHIVE_BUCKET,contractArchivePath,isContractArchivePath,readContractArchiveObject,type ContractArchiveDocumentType,type ContractArchiveKind} from "./contract-archive"

/** Privileged storage operations: call only after independent administration authorization. */
export type ArchiveStorageClient={
 storage:{from(bucket:string):{
  upload(path:string,bytes:Uint8Array,options:{contentType:string;upsert:boolean;cacheControl:string}):Promise<{error:unknown}>
  download(path:string,options?:object,parameters?:{signal:AbortSignal}):Promise<{data:Blob|null;error:unknown}>
 }}
}
/** Inject an authorized server-side storage client; never embed privileged keys here. */

function validPdf(bytes:Uint8Array):boolean{
 if(bytes.byteLength<10||new TextDecoder().decode(bytes.slice(0,5))!=="%PDF-")return false
 return /%%EOF\s*$/.test(new TextDecoder("latin1").decode(bytes.slice(-1024)))
}

async function digestHex(bytes:Uint8Array):Promise<string>{
 const hash=await crypto.subtle.digest("SHA-256",bytes)
 return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("")
}
export async function uploadContractArchive(input:{
 documentType:ContractArchiveDocumentType
 documentId:string
 version:number
 kind:ContractArchiveKind
 bytes:Uint8Array
 client:ArchiveStorageClient
}):Promise<{path:string;sha256:string}>{
 const {bytes,kind,client}=input
 if(bytes.byteLength===0||bytes.byteLength>15*1024*1024)throw new Error("Contract archive file size invalid")
 if(kind!=="evidence"&&!validPdf(bytes))throw new Error("Contract archive requires a complete PDF")
 if(kind==="evidence"){
  try{JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes))}catch{throw new Error("Contract evidence requires valid JSON")}
 }
 const sha256=await digestHex(bytes)
 const path=contractArchivePath({...input,sha256})
 // The pinned storage SDK has no upload AbortSignal. Bound the wait and
 // leave a late upload unconfirmed; never start read-back or another upload.
 const {error}=await withRequestDeadline(30_000,()=>client.storage.from(CONTRACT_ARCHIVE_BUCKET).upload(path,bytes,{
  contentType:kind==="evidence"?"application/json":"application/pdf",
  upsert:false,
  cacheControl:"0"
 })).catch(()=>{throw new Error("Contract archive upload failed")})
 if(error){
  // Content-addressed archives are immutable. A concurrent retry may have
  // already uploaded these exact bytes; never overwrite or trust an error alone.
  try{
   const existing=await downloadContractArchive(path,client)
   if(existing.byteLength!==bytes.byteLength||await digestHex(existing)!==sha256){
    throw new Error("Existing archive does not match upload")
   }
  }catch{throw new Error("Contract archive upload failed")}
 }
 return {path,sha256}
}
export async function downloadContractArchive(path:string,client:ArchiveStorageClient,signal?:AbortSignal):Promise<Uint8Array>{
 if(!isContractArchivePath(path))throw new Error("Invalid contract archive path")
 const bytes=await readContractArchiveObject(deadline=>
  client.storage.from(CONTRACT_ARCHIVE_BUCKET).download(path,{}, {signal:deadline}),signal)
 if(bytes.byteLength===0||bytes.byteLength>15*1024*1024)throw new Error("Contract archive file size invalid")
 const kind=path.split("/").at(-1)?.startsWith("evidence-")?"evidence":"pdf"
 if(kind==="pdf"&&!validPdf(bytes))throw new Error("Contract archive PDF invalid or incomplete")
 if(kind==="evidence"){
  try{JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes))}catch{throw new Error("Contract archive evidence JSON invalid")}
 }
 const expected=path.split("/").at(-1)?.match(/-([a-f0-9]{64})\.(pdf|json)$/)?.[1]
 if(!expected||await digestHex(bytes)!==expected)throw new Error("Contract archive integrity check failed")
 return bytes
}
