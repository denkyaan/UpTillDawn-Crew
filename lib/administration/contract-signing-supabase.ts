import "server-only"
import type {SupabaseClient} from "@supabase/supabase-js"
import {createClient} from "@/lib/supabase/crew-server"
import {authorizedContractStorage} from "./contract-archive-access"
import {createSigningLedger,type SigningLedgerStore} from "./contract-signing-ledger-adapter"
import type {SigningRecord} from "./contract-signing-ledger"
import type {ContractSigningState} from "./contract-signing-status"

const TABLE="administration_contract_signing_requests" as const
// Table introduced after the current generated Database types. Restrict
// the temporary cast to this table until the schema types are regenerated.
type SigningRow={
 document_type:"artist"|"staff"
 document_id:string
 document_version:number
 document_sha256:string
 envelope_id:string|null
 status:ContractSigningState
 signed_pdf_path:string|null
}
const map=(row:SigningRow):SigningRecord=>{
 if(!row||!["artist","staff"].includes(row.document_type)||
  !/^[0-9a-f-]{36}$/i.test(row.document_id)||
  !Number.isSafeInteger(row.document_version)||row.document_version<1||
  !/^[a-f0-9]{64}$/.test(row.document_sha256)||
  !["draft","sent","completed","rejected","cancelled"].includes(row.status)||
  (row.envelope_id!==null&&!/^[A-Za-z0-9_-]{1,128}$/.test(row.envelope_id))||
  (row.status!=="draft"&&row.envelope_id===null)||
  (row.signed_pdf_path!==null&&(row.status!=="completed"||row.envelope_id===null))||
  (row.signed_pdf_path!==null&&
   !new RegExp("^"+row.document_type+"/"+row.document_id+"/v"+row.document_version+"/signed-[a-f0-9]{64}[.]pdf$").test(row.signed_pdf_path))){
  throw new Error("Invalid signing ledger record")
 }
 return ({
 documentType:row.document_type,documentId:row.document_id,
 version:row.document_version,sourceSha256:row.document_sha256,
 envelopeId:row.envelope_id,state:row.status,signedPdfPath:row.signed_pdf_path
 })
}

const ROW_ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// An empty representation is a confirmed no-op. Missing, malformed or
// conflicting data is uncertainty, not success or a signal to replay a write.
function confirmedMutation(data:unknown,expected:Readonly<Record<string,unknown>>):number{
 if(!Array.isArray(data))throw new Error("Signing ledger mutation receipt not confirmed")
 if(data.length===0)return 0
 const row=data[0] as Record<string,unknown>|null
 if(data.length!==1||!row||typeof row.id!=="string"||!ROW_ID.test(row.id)||
  Object.entries(expected).some(([field,value])=>row[field]!==value)){
  throw new Error("Signing ledger mutation receipt not confirmed")
 }
 return 1
}

/**
 * Uses the authenticated session only. The signing ledger currently has
 * default-deny RLS; operations will fail closed until a reviewed database
 * authorization path is deployed. No privileged API key is embedded.
 */
export async function authorizedSigningLedger(signal?:AbortSignal){
 await authorizedContractStorage(signal)
 signal?.throwIfAborted()
 const db=await createClient()
 signal?.throwIfAborted()
 const table=()=> (db as unknown as SupabaseClient).from(TABLE) 
 const store:SigningLedgerStore={
  async find(documentType,documentId,version){
   const query=table().select(
    "document_type,document_id,document_version,document_sha256,envelope_id,status,signed_pdf_path"
   ).eq("document_type",documentType).eq("document_id",documentId)
    .eq("document_version",version)
   const {data,error}=await (signal?query.retry(false).abortSignal(signal):query).maybeSingle()
   signal?.throwIfAborted()
   if(error!==null)throw new Error("Signing ledger read denied")
   if(data===null)return null
   const record=map(data as unknown as SigningRow)
   if(record.documentType!==documentType||record.documentId.toLowerCase()!==documentId.toLowerCase()||
    record.version!==version)throw new Error("Signing ledger identity mismatch")
   return record
  },
  async attach(input){
   const {data,error}=await table().update({envelope_id:input.envelopeId,updated_at:new Date().toISOString()})
    .eq("document_type",input.documentType).eq("document_id",input.documentId)
    .eq("document_version",input.version).eq("document_sha256",input.sourceSha256)
    .is("envelope_id",null).eq("status","draft")
    .select("id,document_type,document_id,document_version,document_sha256,envelope_id,status")
   if(error)throw new Error("Signing envelope attachment denied")
   return confirmedMutation(data,{document_type:input.documentType,document_id:input.documentId.toLowerCase(),
    document_version:input.version,document_sha256:input.sourceSha256,envelope_id:input.envelopeId,status:"draft"})
  },
  async change(input){
   if(input.expectedState===input.nextState)throw new Error("Signing status transition must change state")
   const changes:Record<string,string>={status:input.nextState,updated_at:new Date().toISOString()}
   if(input.nextState==="completed")changes.completed_at=new Date().toISOString()
   if(input.nextState==="sent")changes.dispatched_at=new Date().toISOString()
   const {data,error}=await table().update(changes)
    .eq("envelope_id",input.envelopeId).eq("status",input.expectedState).is("signed_pdf_path",null).select("id,envelope_id,status,signed_pdf_path")
   if(error)throw new Error("Signing state transition denied")
   return confirmedMutation(data,{envelope_id:input.envelopeId,status:input.nextState,signed_pdf_path:null})
  },
  async saveSignedPdf(envelopeId,path){
   // The adapter validated the archive path. Bind the ledger write to the
   // document and version in that path, not only to the envelope.
   const [documentType,documentId,version]=path.split("/")
   const scope={document_type:documentType,document_id:documentId.toLowerCase(),document_version:Number(version.slice(1))}
   const {data,error}=await table().update({
    signed_pdf_path:path,updated_at:new Date().toISOString()
   }).eq("envelope_id",envelopeId).eq("status","completed")
    .eq("document_type",scope.document_type).eq("document_id",scope.document_id).eq("document_version",scope.document_version)
    .is("signed_pdf_path",null).select("id,envelope_id,status,signed_pdf_path,document_type,document_id,document_version")
   if(error)throw new Error("Signed PDF ledger update denied")
   return confirmedMutation(data,{...scope,envelope_id:envelopeId,status:"completed",signed_pdf_path:path})
  }
 }
 return createSigningLedger(store)
}
