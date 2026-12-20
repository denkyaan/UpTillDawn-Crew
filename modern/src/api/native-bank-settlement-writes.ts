// Exact original bank imports / settlement approval mutations.
// Access is separately signed and checked by Worker. The authoritative
// PL/pgSQL RPCs enforce Admin approval, row locks, audit and idempotency.
import type {SupabaseClient} from "@supabase/supabase-js"
import {readBoundedFormData} from "../../../lib/bounded-form-data.ts"
import {requestQueryOnce,withRequestDeadline} from "../../../lib/request-deadline.ts"
import {readSignedReport} from "../../../lib/administration/signed-report-read.ts"
import {readStrictJson} from "../../../lib/strict-json-body.ts"
import {verifiedBankReviewReceipt,type BankReviewIntent} from '../../../lib/administration/bank-statement-receipt.ts'
import {verifiedImportReceipt} from '../../../lib/administration/import-receipt.ts'
import {validateBankStatementCsv} from "../../../lib/administration/bank-statement-import.ts"
import {parseCents,previewProviderSettlement,confirmsProviderSettlement,hasExactSettlementSources,type SettlementTransaction} from "../../../lib/administration/provider-bank-settlement.ts"
import {sameOriginMutation} from "./native-admin-document-routes.ts"
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const response=(body:unknown,status=200)=>Response.json(body,{status,headers:{
 "Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"
}})
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{
 "Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"
}})
export async function nativeBankStatementImport(db:SupabaseClient,request:Request){
 if(!sameOriginMutation(request))return response({error:'forbidden'},403)
 return importBankStatement(db,request)
}
/** Called only after same-origin and signed administration checks. */
export async function importBankStatement(db:SupabaseClient,request:Request){
 const upload=await withRequestDeadline(6_000,async signal=>{
  const form=await readBoundedFormData(request,1_100_000,false,signal).catch(()=>null)
  signal.throwIfAborted()
  const files=form?.getAll('file')??[]
  const file=files.length===1?files[0]:null
  if(!(file instanceof File)||!file.name.toLowerCase().endsWith('.csv')||file.size===0)
   return {response:response({error:'invalid_file_or_size'},422)}
  if(file.size>1_000_000)return {response:response({error:'file_too_large'},413)}
  const text=await file.text()
  signal.throwIfAborted()
  return {text}
 },request.signal).catch(()=>null)
 if(!upload)return response({error:'bank_file_unreadable'},503)
 if(upload.response)return upload.response
 const parsed=validateBankStatementCsv(upload.text)
 if(parsed.errors.length)return response({error:'invalid_bank_rows',errors:parsed.errors.slice(0,20)},422)
 const result=await withRequestDeadline(8_000,signal=>requestQueryOnce(
  db.rpc('upt_admin_import_bank_statement_transactions',{p_rows:parsed.rows}),signal
 ),request.signal).catch(()=>null)
 if(!result||result.status===0||result.status>=500||result.error!==null&&!result.error?.code)
  return response({error:'unexpected_import_result'},503)
 const {data,error}=result
 if(error)return response({error:error.code==='23505'?'conflicting_transaction':
    error.code==='42501'?'access_denied':'import_rejected'},error.code==='23505'?409:error.code==='42501'?403:422)
 const receipt=verifiedImportReceipt(data,parsed.rows.length,{kind:'bank-statement'})
 if(!receipt)return response({error:'unexpected_import_result'},503)
 return response({result:receipt,preview:{creditCents:parsed.creditCents,debitCents:parsed.debitCents}})
}
/** Final accounting entries require an explicit Admin click and SQL-enforced permission. */
export async function nativeBankStatementReview(db:SupabaseClient,request:Request){
 if(!sameOriginMutation(request))return response({error:'forbidden'},403)
 return reviewBankStatement(db,request)
}
/** The route verifies origin and administration access before calling this. */
export async function reviewBankStatement(db:SupabaseClient,request:Request){
 const {data:canApprove,error:roleError}=await readSignedReport(()=>db.rpc('upt_is_admin'),4_500,request.signal)
 if(roleError!==null||typeof canApprove!=='boolean')return response({error:'approval_permission_unavailable'},503)
 if(canApprove!==true)return response({error:'admin_required'},403)
 let body:unknown
 try{body=await readStrictJson(request,4096,{signal:request.signal,timeoutMs:4_000})}catch{return response({error:'invalid_request'},400)}
 if(!body||typeof body!=='object'||Array.isArray(body))return response({error:'invalid_request'},422)
 const fields=body as Record<string,unknown>
 const {action,statementId,documentId,paymentId,reason}=fields
 const has=(field:string)=>Object.hasOwn(fields,field)
 if(typeof statementId!=='string'||!uuid.test(statementId))return response({error:'invalid_statement'},422)
 let write
 let expected:BankReviewIntent
 if(action==='post'&&!has('paymentId')&&!has('reason')&&typeof documentId==='string'&&uuid.test(documentId)){
  expected={action,documentId}
  write=()=>db.rpc('upt_admin_post_bank_statement_payment',{p_statement:statementId,p_document:documentId})
 }else if(action==='link'&&!has('documentId')&&!has('reason')&&typeof paymentId==='string'&&uuid.test(paymentId)){
  expected={action,paymentId}
  write=()=>db.rpc('upt_admin_link_existing_bank_statement_payment',{p_statement:statementId,p_payment:paymentId})
 }else if(action==='ignore'&&!has('documentId')&&!has('paymentId')&&typeof reason==='string'&&reason.trim().length>=5&&reason.trim().length<=500){
  expected={action,statementId}
  const note=reason.trim()
  write=()=>db.rpc('upt_admin_ignore_bank_statement',{p_statement:statementId,p_reason:note})
 }else return response({error:'invalid_action'},422)
 const result=await withRequestDeadline(8_000,signal=>requestQueryOnce(write(),signal),request.signal).catch(()=>null)
 if(!result||result.status===0||result.status>=500||result.error!==null&&!result.error?.code)
  return response({error:'unexpected_review_result'},503)
 if(result.error)return response({error:result.error.code==='23505'?'already_resolved':
    result.error.code==='42501'?'admin_required':'match_rejected'},
  result.error.code==='23505'?409:result.error.code==='42501'?403:422)
 const receipt=verifiedBankReviewReceipt(result.data,expected)
 if(!receipt)return response({error:'unexpected_review_result'},503)
 return response({result:receipt})
}

