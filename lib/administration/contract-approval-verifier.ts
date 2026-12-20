import "server-only"
import {postgresJsonTimestamp} from "../postgres-json-timestamp.ts"
import type {ContractArchiveDocumentType} from "./contract-archive"
import {generateAndArchiveContract,type ContractPdfRenderer} from "./contract-generation-pipeline"
import type {ContractDocument} from "./contract-document"
import type {ArchiveStorageClient} from "./contract-archive-server"

/** Narrow read-only database adapter. Use a server-side authenticated Supabase client.
 * This helper never grants storage access or bypasses RLS.
 */
type VersionReply={data:{id:string;version_number:number;approved_at:string|null}|null;error:unknown}
type VersionQuery={
 retry?(enabled:false):{abortSignal(signal:AbortSignal):{maybeSingle():Promise<VersionReply>}}
 maybeSingle():Promise<VersionReply>
}
export type ApprovedArtistVersionReader={
 from(table:"admin_artist_agreement_versions"):{
  select(columns:"id,version_number,approved_at"):{
   eq(column:"id",value:string):{
    eq(column:"version_number",value:number):VersionQuery
   }
  }
 }
}

export function createApprovedArtistVersionVerifier(client:ApprovedArtistVersionReader,signal?:AbortSignal){
 return async (identity:{
  documentType:ContractArchiveDocumentType
  documentId:string
  version:number
  approvedAt:string
 }):Promise<boolean>=>{
  if(identity.documentType!=="artist")return false
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(identity.documentId))return false
  if(!Number.isSafeInteger(identity.version)||identity.version<1)return false
  const requested=postgresJsonTimestamp(identity.approvedAt)
  if(!requested||requested.instant>Date.now()+60_000)return false
  signal?.throwIfAborted()
  const query=client.from("admin_artist_agreement_versions")
   .select("id,version_number,approved_at")
   .eq("id",identity.documentId)
   .eq("version_number",identity.version)
  const read=signal?query.retry?.(false).abortSignal(signal):query
  if(!read)return false
  const {data,error}=await read.maybeSingle()
  signal?.throwIfAborted()
  if(error||!data||!data.approved_at)return false
  const stored=postgresJsonTimestamp(data.approved_at)
  return data.id.toLowerCase()===identity.documentId.toLowerCase()&&
   data.version_number===identity.version&&
   stored!==null&&stored.instant===requested.instant&&stored.subMillisecond===requested.subMillisecond&&
   stored.instant<=Date.now()+60_000
 }
}

/** Artist-only entry point: checks the persisted approved version before any rendering or storage write. */
export async function generateAndArchiveApprovedArtistContract(input:{
 document:ContractDocument
 documentId:string
 version:number
 renderer:ContractPdfRenderer
 storageClient:ArchiveStorageClient
 approvalClient:ApprovedArtistVersionReader
}){
 return generateAndArchiveContract({
  document:input.document,
  documentType:"artist",
  documentId:input.documentId,
  version:input.version,
  renderer:input.renderer,
  client:input.storageClient,
  assertApprovedVersion:createApprovedArtistVersionVerifier(input.approvalClient)
 })
}
