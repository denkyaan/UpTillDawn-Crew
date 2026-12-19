import "server-only"
import {withRequestDeadline} from "../request-deadline.ts"
import {getDocumensoConfig,signingDispatchEnabled} from "./documenso"

/** Documenso v2 envelope API; deliberately separates creation from sending. */
function api(){
 const config=getDocumensoConfig()
 if(!config)throw new Error("Documenso is not configured")
 return {base:config.baseUrl+"/api/v2",token:config.apiKey}
}
async function request(path:string,options:RequestInit={}):Promise<unknown>{
 const {base,token}=api()
 return withRequestDeadline(20000,async signal=>{
  const response=await fetch(base+path,{
   ...options,
   headers:{Authorization:token,...options.headers},
   cache:"no-store",redirect:"error",signal
  })
  const discard=()=>{void response.body?.cancel().catch(()=>{})}
  if(signal.aborted){discard();signal.throwIfAborted()}
  if(!response.ok){discard();throw new Error("Documenso request failed ("+response.status+")")}
  const contentType=response.headers.get("content-type")?.split(";",1)[0].trim().toLowerCase()
  if(contentType!=="application/json"){discard();throw new Error("Documenso returned a non-JSON response")}
  const sizeHeader=response.headers.get("content-length")
  if(sizeHeader!==null&&(!/^\d+$/.test(sizeHeader)||Number(sizeHeader)>65536)){
   discard()
   throw new Error("Documenso response length invalid")
  }
  // Fetch exposes decoded bytes when the provider compresses the response.
  const contentEncoding=response.headers.get("content-encoding")?.trim().toLowerCase()
  const expectedSize=sizeHeader!==null&&(!contentEncoding||contentEncoding==="identity")?Number(sizeHeader):null
  const reader=response.body?.getReader()
  if(!reader)throw new Error("Documenso returned an empty response")
  const chunks:Uint8Array[]=[]
  const cancel=()=>{void reader.cancel().catch(()=>{})}
  signal.addEventListener("abort",cancel,{once:true})
  let total=0
  try{
   signal.throwIfAborted()
   while(true){
    const {done,value}=await reader.read()
    signal.throwIfAborted()
    if(done)break
    total+=value.byteLength
    if(total>65536){cancel();throw new Error("Documenso response too large")}
    if(expectedSize!==null&&total>expectedSize){cancel();throw new Error("Documenso response length does not match")}
    chunks.push(value)
   }
  }finally{signal.removeEventListener("abort",cancel);reader.releaseLock()}
  if(expectedSize!==null&&total!==expectedSize)throw new Error("Documenso response length does not match")
  const bytes=new Uint8Array(total)
  let offset=0
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}
  try{return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)) as unknown}
  catch{throw new Error("Invalid Documenso JSON response")}
 },options.signal??undefined)
}
function envelopeId(value:unknown):string{
 if(!value||typeof value!=="object"||!("id" in value)||typeof value.id!=="string"||
  !/^[a-zA-Z0-9_-]{1,128}$/.test(value.id))throw new Error("Invalid Documenso envelope response")
 return value.id
}
export async function createContractSigningDraft(input:{
 pdf:Uint8Array
 reference:string
 title:string
 recipient:{name:string;email:string}
 signaturePage:number
}):Promise<{envelopeId:string}>{
 if(!/^((artist|staff)-[0-9a-f-]{36}-v[1-9][0-9]*)$/.test(input.reference))throw new Error("Invalid contract reference")
 if(!Number.isSafeInteger(input.signaturePage)||input.signaturePage<1)throw new Error("Invalid signature page")
 if(input.pdf.length===0||input.pdf.length>15*1024*1024||
  new TextDecoder().decode(input.pdf.slice(0,5))!=="%PDF-")throw new Error("Invalid signing PDF")
 if(!input.recipient.name.trim()||!/^\S+@\S+\.\S+$/.test(input.recipient.email))throw new Error("Invalid signer")
 const form=new FormData()
 form.set("payload",JSON.stringify({
  type:"DOCUMENT",title:input.title,externalId:input.reference,
  recipients:[{
   name:input.recipient.name,email:input.recipient.email,role:"SIGNER",
   fields:[{identifier:0,type:"SIGNATURE",page:input.signaturePage,
    positionX:10,positionY:80,width:35,height:8}]
  }]
 }))
 form.set("files",new Blob([input.pdf],{type:"application/pdf"}),"contract.pdf")
 const result=await request("/envelope/create",{method:"POST",body:form})
 return {envelopeId:envelopeId(result)}
}
/** Sending requires explicit authorization by the caller and an already-persisted envelope ID. */
export async function distributeContractSigningDraft(input:{
 envelopeId:string
 dispatchApproved:boolean
}):Promise<void>{
 if(input.dispatchApproved!==true)throw new Error("Contract dispatch approval required")
 if(!signingDispatchEnabled())throw new Error("Documenso distribution is disabled")
 if(!/^[a-zA-Z0-9_-]{1,128}$/.test(input.envelopeId))throw new Error("Invalid envelope ID")
 await request("/envelope/distribute",{
  method:"POST",headers:{"Content-Type":"application/json"},
  body:JSON.stringify({envelopeId:input.envelopeId})
 })
}
export async function getContractSigningStatus(id:string,signal?:AbortSignal):Promise<{
 id:string;status:"DRAFT"|"PENDING"|"COMPLETED"|"REJECTED"|"CANCELLED"
}>{
 if(!/^[a-zA-Z0-9_-]{1,128}$/.test(id))throw new Error("Invalid envelope ID")
 const data=await request("/envelope/"+encodeURIComponent(id),{signal})
 if(!data||typeof data!=="object"||!("id" in data)||data.id!==id||!("status" in data)||typeof data.status!=="string"||
  !["DRAFT","PENDING","COMPLETED","REJECTED","CANCELLED"].includes(data.status)){
  throw new Error("Invalid Documenso status")
 }
 return {id,status:data.status as "DRAFT"|"PENDING"|"COMPLETED"|"REJECTED"|"CANCELLED"}
}
