import {readInvoiceImportForm} from '@/lib/administration/ticket-import-request'
import {requestQueryOnce,withRequestDeadline} from '@/lib/request-deadline'
import {createHash} from 'node:crypto'
import type {SupabaseClient} from '@supabase/supabase-js'
import {NextResponse} from 'next/server'
import {administrationAccess,sameOrigin} from '@/lib/administration/access'
import {validateInvoiceLinesCsv} from '@/lib/administration/invoice-line-csv'
import {safeUploadName} from '@/lib/upload-security'
import {verifiedImportReceipt} from '@/lib/administration/import-receipt'

export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{
 'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'
}})

/** Browser supplies normalized CSV; SQL is responsible for all-or-nothing writes. */
export async function POST(request:Request){
 if(!sameOrigin(request))return reply({error:'forbidden'},403)
 const access=await administrationAccess()
 if(!access.ok)return reply({error:'access_denied'},access.status)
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
 const db=access.db as unknown as SupabaseClient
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
