import {readTicketImportForm} from "@/lib/administration/ticket-import-request"
import {requestQueryOnce,withRequestDeadline} from "@/lib/request-deadline"
import {observeTicketMapping,ticketMappingFields} from "@/lib/administration/ticket-mapping-observation"
import {NextResponse} from "next/server"
import {createHash} from "node:crypto"
import type {SupabaseClient} from "@supabase/supabase-js"
import {administrationAccess,sameOrigin} from "@/lib/administration/access"
import {validateTicketSalesCsv} from "@/lib/administration/ticket-import"
import {verifiedImportReceipt} from "@/lib/administration/import-receipt"

export const dynamic="force-dynamic"
const fail=(error:string,status:number)=>NextResponse.json({error},{status,headers:{"Cache-Control":"no-store"}})
export async function POST(request:Request){
 if(!sameOrigin(request))return fail("forbidden",403)
 const access=await administrationAccess()
 if(!access.ok)return fail("access_denied",access.status)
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
   signal=>access.db.from("admin_provider_event_mappings")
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
 if(validation.errors.length)return NextResponse.json({error:"invalid_rows",errors:validation.errors.slice(0,20)},{status:422})
 const sha=createHash("sha256").update(csv).digest("hex")
 const result=await withRequestDeadline(8000,signal=>requestQueryOnce((access.db as unknown as SupabaseClient).rpc("upt_import_ticket_sales",{
  p_event:eventId,p_source:source,p_sha256:sha,p_rows:validation.rows,
 }),signal),request.signal).catch(()=>null)
 if(!result||result.error===undefined)return fail("invalid_import_result",503)
 const {data,error}=result
 if(error){
  const code=error.code==="42501"?403:error.code==="23505"?409:422
  return fail(code===409?"conflicting_sale":"import_rejected",code)
 }
 if(!verifiedImportReceipt(data,validation.rows.length,{kind:"ticket-sales"}))return fail("invalid_import_result",503)
 return NextResponse.json({result:data},{headers:{"Cache-Control":"private, no-store"}})
}
