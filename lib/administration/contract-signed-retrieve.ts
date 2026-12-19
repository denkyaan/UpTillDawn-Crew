import "server-only"
import {withRequestDeadline} from "../request-deadline.ts"
import {getDocumensoConfig} from "./documenso"
import {getContractSigningStatus} from "./documenso-envelope"
import {archiveCompletedSignedContract} from "./contract-signed-archive"
import type {ArchiveStorageClient} from "./contract-archive-server"
import type {ContractArchiveDocumentType} from "./contract-archive"

/**
 * Signed PDF retrieval is permitted only after checking Documenso's current
 * envelope state. The caller must independently authorize and bind the
 * envelope ID to an approved, immutable local contract version.
 */
export async function retrieveAndArchiveSignedContract(input:{
 documentType:ContractArchiveDocumentType
 documentId:string
 version:number
 persistedEnvelopeId:string
 approvedVersionVerified:boolean
 client:ArchiveStorageClient
}){
 if(!input.approvedVersionVerified)throw new Error("Approved contract version not verified")
 const remote=await getContractSigningStatus(input.persistedEnvelopeId)
 if(remote.id!==input.persistedEnvelopeId||remote.status!=="COMPLETED"){
  throw new Error("Contract signature not complete")
 }
 const config=getDocumensoConfig()
 if(!config)throw new Error("Documenso not configured")
 const pdf=await withRequestDeadline(30_000,async signal=>{
  const response=await fetch(
   config.baseUrl+"/api/v2/envelope/download/"+encodeURIComponent(input.persistedEnvelopeId),
   {headers:{Authorization:config.apiKey,Accept:"application/pdf"},cache:"no-store",redirect:"error",signal}
  )
  const discard=()=>{void response.body?.cancel().catch(()=>{})}
  if(signal.aborted){discard();signal.throwIfAborted()}
  const mediaType=response.headers.get("content-type")?.split(";",1)[0].trim().toLowerCase()
  if(!response.ok||mediaType!=="application/pdf"){
   discard()
   throw new Error("Signed PDF retrieval failed")
  }
  const lengthHeader=response.headers.get("content-length")
  const size=lengthHeader===null?null:Number(lengthHeader)
  if(lengthHeader!==null&&!/^\d+$/.test(lengthHeader)){
   discard()
   throw new Error("Invalid signed PDF content length")
  }
  const maxBytes=15*1024*1024
  if(size!==null&&size>maxBytes){discard();throw new Error("Signed PDF exceeds size limit")}
  const reader=response.body?.getReader()
  if(!reader)throw new Error("Signed PDF response is empty")
  const cancel=()=>{void reader.cancel().catch(()=>{})}
  signal.addEventListener("abort",cancel,{once:true})
  const chunks:Uint8Array[]=[]
  let total=0
  try{
   for(;;){
    const part=await reader.read()
    signal.throwIfAborted()
    if(part.done)break
    total+=part.value.byteLength
    if(total>maxBytes){cancel();throw new Error("Signed PDF exceeds size limit")}
    chunks.push(part.value)
   }
  }finally{signal.removeEventListener("abort",cancel);reader.releaseLock()}
  if(total<5)throw new Error("Signed PDF response too short")
  // HTTP clients may decompress the body before exposing it; the encoded
  // Content-Length then describes a different byte sequence.
  const encoding=response.headers.get("content-encoding")?.trim().toLowerCase()
  if(size!==null&&(!encoding||encoding==="identity")&&size!==total)throw new Error("Invalid signed PDF content length")
  const bytes=new Uint8Array(total)
  let offset=0
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}
  return bytes
 })
 if(new TextDecoder().decode(pdf.slice(0,5))!=="%PDF-")throw new Error("Invalid signed PDF header")
 return archiveCompletedSignedContract({
  documentType:input.documentType,documentId:input.documentId,
  version:input.version,envelopeId:input.persistedEnvelopeId,
  remoteStatus:"COMPLETED",signedPdf:pdf,client:input.client
 })
}
