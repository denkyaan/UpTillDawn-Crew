// Exact independent source-side artist agreement reads. The caller must
// authenticate the signed Supabase SSR session and check administration rights.
// Unlike a signed public URL, the archive is fetched by scoped Storage RLS,
// verified as a complete PDF and SHA-256 checked before responding.
import type {SupabaseClient} from "@supabase/supabase-js"
import {buildContractDocument,type ContractDocument} from "../../../lib/administration/contract-document.ts"
import {renderContractPrintHtml} from "../../../lib/administration/contract-print.ts"

import {isContractArchivePath,CONTRACT_ARCHIVE_BUCKET,readContractArchiveObject,contractArchiveDownloadError} from "../../../lib/administration/contract-archive.ts"

function canonicalContractBytes(document:ContractDocument):Uint8Array{
 const ordered={
  schemaVersion:document.schemaVersion,
  reference:document.reference,
  title:document.title,
  parties:{
   issuer:{name:document.parties.issuer.name,email:document.parties.issuer.email,country:document.parties.issuer.country??null},
   recipient:{name:document.parties.recipient.name,email:document.parties.recipient.email,country:document.parties.recipient.country??null}
  },
  event:{name:document.event.name,date:document.event.date},
  clauses:document.clauses.map(c=>({heading:c.heading,body:c.body})),
  approvedAt:document.approvedAt,
  status:document.status
 }
 return new TextEncoder().encode(JSON.stringify(ordered))
}
async function contractSha256(document:ContractDocument):Promise<string>{
 // Convert canonical bytes to an owned ArrayBuffer before WebCrypto:
 // TS 5.9 rejects BufferSource backed by SharedArrayBuffer-like memory.
 const bytes=Uint8Array.from(canonicalContractBytes(document))
 const digest=await crypto.subtle.digest("SHA-256",bytes.buffer)
 return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join("")
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const missing=()=>new Response("Not found",{status:404,headers:{"Cache-Control":"private, no-store"}})
async function readArchiveBytes(db:SupabaseClient,path:string,signal?:AbortSignal):Promise<Uint8Array>{
 if(!isContractArchivePath(path))throw Error("Invalid contract archive path")
 const bytes=await readContractArchiveObject(deadline=>db.storage.from(CONTRACT_ARCHIVE_BUCKET).download(path,{},{signal:deadline}),signal)
 if(bytes.byteLength===0||bytes.byteLength>15*1024*1024)
  throw Error("Contract archive file size invalid")
 const body=new TextDecoder("latin1").decode(bytes.slice(-1024))
 if(new TextDecoder().decode(bytes.slice(0,5))!=="%PDF-"||
  bytes.byteLength<10||!/%%EOF\s*$/.test(body))
  throw Error("Contract archive PDF invalid or incomplete")
 const hex=path.split("/").at(-1)?.match(/-([a-f0-9]{64})\.pdf$/)?.[1]
 if(!hex)throw Error("Invalid contract SHA")
 const actual=await crypto.subtle.digest("SHA-256",bytes)
 const sum=Array.from(new Uint8Array(actual),n=>n.toString(16).padStart(2,"0")).join("")
 if(hex!==sum)throw Error("Contract archive integrity check failed")
 return bytes
}
export async function nativeArtistContractArchive(
 db:SupabaseClient,request:Request,id:string,versionId:string,signal?:AbortSignal
):Promise<Response>{
 if(!uuid.test(id)||!uuid.test(versionId))return missing()
 const query=db.from("admin_artist_agreement_versions")
  .select("id,version_number,approved_at")
  .eq("id",versionId).eq("booking_id",id)
 const {data:version,error}=await (signal?query.retry(false).abortSignal(signal):query).maybeSingle()
 if(signal?.aborted)return Response.json({error:"contract_read_unavailable"},{status:503,headers:{"Cache-Control":"private, no-store"}})
 if(error&&error.code!=="42501")return Response.json({error:"contract_read_unavailable"},{status:503,headers:{"Cache-Control":"private, no-store"}})
 if(error||!version?.approved_at||version.id!==versionId.toLowerCase())return missing()
 const path=new URL(request.url).searchParams.get("path")
 if(!path||!isContractArchivePath(path))return missing()
 const prefix="artist/"+versionId+"/v"+version.version_number+"/"
 if(!path.startsWith(prefix)||!path.endsWith(".pdf"))return missing()
 try{
  const bytes=await readArchiveBytes(db,path,signal)
  return new Response(Uint8Array.from(bytes).buffer,{headers:{
   "Content-Type":"application/pdf",
   "Content-Disposition":'attachment; filename="agreement-'+version.version_number+'.pdf"',
   "Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"
  }})
 }catch(error){return contractArchiveDownloadError(error)}
}
export async function nativeArtistContractPrint(
 db:SupabaseClient,id:string,versionId:string,issuerEmail?:string,signal?:AbortSignal
):Promise<Response>{
 if(!uuid.test(id)||!uuid.test(versionId))return missing()
 const query=db.from("admin_artist_agreement_versions")
  .select("id,version_number,snapshot,approved_at")
  .eq("id",versionId).eq("booking_id",id)
 const {data:version,error}=await (signal?query.retry(false).abortSignal(signal):query).maybeSingle()
 if(signal?.aborted)return Response.json({error:"contract_read_unavailable"},{status:503,headers:{"Cache-Control":"private, no-store"}})
 if(error&&error.code!=="42501")return Response.json({error:"contract_read_unavailable"},{status:503,headers:{"Cache-Control":"private, no-store"}})
 if(error||!version?.approved_at||version.id!==versionId.toLowerCase())return missing()
 const snapshot:unknown=version.snapshot
 if(!snapshot||typeof snapshot!=="object"||Array.isArray(snapshot))return missing()
 const values=snapshot as Record<string,unknown>
 const str=(key:string)=>typeof values[key]==="string"?values[key] as string:""
 const terms={
  payment:str("agreement_payment_terms"),
  cancellation:str("agreement_cancellation_terms"),
  liability:str("agreement_liability_terms"),
  governing_law:str("agreement_governing_law")
 }
 if(Object.values(terms).some(value=>!value))return missing()
 const fee=typeof values.fee_amount==="number"?values.fee_amount:null
 if(fee!==null)terms.payment+="\nAgreed fee: "+fee+" "+str("currency")
 try{
  const doc=buildContractDocument({
   documentId:version.id,documentType:"artist",version:version.version_number,
   eventName:str("event_name"),eventDate:str("event_start_at"),
   issuer:{name:"Up Till Dawn",email:issuerEmail??"contracts@uptilldawn.be"},
   recipient:{name:str("agency_name"),email:str("agency_email")},
   terms,approvedAt:version.approved_at
  })
  const digest=await contractSha256(doc)
  const html=renderContractPrintHtml(doc)
  return new Response(html,{headers:{
   "Content-Type":"text/html; charset=utf-8",
   "Cache-Control":"private, no-store",
   "Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
   "X-Content-Type-Options":"nosniff","X-Contract-SHA256":digest,
   "Content-Disposition":'inline; filename="agreement-'+version.version_number+'.html"'
  }})
 }catch{return missing()}
}
