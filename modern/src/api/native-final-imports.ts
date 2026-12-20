import {readInvoiceImportForm,readTicketImportForm} from "../../../lib/administration/ticket-import-request.ts"
import {requestQueryOnce,withRequestDeadline} from "../../../lib/request-deadline.ts"
import {observeTicketMapping,ticketMappingFields} from "../../../lib/administration/ticket-mapping-observation.ts"
// Exact original financial-line and ticket-sales CSV import semantics, without
// Next SSR. Caller MUST first enforce signed SSR identity, administration
// permission and UPT_MIGRATION_ALLOW_WRITES. SQL remains final authority.
import {createHash} from "node:crypto"
import type {SupabaseClient} from "@supabase/supabase-js"
import {validateTicketSalesCsv} from "../../../lib/administration/ticket-import.ts"
import {validateInvoiceLinesCsv} from "../../../lib/administration/invoice-line-csv.ts"
import {safeUploadName} from "../../../lib/upload-security.ts"
import {verifiedImportReceipt} from "../../../lib/administration/import-receipt.ts"
import {sameOriginMutation} from "./native-admin-document-routes.ts"
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const fail=(error:string,status:number)=>Response.json({error},{status,headers:{"Cache-Control":"no-store"}})
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{
 "Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"
}})
export async function nativeInvoiceLinesImport(db:SupabaseClient,request:Request){
 if(!sameOriginMutation(request))return reply({error:'forbidden'},403)
 const upload=await readInvoiceImportForm(request)
 if(!upload.ok)return reply({error:upload.error},upload.status)
 const {form}=upload
 const documentId=form.get('documentId'),requestId=form.get('requestId')
 const file=form.get('file')
 if(typeof documentId!=='string'||typeof requestId!=='string'||
    !uuid.test(documentId)||!uuid.test(requestId)||
    !(file instanceof File)||file.size===0||file.size>100_000||
    !file.name.toLowerCase().endsWith('.csv'))
  return reply({error:'invalid_import_request'},422)
 let csv:string,bytes:Uint8Array
 try{
  bytes=new Uint8Array(await file.arrayBuffer())
  csv=new TextDecoder('utf-8',{fatal:true}).decode(bytes)
 }catch{return reply({error:'invalid_file_encoding'},422)}
 const parsed=validateInvoiceLinesCsv(csv)
 if(parsed.errors.length)return reply({error:'invalid_invoice_lines',errors:parsed.errors.slice(0,15)},422)
 const hash=createHash('sha256').update(bytes).digest('hex')
 const name=safeUploadName(file.name).slice(0,200)
 const write=await withRequestDeadline(8_000,signal=>requestQueryOnce(db.rpc('upt_admin_import_invoice_lines_csv',{
  p_request:requestId,p_document:documentId,p_sha256:hash,
  p_source_name:name,p_rows:parsed.rows
 }),signal),request.signal).catch(()=>null)
 if(!write||write.error===undefined)return reply({error:'invalid_import_result'},503)
 const {data,error}=write
 if(error){
  if(error.code==='23505')return reply({error:'conflicting_import'},409)
  if(error.code==='42501')return reply({error:'access_denied'},403)
  if(error.code==='22023')return reply({error:'import_rejected'},422)
  return reply({error:'invalid_import_result'},503)
 }
 const receipt=verifiedImportReceipt(data,parsed.rows.length,{kind:'invoice-lines',documentId})
 if(!receipt)return reply({error:'invalid_import_result'},503)
 return reply({...receipt,documentId,
  preview:{netCents:parsed.netCents,taxCents:parsed.taxCents}})
}

export async function nativeTicketSalesImport(db:SupabaseClient,request:Request){
 if(!sameOriginMutation(request))return fail("forbidden",403)
 const upload=await readTicketImportForm(request)
 if(!upload.ok)return fail(upload.error,upload.status)
 const form=upload.form
 const file=form.get("file"),eventId=String(form.get("eventId")??""),source=String(form.get("source")??"").trim()
 const mappedAttempt=form.has("mappingId")||form.has("externalEventId")
 const mappingId=String(form.get("mappingId")??""),externalEventId=String(form.get("externalEventId")??"")
 if(!(file instanceof File)||!file.name.toLowerCase().endsWith(".csv")||file.size===0)return fail("invalid_file",422)
 if(file.size>2_000_000)return fail("file_too_large",413)
 if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(eventId)||!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(source))return fail("invalid_target",422)
 // Mapped provider imports are bound to an enabled, immutable mapping, not
 // a client-provided claim about which internal event a provider row belongs to.
 if(mappedAttempt){
  if(!["eventix","sumup"].includes(source)||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(mappingId)||!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(externalEventId))
   return fail("invalid_mapping",422)
  const mapping=await observeTicketMapping({mappingId,provider:source,externalEventId,eventId},
   signal=>db.from("admin_provider_event_mappings")
    .select(ticketMappingFields).eq("id",mappingId).eq("provider",source)
    .eq("external_event_id",externalEventId).eq("event_id",eventId).eq("enabled",true)
    .retry(false).abortSignal(signal).maybeSingle(),request.signal)
  if(mapping!=="confirmed")return fail(mapping,mapping==="mapping_unavailable"?503:409)
 }
 // Never replace undecodable bytes in external sale identifiers. Keep the
 // same decoded text (and replay hash) as before for valid UTF-8 / UTF-8 BOM.
 let csv:string
 try{csv=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer())}
 catch{return fail("invalid_file_encoding",422)}
 const validation=validateTicketSalesCsv(csv,eventId,10000,mappedAttempt?externalEventId:undefined)
 if(validation.errors.length)return Response.json({error:"invalid_rows",errors:validation.errors.slice(0,20)},{status:422})
 const sha=createHash("sha256").update(csv).digest("hex")
 const result=await withRequestDeadline(8000,signal=>requestQueryOnce(db.rpc("upt_import_ticket_sales",{
  p_event:eventId,p_source:source,p_sha256:sha,p_rows:validation.rows,
 }),signal),request.signal).catch(()=>null)
 if(!result||result.error===undefined)return fail("invalid_import_result",503)
 const {data,error}=result
 if(error){
  const code=error.code==="42501"?403:error.code==="23505"?409:422
  return fail(code===409?"conflicting_sale":"import_rejected",code)
 }
 if(!verifiedImportReceipt(data,validation.rows.length,{kind:"ticket-sales"}))return fail("invalid_import_result",503)
 return Response.json({result:data},{headers:{"Cache-Control":"private, no-store"}})
}

