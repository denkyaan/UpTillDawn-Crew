import {nativeBankStatementRegister} from '@/modern/src/api/native-bank-settlement-registers'
import {NextResponse} from 'next/server'
import type {SupabaseClient} from '@supabase/supabase-js'
import {administrationAccess,sameOrigin} from '@/lib/administration/access'
import {verifiedBankReviewReceipt,type BankReviewIntent} from '@/lib/administration/bank-statement-receipt'
import {verifiedImportReceipt} from '@/lib/administration/import-receipt'
import {validateBankStatementCsv} from '@/lib/administration/bank-statement-import'

export const dynamic='force-dynamic'
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const response=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{
 'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'
}})
const client=(db:unknown)=>db as SupabaseClient
/** Bounded upload reader: Content-Length and client-side checks are not security controls. */
async function multipart(request:Request,maxBytes:number):Promise<FormData|null>{
 const reader=request.body?.getReader()
 if(!reader)return null
 let count=0
 const chunks:Uint8Array[]=[]
 try{
  while(true){
   const next=await reader.read()
   if(next.done)break
   count+=next.value.byteLength
   if(count>maxBytes){await reader.cancel();return null}
   chunks.push(next.value)
  }
  const buffer=new Uint8Array(count)
  let offset=0
  for(const part of chunks){buffer.set(part,offset);offset+=part.byteLength}
  return await new Response(buffer,{headers:{'Content-Type':request.headers.get('content-type')??''}}).formData()
 }catch{return null}
}
async function jsonRequest(request:Request,maxBytes=4096):Promise<unknown>{
 const reader=request.body?.getReader()
 if(!reader)throw Error('Missing body')
 let count=0
 const chunks:Uint8Array[]=[]
 while(true){
  const next=await reader.read()
  if(next.done)break
  count+=next.value.byteLength
  if(count>maxBytes){await reader.cancel();throw Error('Request too large')}
  chunks.push(next.value)
 }
 const bytes=new Uint8Array(count)
 let offset=0
 for(const part of chunks){bytes.set(part,offset);offset+=part.byteLength}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
}
/** Read-only authenticated statement register and outstanding invoice candidates. */
export async function GET(request:Request){
 const access=await administrationAccess(request.signal)
 if(!access.ok)return response({error:'access_denied'},access.status)
 return nativeBankStatementRegister(client(access.db),request.signal)
}
/** Store claimed bank transactions; never mark an invoice paid without a separate Admin decision. */
export async function POST(request:Request){
 if(!sameOrigin(request))return response({error:'forbidden'},403)
 const access=await administrationAccess()
 if(!access.ok)return response({error:'access_denied'},access.status)
 const form=await multipart(request,1_100_000)
 const file=form?.get('file')
 if(!(file instanceof File)||!file.name.toLowerCase().endsWith('.csv')||file.size===0)
  return response({error:'invalid_file_or_size'},422)
 if(file.size>1_000_000)return response({error:'file_too_large'},413)
 const parsed=validateBankStatementCsv(await file.text())
 if(parsed.errors.length)return response({error:'invalid_bank_rows',errors:parsed.errors.slice(0,20)},422)
 const {data,error}=await client(access.db).rpc('upt_admin_import_bank_statement_transactions',{p_rows:parsed.rows})
 if(error)return response({error:error.code==='23505'?'conflicting_transaction':
    error.code==='42501'?'access_denied':'import_rejected'},error.code==='23505'?409:error.code==='42501'?403:422)
 const receipt=verifiedImportReceipt(data,parsed.rows.length,{kind:'bank-statement'})
 if(!receipt)return response({error:'unexpected_import_result'},503)
 return response({result:receipt,preview:{creditCents:parsed.creditCents,debitCents:parsed.debitCents}})
}
/** Final accounting entries require an explicit Admin click and SQL-enforced permission. */
export async function PATCH(request:Request){
 if(!sameOrigin(request))return response({error:'forbidden'},403)
 const access=await administrationAccess()
 if(!access.ok)return response({error:'access_denied'},access.status)
 const {data:canApprove,error:roleError}=await access.db.rpc('upt_is_admin')
 if(roleError)return response({error:'approval_permission_unavailable'},503)
 if(canApprove!==true)return response({error:'admin_required'},403)
 let body:unknown
 try{body=await jsonRequest(request)}catch{return response({error:'invalid_request'},400)}
 if(!body||typeof body!=='object'||Array.isArray(body))return response({error:'invalid_request'},422)
 const {action,statementId,documentId,paymentId,reason}=body as Record<string,unknown>
 if(typeof statementId!=='string'||!uuid.test(statementId))return response({error:'invalid_statement'},422)
 let result
 let expected:BankReviewIntent
 if(action==='post'&&typeof documentId==='string'&&uuid.test(documentId)){
  expected={action,documentId}
  result=await client(access.db).rpc('upt_admin_post_bank_statement_payment',{
   p_statement:statementId,p_document:documentId
  })
 }else if(action==='link'&&typeof paymentId==='string'&&uuid.test(paymentId)){
  expected={action,paymentId}
  result=await client(access.db).rpc('upt_admin_link_existing_bank_statement_payment',{
   p_statement:statementId,p_payment:paymentId
  })
 }else if(action==='ignore'&&typeof reason==='string'&&reason.trim().length>=5&&reason.trim().length<=500){
  expected={action,statementId}
  result=await client(access.db).rpc('upt_admin_ignore_bank_statement',{
   p_statement:statementId,p_reason:reason.trim()
  })
 }else return response({error:'invalid_action'},422)
 if(result.error)return response({error:result.error.code==='23505'?'already_resolved':
    result.error.code==='42501'?'admin_required':'match_rejected'},
  result.error.code==='23505'?409:result.error.code==='42501'?403:422)
 const receipt=verifiedBankReviewReceipt(result.data,expected)
 if(!receipt)return response({error:'unexpected_review_result'},503)
 return response({result:receipt})
}