export async function nativeProviderSettlementApprove(db:SupabaseClient,request:Request){
 if(!sameOriginMutation(request))return reply({error:'forbidden'},403)
 return approveProviderSettlement(db,request)
}

/** The route verifies origin and administration access before calling this. */
export async function approveProviderSettlement(db:SupabaseClient,request:Request){
 const {data:canApprove,error:roleError}=await readSignedReport(()=>db.rpc('upt_is_admin'),4_500,request.signal)
 if(roleError!==null||typeof canApprove!=='boolean')return reply({error:'permission_unavailable'},503)
 if(canApprove!==true)return reply({error:'admin_required'},403)
 let value:unknown
 try{value=await readStrictJson(request,32_000,{signal:request.signal,timeoutMs:4_000})}catch{return reply({error:'invalid_request_or_size'},400)}
 if(!value||typeof value!=='object'||Array.isArray(value))return reply({error:'invalid_request'},422)
 const {statementId,transactionIds,feeCents,note}=value as Record<string,unknown>
 if(typeof statementId!=='string'||!uuid.test(statementId)||!Array.isArray(transactionIds)||
   transactionIds.length<1||transactionIds.length>500||transactionIds.some(id=>typeof id!=='string'||!uuid.test(id))||
   new Set(transactionIds.map(id=>id.toLowerCase())).size!==transactionIds.length||parseCents(feeCents)===null||
   typeof note!=='string'||note.trim().length<10||note.trim().length>500)
  return reply({error:'invalid_settlement'},422)
 const sources=await withRequestDeadline(6_500,signal=>Promise.all([
  db.from('admin_bank_statement_transactions')
   .select('id,direction,currency,amount_cents,posted_payment_id,ignored_at').eq('id',statementId).retry(false).abortSignal(signal).maybeSingle(),
  db.from('admin_provider_transactions')
   .select('id,event_id,provider,transaction_id,status,amount_cents,currency').in('id',transactionIds as string[]).in('provider',['eventix','sumup']).retry(false).abortSignal(signal)
 ]),request.signal).catch(()=>null)
 if(!sources)return reply({error:'settlement_source_unavailable'},503)
 const [bank,provider]=sources
 if(bank.error!==null||provider.error!==null||!bank.data||!provider.data||
   !hasExactSettlementSources(statementId,bank.data,transactionIds,provider.data))
  return reply({error:'settlement_source_unavailable'},503)
 const entries:SettlementTransaction[]=[]
 for(const row of provider.data){
  const amount=parseCents(row.amount_cents)
  if(amount===null||amount===0||row.currency!=='EUR'||!['paid','refunded'].includes(row.status)||
    !['sumup','eventix'].includes(row.provider))return reply({error:'invalid_provider_transaction'},422)
  entries.push({...row,provider:row.provider as SettlementTransaction['provider'],
   status:row.status as SettlementTransaction['status'],amount_cents:amount})
 }
 const preview=previewProviderSettlement(entries,Number(feeCents))
 const bankAmount=parseCents(bank.data.amount_cents)
 if(!preview||preview.transactionCount!==transactionIds.length||bankAmount===null||bankAmount!==preview.payoutCents||
   bank.data.direction!=='credit'||bank.data.currency!=='EUR'||bank.data.posted_payment_id!==null||bank.data.ignored_at!==null)
  return reply({error:'settlement_does_not_balance'},422)
 // Database rechecks every row and locks against concurrent posting/settlement.
 const result=await withRequestDeadline(8_000,signal=>db.rpc('upt_admin_settle_provider_bank_statement',{
  p_statement:statementId,p_transactions:transactionIds,
  p_fee_cents:Number(feeCents),p_note:note.trim()
 }).retry(false).abortSignal(signal),request.signal).catch(()=>null)
 // A lost write acknowledgement is not proof of a rejection. The register
 // must be re-read before offering another deliberate attempt.
 if(!result||result.status===0||result.status>=500||result.error!==null&&!result.error?.code)
  return reply({error:'unexpected_settlement_result'},503)
 const {data,error}=result
 if(error)return reply({error:error.code==='23505'?'already_settled':
  error.code==='42501'?'admin_required':'settlement_rejected'},
  error.code==='23505'?409:error.code==='42501'?403:422)
 if(!confirmsProviderSettlement(data,preview))return reply({error:'unexpected_settlement_result'},503)
 return reply({result:data})
}

